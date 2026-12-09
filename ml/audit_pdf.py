"""Create and score a local, manually labeled PDF line audit.

This measures line classification, NOT complete question extraction.
Only use PDFs you are allowed to process. No network calls are made.

The reviewed file is ``data/pdf_audit/review_labeled.csv``. ``review.csv`` is
the empty template that ``audit_pdf_ocr.py`` writes; it has no labels, so it
must not be used for scoring.
"""
from __future__ import annotations

import argparse
import json
from collections import Counter, OrderedDict
from pathlib import Path

import pymupdf

from qf_common import (
    AUDIT,
    FIELDS,
    LABELS,
    PDF_SAMPLES,
    QUESTION_ROLES,
    ROOT,
    backup,
    normalize_label,
    read_csv,
    write_csv,
)

CSV = AUDIT / "review.csv"
LABELED = AUDIT / "review_labeled.csv"
POSITIVE = QUESTION_ROLES
NEGATIVE = set(LABELS) - QUESTION_ROLES
BINARY = ["NON_QUESTION", "QUESTION"]


def candidates() -> list[Path]:
    """Any CSV in the audit folder that could hold reviewed labels."""
    found = []
    for path in sorted(AUDIT.glob("*.csv")):
        rows, fields = read_csv(path)
        filled = sum(1 for row in rows if (row.get("label") or "").strip())
        if filled:
            found.append(path)
    return found


