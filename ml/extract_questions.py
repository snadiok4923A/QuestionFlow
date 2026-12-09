"""Build question blocks from line roles, and score them against manual labels.

Commands:
  extract  run OCR + the document-aware model on a PDF and print questions
  score    compare predicted blocks with gold blocks from doc_predictions.csv

Gold blocks come only from manual labels. Predicted blocks come from
out-of-fold predictions, so scoring never sees the answer it is scored on.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

import joblib

from doc_features import (
    ANSWER_CUE,
    CONJUNCTION_STARTS,
    FOOTER_CUE,
    HEADER_CUE,
    IMPERATIVES,
    INDEX_CUE,
    INSTRUCTION_CUE,
    INTERROGATIVES,
    NUMBER_MARKER,
    OPTION_MARKER,
    QUESTION_PHRASES,
    DocLine,
    feature_matrix,
    marker_of,
    parse_bbox,
    prepare_document,
)
from qf_common import AUDIT, MODELS, QUESTION_ROLES, normalize_text, read_csv

WRITE_DIR = AUDIT / "extraction"
INLINE_ANSWER = re.compile(r"\b(?:ans(?:wer)?|solution)\s*[:.\-]", re.I)
MARKS = re.compile(
    r"\s*(?:[\[(]\s*(\d{1,3})\s*(?:marks?|mks?|mrks?)\s*[\])]|[-–—]\s*(\d{1,3}))\s*$", re.I
)
NUMBER = re.compile(r"^\s*(?:q(?:uestion)?\s*(?:no\.?|number)?\s*[:.\-]?\s*)?(\d{1,3})\s*[.)\]:]\s+", re.I)
SUB = re.compile(r"(?:^|\s)\(?(?:[a-h]|[ivx]{1,4})\)\s+", re.I)
DOTTED_INDEX = re.compile(r"\.{4,}\s*\d{1,3}\s*$")


def clean_join(parts: list[str]) -> str:
    text = ""
    for part in parts:
        part = part.strip()
        if not part:
            continue
        if text.endswith("-") and part[:1].islower():
            text = text[:-1] + part
        else:
            text = f"{text} {part}".strip()
    return re.sub(r"\s+", " ", text).strip()


def strip_inline_answer(text: str) -> tuple[str, bool]:
    match = INLINE_ANSWER.search(text)
    if match and match.start() > 12:
        return text[: match.start()].strip(), True
    return text, False


def _questionish(text: str, kind: str | None) -> bool:
    probe = NUMBER_MARKER.sub("", text) if kind == "number" else text
    probe_low = probe.lower().lstrip("([{\"'")
    first_word = probe_low.split(" ")[0] if probe_low.split(" ") else ""
    return (
        text.endswith("?")
        or first_word in INTERROGATIVES
        or first_word in IMPERATIVES
        or any(probe_low.startswith(phrase) for phrase in QUESTION_PHRASES)
    )


def postprocess_roles(lines: list[DocLine], roles: list[str]) -> list[str]:
    """Deterministic clean-up of model roles using document rules.

    Mirrored in src/lib/docmodel/predict.ts. Keep the two in sync.
    """
    output = list(roles)
    block_words = 0

    def decide(index: int, role: str) -> str:
        text = lines[index].text.strip()
        low = text.lower()
        words = text.split()
        previous = output[index - 1] if index else ""
        kind, _, _ = marker_of(text)
        if not text:
            return role
        questionish = _questionish(text, kind)

        # "2. Define cloud computing." is a question even without a '?'.
        if kind == "number" and questionish:
            return "QUESTION_START"

        # Answer prose that continues after an answer line.
        if role not in QUESTION_ROLES and previous == "ANSWER" and kind is None:
            if not questionish and text.endswith("."):
                return "ANSWER"

        # A complete sentence after a complete question is answer prose.
        if (
            role == "QUESTION_CONTINUATION"
            and previous in QUESTION_ROLES
            and kind is None
            and not questionish
            and text.endswith(".")
            and text[:1].isupper()
            and len(words) >= 4
            and block_words >= 4
            and lines[index - 1].text.rstrip().endswith(".")
        ):
            return "ANSWER"

        if role not in QUESTION_ROLES:
            if previous in QUESTION_ROLES:
                previous_text = lines[index - 1].text.rstrip()
                if OPTION_MARKER.match(text) and len(text) < 110:
                    return "MCQ_OPTION"
                if (
                    previous_text.endswith(("•", "·", ","))
                    and kind != "number"
                ):
                    return "QUESTION_CONTINUATION"
                if not re.search(r"[.!?]\s*$", previous_text):
                    # A question block cannot stop in the middle of a sentence.
                    if (
                        not ANSWER_CUE.match(text)
                        and not FOOTER_CUE.match(text)
                        and not INDEX_CUE.search(text)
                        and not INSTRUCTION_CUE.match(text)
                    ):
                        return "QUESTION_CONTINUATION"
                if (
                    text[:1].islower()
                    or any(low.startswith(c + " ") for c in CONJUNCTION_STARTS)
                ) and not ANSWER_CUE.match(text):
                    return "QUESTION_CONTINUATION"
            return role

        # Question roles: demote page furniture and section headers.
        if (
            previous in QUESTION_ROLES
            and lines[index - 1].text.rstrip().endswith(("•", "·", ","))
            and kind != "number"
        ):
            return "QUESTION_CONTINUATION"
        if len(text) < 45 and FOOTER_CUE.match(text):
            return "FOOTER"
        if INDEX_CUE.search(text) or DOTTED_INDEX.search(text):
            return "INDEX"
        if INSTRUCTION_CUE.match(text):
            return "INSTRUCTION"
        letters = [ch for ch in text if ch.isalpha()]
        if (
            len(text) < 70
            and HEADER_CUE.search(text)
            and letters
            and sum(ch.isupper() for ch in letters) > 0.6 * len(letters)
        ):
            return "HEADER"
        return role

    for index in range(len(lines)):
        output[index] = decide(index, output[index])
        role = output[index]
        if role == "QUESTION_START":
            block_words = len(lines[index].text.split())
        elif role in QUESTION_ROLES:
            block_words += len(lines[index].text.split())
        else:
            block_words = 0
    return output


def build_blocks(lines: list[DocLine], roles: list[str]) -> list[dict]:
    blocks: list[dict] = []
    current: dict | None = None

    def close() -> None:
        nonlocal current
        if current:
            text = clean_join(current["parts"])
            text, removed = strip_inline_answer(text)
            marks = MARKS.search(text)
            marks_value = None
            if marks:
                marks_value = int(next(g for g in marks.groups() if g))
                text = MARKS.sub("", text)
            if len(text) >= 4:
                current.update(
                    text=text,
                    marks=marks_value,
                    answer_removed=removed,
                    sub_questions=len(SUB.findall(text)) or None,
                    pages=sorted({line.page for line in lines[current["start"]: current["end"] + 1]}),
                )
                blocks.append(current)
        current = None

    for index, (line, role) in enumerate(zip(lines, roles)):
        if role in ("QUESTION_START", "SUB_QUESTION") or (
            role == "QUESTION_CONTINUATION" and current is None
        ):
            close()
            current = {
                "start": index,
                "end": index,
                "parts": [line.text],
                "number": (NUMBER.match(line.text).group(1) if NUMBER.match(line.text) else None),
                "role": role,
                "confidence": line.confidence,
            }
        elif role in ("QUESTION_CONTINUATION", "MCQ_OPTION") and current is not None:
            current["parts"].append(line.text)
            current["end"] = index
            current["confidence"] = min(current["confidence"], line.confidence)
        else:
            close()
    close()
    return blocks


def score() -> None:
    rows, _ = read_csv(AUDIT / "doc_predictions.csv")
    by_document: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        by_document[row["document"]].append(row)

    totals = Counter()
    per_document: dict[str, dict] = {}
    errors: list[dict] = []

    for document, items in by_document.items():
        items.sort(key=lambda r: (int(r["page"]), int(r["line"])))
        lines = [
            DocLine(
                text=row["text"],
                document=document,
                page=int(row["page"]),
                line=int(row["line"]),
            )
            for row in items
        ]
        raw_roles = [row["predicted"] for row in items]
        gold_blocks = build_blocks(lines, [row["gold"] for row in items])
        raw_blocks = build_blocks(lines, raw_roles)
        pred_blocks = build_blocks(lines, postprocess_roles(lines, raw_roles))
        totals["raw_pred_blocks"] += len(raw_blocks)
        totals["raw_start_tp"] += len(
            {block["start"] for block in raw_blocks} & {block["start"] for block in gold_blocks}
        )
        totals["raw_start_fp"] += len(
            {block["start"] for block in raw_blocks} - {block["start"] for block in gold_blocks}
        )
        totals["raw_start_fn"] += len(
            {block["start"] for block in gold_blocks} - {block["start"] for block in raw_blocks}
        )
        gold_starts = {block["start"] for block in gold_blocks}
        pred_starts = {block["start"] for block in pred_blocks}
        matched = gold_starts & pred_starts
        exact = sum(
            1
            for block in gold_blocks
            if block["start"] in matched
            and _same(block, next(b for b in pred_blocks if b["start"] == block["start"]))
        )
        overlaps = [_overlap(block, pred_blocks) for block in gold_blocks]
        merged = sum(1 for item in overlaps if item > 1)
        split = sum(1 for block in gold_blocks if start_count(pred_blocks, block) > 1)
        coverage = [item for item in overlaps if item > 0]

        totals["gold_blocks"] += len(gold_blocks)
        totals["pred_blocks"] += len(pred_blocks)
        totals["start_tp"] += len(matched)
        totals["start_fp"] += len(pred_starts - gold_starts)
        totals["start_fn"] += len(gold_starts - pred_starts)
        totals["exact_complete"] += exact
        totals["overlap_blocks"] += len(coverage)
        totals["merged"] += merged
        totals["split"] += split

        per_document[document] = {
            "gold_blocks": len(gold_blocks),
            "predicted_blocks": len(pred_blocks),
            "start_matches": len(matched),
            "complete_text_matches": exact,
            "merged_blocks": merged,
            "split_blocks": split,
        }
        for block in gold_blocks:
            if block["start"] not in matched:
                errors.append(
                    {
                        "document": document,
                        "page": lines[block["start"]].page,
                        "error": "missed question start",
                        "gold": block["text"],
                        "predicted": "",
                    }
                )
        for block in pred_blocks:
            if block["start"] not in gold_starts:
                errors.append(
                    {
                        "document": document,
                        "page": lines[block["start"]].page,
                        "error": "false question start",
                        "gold": "",
                        "predicted": block["text"],
                    }
                )

    precision = totals["start_tp"] / max(1, totals["start_tp"] + totals["start_fp"])
    recall = totals["start_tp"] / max(1, totals["start_tp"] + totals["start_fn"])
    f1 = 2 * precision * recall / max(1e-9, precision + recall)
    raw_precision = totals["raw_start_tp"] / max(1, totals["raw_start_tp"] + totals["raw_start_fp"])
    raw_recall = totals["raw_start_tp"] / max(1, totals["raw_start_tp"] + totals["raw_start_fn"])
    raw_f1 = 2 * raw_precision * raw_recall / max(1e-9, raw_precision + raw_recall)
    complete = totals["exact_complete"] / max(1, totals["gold_blocks"])
    report = {
        "scope": "Complete question blocks from out-of-fold predictions",
        "totals": dict(totals),
        "question_start_precision": precision,
        "question_start_recall": recall,
        "question_start_f1": f1,
        "without_rules": {
            "precision": raw_precision,
            "recall": raw_recall,
            "f1": raw_f1,
            "predicted_blocks": totals["raw_pred_blocks"],
        },
        "complete_text_accuracy": complete,
        "block_overlap_coverage": totals["overlap_blocks"] / max(1, totals["gold_blocks"]),
        "per_document": per_document,
    }
    WRITE_DIR.mkdir(parents=True, exist_ok=True)
    (WRITE_DIR / "extraction_metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    with (WRITE_DIR / "extraction_errors.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=["document", "page", "error", "gold", "predicted"])
        writer.writeheader()
        writer.writerows(errors)
    print(f"Gold blocks: {totals['gold_blocks']} | predicted: {totals['pred_blocks']}")
    print(f"Start precision {precision:.4f} | recall {recall:.4f} | F1 {f1:.4f}")
    print(f"Without clean-up rules: F1 {raw_f1:.4f}, blocks {totals['raw_pred_blocks']}")
    print(f"Complete text accuracy {complete:.4f}; merged {totals['merged']}; split {totals['split']}")
    print(f"Saved {WRITE_DIR / 'extraction_metrics.json'}")


def start_count(pred_blocks: list[dict], gold: dict) -> int:
    return sum(1 for block in pred_blocks if gold["start"] <= block["start"] <= gold["end"])


def _overlap(gold: dict, pred_blocks: list[dict]) -> int:
    """How many gold blocks the predicted block covering this start spans."""
    covering = [block for block in pred_blocks if block["start"] <= gold["start"] <= block["end"]]
    if not covering:
        return 0
    block = max(covering, key=lambda item: item["end"])
    return sum(1 for other in pred_blocks if gold["start"] <= other["start"] <= block["end"])


def _same(a: dict, b: dict) -> bool:
    return normalize_text(a["text"]).lower() == normalize_text(b["text"]).lower()


def extract(pdf: Path, output: Path | None, pages_spec: str | None, use_ocr: bool) -> None:
    import pymupdf
    from ocr_engine import find_tesseract, native_is_usable, native_lines, ocr_page

    model_file = MODELS / "doc_v1" / "model.joblib"
    if not model_file.is_file():
        raise SystemExit("Train the document model first: python train_doc_model.py")
    model = joblib.load(model_file)
    exe = find_tesseract() if use_ocr else None

    with pymupdf.open(pdf) as doc:
        indexes = (
            [int(p) - 1 for p in pages_spec.split(",") if p.strip()]
            if pages_spec
            else list(range(len(doc)))
        )
        lines: list[DocLine] = []
        failures: list[dict] = []
        for index in indexes:
            page = doc[index]
            result = native_lines(page)
            if use_ocr and not native_is_usable(result):
                result = ocr_page(page, exe, dpi=300)
            if not result.lines:
                failures.append({"page": index + 1, "error": "no text"})
                continue
            for number, line in enumerate(result.lines, 1):
                lines.append(
                    DocLine(
                        text=line.text,
                        document=pdf.name,
                        page=index + 1,
                        line=number,
                        confidence=line.conf,
                        bbox=line.fractions(),
                    )
                )
    lines = prepare_document(lines)
    if not lines:
        raise SystemExit("No text found in this PDF.")
    features = feature_matrix(lines)
    roles = postprocess_roles(lines, [str(role) for role in model.predict(features)])
    blocks = build_blocks(lines, roles)
    payload = {
        "pdf": str(pdf),
        "pages": len(indexes),
        "failures": failures,
        "questions": [
            {
                "number": block["number"],
                "text": block["text"],
                "page": lines[block["start"]].page,
                "pages": block["pages"],
                "marks": block["marks"],
                "subQuestions": block["sub_questions"],
                "confidence": round(block["confidence"] / 100, 2),
                "answerRemoved": block["answer_removed"],
            }
            for block in blocks
        ],
    }
    print(f"{len(blocks)} questions from {len(lines)} lines, {len(failures)} pages without text")
    if output:
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Saved {output}")
    else:
        for question in payload["questions"]:
            number = question["number"] or "-"
            print(f"[p{question['page']} {number}] {question['text'][:160]}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("score")
    run = sub.add_parser("extract")
    run.add_argument("pdf", type=Path)
    run.add_argument("--out", type=Path)
    run.add_argument("--pages", help="1,2,40-42")
    run.add_argument("--no-ocr", action="store_true")
    args = parser.parse_args()
    if args.action == "score":
        score()
    else:
        extract(args.pdf, args.out, args.pages, not args.no_ocr)


if __name__ == "__main__":
    main()
