"""Train a document-aware line classifier and evaluate it honestly.

Evaluation is leave-one-document-out: every fold trains on four PDFs and tests
on the fifth. That prevents leakage from the same page or document.

The baseline model is kept untouched and scored on the same rows for reference.
"""
from __future__ import annotations

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

import joblib
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from doc_features import FEATURE_NAMES, DocLine, feature_matrix, parse_bbox, prepare_document
from qf_common import AUDIT, LABELS, MODELS, QUESTION_ROLES, normalize_label, read_csv

FINE = AUDIT / "review_fine.csv"
OUTPUT = MODELS / "doc_v1"
BINARY = ["NON_QUESTION", "QUESTION"]


def load_lines(path: Path) -> tuple[list[DocLine], int]:
    rows, _ = read_csv(path)
    by_document: dict[str, list[DocLine]] = defaultdict(list)
    skipped = 0
    for row in rows:
        raw = (row.get("label") or "").strip()
        if not raw:
            skipped += 1
            continue
        label = normalize_label(raw)
        if label is None:
            skipped += 1
            continue
        try:
            confidence = float(row.get("confidence") or 99)
        except ValueError:
            confidence = 99.0
        by_document[row["document"]].append(
            DocLine(
                text=row["text"],
                document=row["document"],
                page=int(row["page"]),
                line=int(row["line"]),
                label=label,
                bbox=parse_bbox(row.get("bbox")),
                confidence=confidence,
            )
        )
    lines: list[DocLine] = []
    for document in sorted(by_document):
        lines.extend(prepare_document(by_document[document]))
    return lines, skipped


def binary(label: str) -> str:
    return "QUESTION" if label in QUESTION_ROLES else "NON_QUESTION"


def make_model() -> Pipeline:
    return Pipeline(
        [
            ("scale", StandardScaler()),
            (
                "classifier",
                LogisticRegression(
                    C=1.0, class_weight="balanced", max_iter=4000, random_state=42
                ),
            ),
        ]
    )