def prepare() -> None:
    source = PDF_SAMPLES
    source.mkdir(parents=True, exist_ok=True)
    files = sorted(source.rglob("*.pdf"))
    if not files:
        raise SystemExit(f"Put PDFs in {source} first.")
    if CSV.exists() or LABELED.exists():
        saved = [backup(p) for p in (CSV, LABELED)]
        saved = [str(p) for p in saved if p]
        print("Backed up existing review files: " + (", ".join(saved) or "none"))
    rows: list[dict] = []
    missing: list[dict] = []
    for path in files:
        with pymupdf.open(path) as doc:
            for page in doc:
                number = 0
                for block in page.get_text("dict", sort=True)["blocks"]:
                    if block.get("type") != 0:
                        continue
                    for line in block.get("lines", []):
                        text = "".join(span["text"] for span in line["spans"]).strip()
                        if not text:
                            continue
                        number += 1
                        rows.append(
                            dict(
                                document=path.relative_to(source).as_posix(),
                                page=page.number + 1,
                                line=number,
                                text=text,
                                label="",
                                reason="",
                            )
                        )
                if not number:
                    missing.append(
                        {"document": str(path.relative_to(source)), "page": page.number + 1}
                    )
    write_csv(CSV, FIELDS, rows)
    (AUDIT / "coverage.json").write_text(
        json.dumps(
            {"pdfs": len(files), "lines": len(rows), "pages_without_text": missing},
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"{len(files)} PDFs | {len(rows)} text lines | {len(missing)} pages without text")
    print(f"Review: {CSV}")
    if missing:
        print("WARNING: No OCR in this audit. See coverage.json for pages that need OCR.")
    print("Labels:", ", ".join(LABELS))
    print("Use MIXED (or leave blank) to exclude a line from scoring.")


def find_review(explicit: str | None) -> Path:
    if explicit:
        path = Path(explicit)
        if not path.is_file():
            raise SystemExit(f"Review file not found: {path}")
        return path
    for path in (LABELED, CSV):
        if not path.is_file():
            continue
        rows, _ = read_csv(path)
        if any((row.get("label") or "").strip() for row in rows):
            return path
    found = candidates()
    hint = "\n".join(f"  - {p}" for p in found) or "  (none found)"
    raise SystemExit(
        "No labeled review file found.\n"
        f"Looked for: {LABELED}\n"
        "CSV files with labels:\n"
        f"{hint}\n"
        "Use --review PATH, or label rows in review.csv and save as review_labeled.csv."
    )


def score(review: str | None, model_path: str | None, skip_mixed: bool = True) -> None:
    import joblib
    from sklearn.metrics import classification_report, confusion_matrix

    path = find_review(review)
    rows, fieldnames = read_csv(path)
    if "label" not in fieldnames or "text" not in fieldnames:
        raise SystemExit(f"{path} needs 'text' and 'label' columns; found {fieldnames}")

    reviewed: list[tuple[dict, str]] = []
    skipped: Counter = Counter()
    bad: list[str] = []
    for row in rows:
        raw = (row.get("label") or "").strip()
        try:
            label = normalize_label(raw)
        except ValueError as error:
            bad.append(f"{row.get('document')} p{row.get('page')} line {row.get('line')}: {error}")
            continue
        if label is None or (skip_mixed and raw.upper() == "MIXED"):
            skipped[raw.upper() or "EMPTY"] += 1
            continue
        text = (row.get("text") or "").strip()
        if not text:
            skipped["NO_TEXT"] += 1
            continue
        reviewed.append((row, "QUESTION" if label in POSITIVE else "NON_QUESTION"))
    if bad:
        raise SystemExit("Unknown labels:\n" + "\n".join(bad[:20]) + "\nFix the labels and rerun.")

    gold = [label for _, label in reviewed]
    if len(set(gold)) < 2:
        counts = Counter(gold)
        raise SystemExit(
            f"{path}: found {len(gold)} scored lines with labels {dict(counts)}.\n"
            "Both questions and non-questions are required. Label at least a few "
            "HEADER/ANSWER/OTHER lines as well as QUESTION_START lines.\n"
            f"Exactly {len(rows)} rows were read; skipped: {dict(skipped)}."
        )

    model_file = Path(model_path) if model_path else ROOT / "models" / "baseline_v1" / "model.joblib"
    if not model_file.is_file():
        raise SystemExit(f"Model not found: {model_file}. Run train_baseline.py first.")
    model = joblib.load(model_file)

    texts = [row["text"] for row, _ in reviewed]
    predicted = model.predict(texts)
    labels = BINARY
    report = classification_report(gold, predicted, labels=labels, digits=4, zero_division=0)
    print(f"Review file: {path}")
    print(f"Reviewed: {len(gold)} / {len(rows)} lines; skipped: {dict(skipped)}")
    print(report)
    detail = classification_report(
        gold, predicted, labels=labels, output_dict=True, zero_division=0
    )
    detail["confusion_matrix"] = confusion_matrix(gold, predicted, labels=labels).tolist()
    metrics = OrderedDict(
        scope="Manually reviewed PDF text lines only; not end-to-end extraction",
        review_file=str(path.relative_to(ROOT)) if path.is_relative_to(ROOT) else str(path),
        model=str(model_file.relative_to(ROOT)) if model_file.is_relative_to(ROOT) else str(model_file),
        reviewed=len(gold),
        total=len(rows),
        skipped=dict(skipped),
        documents=len({row.get("document") for row, _ in reviewed}),
        binary=detail,
        by_document={},
    )
    for document in sorted({row.get("document") for row, _ in reviewed}):
        picked = [(row, actual, pred) for (row, actual), pred in zip(reviewed, predicted) if row.get("document") == document]
        gold_d = [actual for _, actual, _ in picked]
        pred_d = [pred for _, _, pred in picked]
        metrics["by_document"][document] = {
            "reviewed": len(picked),
            "metrics": classification_report(
                gold_d, pred_d, labels=labels, output_dict=True, zero_division=0
            ),
            "confusion_matrix": confusion_matrix(gold_d, pred_d, labels=labels).tolist(),
        }
    (AUDIT / "metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    error_fields = fieldnames + ["expected", "predicted"]
    errors = [
        {**{k: row.get(k, "") for k in fieldnames}, "expected": actual, "predicted": predicted_label}
        for (row, actual), predicted_label in zip(reviewed, predicted)
        if actual != predicted_label
    ]
    write_csv(AUDIT / "errors.csv", error_fields, errors)
    print(f"Saved metrics and {len(errors)} error rows in {AUDIT}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["prepare", "score"])
    parser.add_argument("--review", help="labeled CSV (default: review_labeled.csv)")
    parser.add_argument("--model", help="model.joblib to score (default: baseline_v1)")
    parser.add_argument(
        "--keep-mixed", action="store_true", help="still include MIXED rows (off by default)"
    )
    args = parser.parse_args()
    if args.action == "prepare":
        prepare()
    else:
        score(args.review, args.model, skip_mixed=not args.keep_mixed)
