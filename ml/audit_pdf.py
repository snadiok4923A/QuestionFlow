"""Create and score a local, manually labeled PDF line audit.
This measures line classification, NOT complete question extraction.
Only use PDFs you are allowed to process. No network calls are made.
"""
import argparse
import csv
import json
from pathlib import Path
import pymupdf

ROOT = Path(__file__).resolve().parent
AUDIT = ROOT / "data" / "pdf_audit"
CSV = AUDIT / "review.csv"
FIELDS = ["document", "page", "line", "text", "label", "reason"]
POSITIVE = {"Q_START", "Q_CONT"}
NEGATIVE = {"ANSWER", "HEADER", "INDEX", "INSTRUCTION", "OTHER"}
ALLOWED = POSITIVE | NEGATIVE | {"MIXED"}


def prepare():
    source = ROOT / "data" / "pdf_samples"
    source.mkdir(parents=True, exist_ok=True)
    files = sorted(source.rglob("*.pdf"))
    if not files:
        raise SystemExit(f"Put PDFs in {source} first.")
    if CSV.exists():
        raise SystemExit(f"Review file already exists: {CSV}. Back it up before creating another.")
    rows = []
    missing = []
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
                        rows.append(dict(document=path.relative_to(source).as_posix(),
                                         page=page.number + 1, line=number, text=text,
                                         label="", reason=""))
                if not number:
                    missing.append({"document": str(path.relative_to(source)), "page": page.number + 1})
    AUDIT.mkdir(parents=True, exist_ok=True)
    with CSV.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    (AUDIT / "coverage.json").write_text(json.dumps({"pdfs": len(files), "lines": len(rows), "pages_without_text": missing}, indent=2), encoding="utf-8")
    print(f"{len(files)} PDFs | {len(rows)} text lines | {len(missing)} pages without text")
    print(f"Review: {CSV}")
    if missing:
        print("WARNING: No OCR in this audit. See coverage.json for pages requiring OCR.")
    print("Labels:", ", ".join(sorted(ALLOWED)))
    print("Use MIXED for lines containing both question and unrelated content.")


def score():
    import joblib
    from sklearn.metrics import classification_report, confusion_matrix
    with CSV.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    reviewed = []
    skipped = 0
    for r in rows:
        label = r["label"].strip().upper()
        if not label or label == "MIXED":
            skipped += 1
            continue
        if label not in ALLOWED:
            raise SystemExit(f"Unknown label {label!r} at {r['document']} p{r['page']} line {r['line']}")
        reviewed.append((r, "QUESTION" if label in POSITIVE else "NON_QUESTION"))
    y = [label for _, label in reviewed]
    if len(set(y)) < 2:
        raise SystemExit("Label examples of both questions and non-questions before scoring.")
    model = joblib.load(ROOT / "models" / "baseline_v1" / "model.joblib")
    pred = model.predict([r["text"] for r, _ in reviewed])
    labels = ["NON_QUESTION", "QUESTION"]
    print(f"Reviewed: {len(y)} / {len(rows)} lines; skipped: {skipped}")
    print(classification_report(y, pred, labels=labels, digits=4, zero_division=0))
    report = {"scope": "Reviewed PDF text lines only; not end-to-end extraction", "reviewed": len(y), "total": len(rows), "skipped": skipped,
              "metrics": classification_report(y, pred, labels=labels, output_dict=True, zero_division=0),
              "confusion_matrix": confusion_matrix(y, pred, labels=labels).tolist()}
    (AUDIT / "metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    errors = []
    for (r, actual), predicted in zip(reviewed, pred):
        if actual != predicted:
            errors.append({**r, "expected": actual, "predicted": predicted})
    with (AUDIT / "errors.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS + ["expected", "predicted"])
        writer.writeheader()
        writer.writerows(errors)
    print(f"Saved {len(errors)} errors and metrics in {AUDIT}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["prepare", "score"])
    args = parser.parse_args()
    (prepare if args.action == "prepare" else score)()
