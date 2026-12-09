"""Carry manual labels from review_labeled.csv onto the new OCR rows.

The manual file is never changed. Labels are matched per page with a sequence
alignment, because the improved OCR splits and joins lines differently.
Unmatched rows are left blank and listed for review; no label is invented.

Output: data/pdf_audit/review_fine.csv
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from pathlib import Path

from qf_common import (
    AUDIT,
    LABELS,
    QUESTION_ROLES,
    backup,
    normalize_label,
    normalize_text,
    read_csv,
    write_csv,
)
from doc_features import OPTION_MARKER, ROMAN_MARKER, parse_bbox

LABELED = AUDIT / "review_labeled.csv"
NEW = AUDIT / "review.csv"
OUT = AUDIT / "review_fine.csv"
FIELDS = [
    "document", "page", "line", "text", "label", "label_source", "match_score",
    "confidence", "needs_review", "method", "bbox", "reason",
]


def tokens(text: str) -> set[str]:
    return {t for t in normalize_text(text).lower().split() if len(t) > 1}


def similarity(a: str, b: str) -> float:
    a_norm, b_norm = normalize_text(a).lower(), normalize_text(b).lower()
    if not a_norm or not b_norm:
        return 0.0
    if a_norm == b_norm:
        return 1.0
    first, second = tokens(a_norm), tokens(b_norm)
    if not first or not second:
        return 0.0
    jaccard = len(first & second) / len(first | second)
    shorter, longer = sorted((a_norm, b_norm), key=len)
    containment = len(shorter) / len(longer) if longer.startswith(shorter) else 0.0
    return max(jaccard, containment * 0.95)


def align(olds: list[dict], news: list[dict], gap_penalty: float = 0.35) -> list[tuple[int, int]]:
    """Sequence alignment that allows inserts and deletes, not reordering."""
    n, m = len(olds), len(news)
    score = [[0.0] * (m + 1) for _ in range(n + 1)]
    move = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        score[i][0] = score[i - 1][0] - gap_penalty
        move[i][0] = 1
    for j in range(1, m + 1):
        score[0][j] = score[0][j - 1] - gap_penalty
        move[0][j] = 2
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            sim = similarity(olds[i - 1]["text"], news[j - 1]["text"])
            options = (
                (score[i - 1][j - 1] + (sim * 2 - 0.5 if sim >= 0.45 else -1.0), 0, sim),
                (score[i - 1][j] - gap_penalty, 1, 0.0),
                (score[i][j - 1] - gap_penalty, 2, 0.0),
            )
            best_value, best_move, best_sim = max(options, key=lambda item: item[0])
            score[i][j] = best_value
            move[i][j] = best_move
            if best_move == 0:
                score[i][j] = best_value
    pairs: list[tuple[int, int, float]] = []
    i, j = n, m
    while i > 0 and j > 0:
        step = move[i][j]
        if step == 0:
            sim = similarity(olds[i - 1]["text"], news[j - 1]["text"])
            if sim >= 0.45:
                pairs.append((i - 1, j - 1, sim))
            i, j = i - 1, j - 1
        elif step == 1:
            i -= 1
        else:
            j -= 1
    pairs.reverse()
    return [(a, b) for a, b, _ in pairs], {(a, b): s for a, b, s in pairs}


def refine(label: str, text: str, prev_text: str, next_text: str) -> str:
    """Split an existing manual label into the finer role, using clear rules."""
    if label == "QUESTION_START" and ROMAN_MARKER.match(text):
        if prev_text and (prev_text.rstrip().endswith("?") or "?" in prev_text):
            return "SUB_QUESTION"
    if label == "QUESTION_CONTINUATION":
        if OPTION_MARKER.match(text) and len(normalize_text(text)) < 100:
            neighbour_option = bool(
                OPTION_MARKER.match(prev_text or "") or OPTION_MARKER.match(next_text or "")
            )
            follows_stem = bool(prev_text) and (
                prev_text.rstrip().endswith("?") or prev_text.rstrip().endswith(":")
            )
            if neighbour_option or follows_stem:
                return "MCQ_OPTION"
        if ROMAN_MARKER.match(text):
            return "SUB_QUESTION"
    return label


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--labeled", default=str(LABELED))
    parser.add_argument("--review", default=str(NEW))
    parser.add_argument("--out", default=str(OUT))
    parser.add_argument("--min-similarity", type=float, default=0.45)
    args = parser.parse_args()

    labeled_path, review_path, out_path = Path(args.labeled), Path(args.review), Path(args.out)
    if not labeled_path.is_file():
        raise SystemExit(f"Missing manual labels: {labeled_path}")
    if not review_path.is_file():
        raise SystemExit(f"Missing OCR rows: {review_path}. Run audit_pdf_ocr.py first.")

    old_rows, _ = read_csv(labeled_path)
    new_rows, _ = read_csv(review_path)

    olds_by_page: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for row in old_rows:
        label = normalize_label(row.get("label", ""))
        if label is None:
            continue
        old_row = dict(row)
        old_row["fine_label"] = label
        olds_by_page[(row["document"], str(row["page"]))].append(old_row)
    for items in olds_by_page.values():
        items.sort(key=lambda r: int(r["line"]))

    news_by_page: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for index, row in enumerate(new_rows):
        row["_index"] = index
        news_by_page[(row["document"], str(row["page"]))].append(row)

    matched = 0
    sources: Counter = Counter()
    labels: Counter = Counter()
    output: list[dict] = []
    review_needed = 0

    for key, news in news_by_page.items():
        olds = olds_by_page.get(key, [])
        mapping: dict[int, tuple[int, float]] = {}
        if olds:
            pairs, scores = align(olds, news)
            for old_index, new_index in pairs:
                mapping[new_index] = (old_index, scores[(old_index, new_index)])
            # One reviewed line often becomes two OCR lines. Give both fragments
            # the same reviewed label when the joined text matches that line.
            used = {old_index for old_index, _ in mapping.values()}
            unmatched = [j for j in range(len(news)) if j not in mapping]
            for j in unmatched:
                for first, second in ((j, j + 1), (j - 1, j)):
                    if first < 0 or second >= len(news):
                        continue
                    if first not in unmatched or second not in unmatched:
                        continue
                    joined = f"{news[first]['text']} {news[second]['text']}"
                    best = max(
                        (i for i in range(len(olds)) if i not in used),
                        key=lambda i: similarity(olds[i]["text"], joined),
                        default=None,
                    )
                    if best is None:
                        continue
                    score = similarity(olds[best]["text"], joined)
                    if score >= 0.7:
                        mapping[first] = mapping[second] = (best, score)
                        used.add(best)
                        break
            # A short OCR fragment that sits inside a reviewed line inherits
            # that line's label. It never overwrites a direct match.
            snapshot = list(mapping.items())
            for j in [x for x in range(len(news)) if x not in mapping]:
                fragment = tokens(news[j]["text"])
                if len(fragment) < 2:
                    continue
                best, best_score = None, 0.0
                for _, (candidate, _) in snapshot:
                    old_tokens = tokens(olds[candidate]["text"])
                    if not old_tokens:
                        continue
                    share = len(fragment & old_tokens) / len(fragment)
                    if share > best_score:
                        best, best_score = candidate, share
                if best is not None and best_score >= 0.8:
                    mapping[j] = (best, best_score)
        for new_index, row in enumerate(news):
            entry = {
                "document": row["document"],
                "page": row["page"],
                "line": row["line"],
                "text": row["text"],
                "label": "",
                "label_source": "none",
                "match_score": "",
                "confidence": row.get("confidence", ""),
                "needs_review": row.get("needs_review", ""),
                "method": row.get("method", ""),
                "bbox": row.get("bbox", ""),
                "reason": row.get("reason", ""),
            }
            hit = mapping.get(new_index)
            if hit:
                position, score = hit
                old_row = olds[position]
                prev_text = olds[position - 1]["text"] if position > 0 else ""
                next_text = olds[position + 1]["text"] if position + 1 < len(olds) else ""
                label = refine(old_row["fine_label"], row["text"], prev_text, next_text)
                entry["label"] = label
                if score >= 0.99 and normalize_text(row["text"]).lower() == normalize_text(old_row["text"]).lower():
                    entry["label_source"] = "manual"
                elif label != old_row["fine_label"]:
                    entry["label_source"] = "manual+rule"
                else:
                    entry["label_source"] = "manual+merge"
                entry["match_score"] = f"{score:.2f}"
                matched += 1
                sources[entry["label_source"]] += 1
                labels[label] += 1
            else:
                review_needed += 1
            output.append(entry)

    output.sort(key=lambda r: (r["document"], int(r["page"]), int(r["line"])))
    if out_path.exists():
        print(f"Backed up previous {out_path.name} to {backup(out_path)}")
    write_csv(out_path, FIELDS, output)

    print(f"Rows: {len(output)} | labels carried: {matched} | need a manual label: {review_needed}")
    print(f"Sources: {dict(sources)}")
    print(f"Labels: {dict(labels)}")
    missing = [label for label in LABELS if label not in labels]
    if missing:
        print(f"Not represented yet: {', '.join(missing)}")
    print(f"Saved {out_path}")
    print("Rows with an empty label are new OCR lines. Label them in review_fine.csv.")


if __name__ == "__main__":
    main()