def summarise(y_true: list[str], y_pred: list[str], labels: list[str]) -> dict:
    report = classification_report(
        y_true, y_pred, labels=labels, output_dict=True, zero_division=0
    )
    report["confusion_matrix"] = confusion_matrix(y_true, y_pred, labels=labels).tolist()
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", default=str(FINE))
    parser.add_argument("--out", default=str(OUTPUT))
    parser.add_argument(
        "--filter-garbage",
        action="store_true",
        help="also drop rows flagged needs_review (off by default: OCR noise is realistic)",
    )
    args = parser.parse_args()

    lines, skipped = load_lines(Path(args.data))
    if not lines:
        raise SystemExit("No labeled rows. Run build_doc_dataset.py, then label review_fine.csv.")
    if args.filter_garbage:
        before = len(lines)
        lines = [line for line in lines if line.confidence >= 55]
        print(f"Dropped {before - len(lines)} low-confidence rows.")

    documents = sorted({line.document for line in lines})
    present = [label for label in LABELS if any(line.label == label for line in lines)]
    print(f"Rows: {len(lines)} | documents: {len(documents)} | classes: {len(present)}")
    print("Class counts:", dict(Counter(line.label for line in lines)))
    if len(documents) < 2:
        raise SystemExit("Leave-one-document-out needs at least two documents.")

    features = feature_matrix(lines)
    gold = [line.label for line in lines]
    by_document_index: dict[str, list[int]] = defaultdict(list)
    for index, line in enumerate(lines):
        by_document_index[line.document].append(index)

    oof = ["" for _ in lines]
    fold_reports: dict[str, dict] = {}
    for document in documents:
        test_index = by_document_index[document]
        train_index = [i for i, line in enumerate(lines) if line.document != document]
        model = make_model()
        model.fit([features[i] for i in train_index], [gold[i] for i in train_index])
        predictions = model.predict([features[i] for i in test_index])
        for index, prediction in zip(test_index, predictions):
            oof[index] = str(prediction)
        fold_reports[document] = summarise(
            [gold[i] for i in test_index], [str(p) for p in predictions],
            [label for label in present if label in set(gold[i] for i in test_index)],
        )
        print(f"  fold {document}: {len(test_index)} rows tested")

    fine_report = summarise(gold, oof, present)
    gold_binary = [binary(label) for label in gold]
    pred_binary = [binary(label) for label in oof]
    binary_report = summarise(gold_binary, pred_binary, BINARY)

    baseline_file = MODELS / "baseline_v1" / "model.joblib"
    baseline_comparison = {}
    if baseline_file.is_file():
        baseline = joblib.load(baseline_file)
        baseline_pred = [str(p) for p in baseline.predict([line.text for line in lines])]
        baseline_report = summarise(gold_binary, baseline_pred, BINARY)
        baseline_comparison = {
            "model": "models/baseline_v1 (public text only)",
            "metrics": baseline_report,
            "question_f1": baseline_report["QUESTION"]["f1-score"],
            "accuracy": baseline_report["accuracy"],
        }
        print(
            "Baseline on these PDF rows: accuracy "
            f"{baseline_report['accuracy']:.4f}, question F1 {baseline_report['QUESTION']['f1-score']:.4f}"
        )

    question = binary_report["QUESTION"]
    print(f"Document-aware (leave-one-document-out): accuracy {fine_report['accuracy']:.4f}")
    print(
        f"Question precision {question['precision']:.4f} | recall {question['recall']:.4f} | "
        f"F1 {question['f1-score']:.4f}"
    )
    print(f"Macro F1 (all roles) {fine_report['macro avg']['f1-score']:.4f}")

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    metrics = {
        "scope": "Leave-one-document-out on manually labeled PDF lines",
        "data": str(Path(args.data).name),
        "rows": len(lines),
        "unlabeled_rows_skipped": skipped,
        "documents": documents,
        "classes": present,
        "class_counts": dict(Counter(gold)),
        "binary": binary_report,
        "fine": fine_report,
        "per_fold": fold_reports,
        "baseline_on_same_rows": baseline_comparison,
        "caveat": "Five documents only. Treat these numbers as a small-sample estimate.",
    }
    (out_dir / "metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    with (AUDIT / "doc_predictions.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.writer(handle)
        writer.writerow(["document", "page", "line", "text", "gold", "predicted", "correct"])
        for line, actual, predicted in zip(lines, gold, oof):
            writer.writerow(
                [line.document, line.page, line.line, line.text, actual, predicted,
                 "yes" if actual == predicted else "no"]
            )

    # Final model for the browser: trained on every reviewed document.
    final = make_model()
    final.fit(features, gold)
    joblib.dump(final, out_dir / "model.joblib", compress=3)
    scaler: StandardScaler = final.named_steps["scale"]
    classifier: LogisticRegression = final.named_steps["classifier"]
    weights = {
        "version": 1,
        "trained_on": documents,
        "rows": len(lines),
        "features": FEATURE_NAMES,
        "classes": [str(c) for c in classifier.classes_],
        "mean": [float(v) for v in scaler.mean_],
        "scale": [float(v) if v else 1.0 for v in scaler.scale_],
        "coef": [[float(v) for v in row] for row in classifier.coef_],
        "intercept": [float(v) for v in classifier.intercept_],
        "notes": "Scores are softmax(logits). Left-to-right feature order matches FEATURE_NAMES.",
    }
    (out_dir / "weights.json").write_text(json.dumps(weights), encoding="utf-8")
    size_kb = (out_dir / "weights.json").stat().st_size / 1024
    print(f"Saved model, metrics and weights to {out_dir} (weights {size_kb:.0f} kB)")
    print("Reminder: the fold scores above are the honest estimate, not the final fit.")


if __name__ == "__main__":
    main()
