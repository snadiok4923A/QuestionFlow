"""Shared paths, label taxonomy and CSV helpers for the local ML pipeline.

Everything here is offline. No network calls, no paid services.
"""
from __future__ import annotations

import csv
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
AUDIT = DATA / "pdf_audit"
PDF_SAMPLES = DATA / "pdf_samples"
MODELS = ROOT / "models"

# Line-level roles for document-aware question recognition.
LABELS = [
    "QUESTION_START",
    "QUESTION_CONTINUATION",
    "MCQ_OPTION",
    "SUB_QUESTION",
    "INSTRUCTION",
    "ANSWER",
    "HEADER",
    "FOOTER",
    "INDEX",
    "OTHER",
]

# Roles whose text belongs to a question block.
QUESTION_ROLES = {
    "QUESTION_START",
    "QUESTION_CONTINUATION",
    "MCQ_OPTION",
    "SUB_QUESTION",
}

# Old labels from review_labeled.csv are kept and mapped, never overwritten.
ALIASES = {
    "Q_START": "QUESTION_START",
    "Q_CONT": "QUESTION_CONTINUATION",
    "QUESTION": "QUESTION_START",
    "NON_QUESTION": "OTHER",
    "QUESTION_TEXT": "QUESTION_CONTINUATION",
    "MCQ": "MCQ_OPTION",
    "OPTION": "MCQ_OPTION",
    "SUB": "SUB_QUESTION",
    "SUBQ": "SUB_QUESTION",
    "ANS": "ANSWER",
    "SOLUTION": "ANSWER",
    "INDEX_LINE": "INDEX",
    "INSTR": "INSTRUCTION",
    "RUNNING_HEADER": "HEADER",
    "RUNNING_FOOTER": "FOOTER",
    "MIXED": None,
    "SKIP": None,
    "": None,
}

FIELDS = ["document", "page", "line", "text", "label", "reason"]
# Added by the improved OCR audit; optional everywhere else.
EXTRA_FIELDS = ["confidence", "needs_review", "method", "bbox"]


def normalize_label(value: str) -> str | None:
    """Map a reviewed label to the fine taxonomy, or None to skip the row."""
    key = (value or "").strip().upper().replace(" ", "_").replace("-", "_")
    if key in LABELS:
        return key
    if key in ALIASES:
        return ALIASES[key]
    raise ValueError(f"unknown label {value!r}")


def normalize_text(text: str) -> str:
    return " ".join((text or "").split())


def read_csv(path: Path) -> tuple[list[dict], list[str]]:
    """Read a review CSV, tolerating UTF-8 BOM, UTF-8 and Windows-1252."""
    for encoding in ("utf-8-sig", "utf-8", "cp1252"):
        try:
            with path.open(encoding=encoding, newline="") as handle:
                reader = csv.DictReader(handle)
                rows = list(reader)
                return rows, list(reader.fieldnames or [])
        except UnicodeDecodeError:
            continue
    raise SystemExit(f"Could not read {path} as UTF-8 or Windows-1252.")


def write_csv(path: Path, fieldnames: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
    os.replace(tmp, path)


def backup(path: Path, folder: Path | None = None) -> Path | None:
    """Copy a reviewed file once. Never overwrite an older backup."""
    if not path.exists():
        return None
    folder = folder or path.parent / "backups"
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / path.name
    index = 1
    while target.exists():
        target = folder / f"{path.stem}.{index}{path.suffix}"
        index += 1
    shutil.copy2(path, target)
    return target
