"""Local PDF audit with preprocessing and OCR fallback.

Samples five pages per PDF by default, or every page with --pages-per-pdf 0.
Writes a CSV that ``audit_pdf.py score`` can read after you label it.
No uploads and no paid APIs.

Columns beyond ``label`` are metadata: word confidence, a review flag, the
extraction method and the line box as page fractions. Nothing is dropped
silently; pages that fail are listed in coverage.json.
"""
from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

import pymupdf

from qf_common import AUDIT, FIELDS, PDF_SAMPLES, QUESTION_ROLES, backup, write_csv
from ocr_engine import (
    find_tesseract,
    native_is_usable,
    native_lines,
    ocr_page,
)

CSV = AUDIT / "review.csv"
OUT_FIELDS = FIELDS + ["confidence", "needs_review", "method", "bbox"]
MIN_LINE_CONF = 55.0


def selected_pages(count: int, limit: int) -> list[int]:
    if not limit or limit >= count:
        return list(range(count))
    if limit == 1:
        return [0]
    if limit >= 5:
        # Same pages as the first audit, so reviewed labels can be carried over.
        indices = {0, 1, 2}
        for i in range(1, limit - 2):
            indices.add(round(2 + (count - 3) * i / (limit - 3)))
        for i in range(count):
            if len(indices) >= limit:
                break
            indices.add(i)
        return sorted(i for i in indices if i < count)
    return sorted({round(i * (count - 1) / (limit - 1)) for i in range(limit)})


def select_pages(path: pymupdf.Document, spec: str | None, limit: int) -> list[int]:
    if not spec:
        return selected_pages(len(path), limit)
    pages: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            start, end = part.split("-", 1)
            pages.update(range(int(start) - 1, int(end)))
        else:
            pages.add(int(part) - 1)
    return sorted(p for p in pages if 0 <= p < len(path))


def page_rows(document: str, page_number: int, result, source: str) -> list[dict]:
    rows = []
    for number, line in enumerate(result.lines, 1):
        text = line.text.replace("\t", " ").strip()
        if not text:
            continue
        low = line.conf < MIN_LINE_CONF
        reason = f"{source}; OCR confidence={line.conf:.0f}"
        if low:
            reason += "; low confidence - check words"
        if result.dropped_words:
            reason += f"; {result.dropped_words} watermark words ignored"
        x0, y0, x1, y1 = line.fractions()
        rows.append(
            dict(
                document=document,
                page=page_number,
                line=number,
                text=text,
                label="",
                reason=reason,
                confidence=f"{line.conf:.1f}",
                needs_review="yes" if low else "no",
                method=result.method,
                bbox=f"{x0},{y0},{x1},{y1}",
            )
        )
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pages-per-pdf", type=int, default=5, help="0 = every page")
    parser.add_argument("--pages", help="explicit pages, e.g. 1,2,40-42")
    parser.add_argument("--doc", help="only this file name inside data/pdf_samples")
    parser.add_argument("--lang", default="eng")
    parser.add_argument("--dpi", type=int, default=300)
    parser.add_argument("--tesseract")
    parser.add_argument("--force-ocr", action="store_true")
    args = parser.parse_args()
    if args.pages_per_pdf < 0 or not 100 <= args.dpi <= 600:
        parser.error("Use a nonnegative page count and DPI between 100 and 600.")

    if CSV.exists():
        saved = backup(CSV)
        print(f"Backed up previous review CSV to {saved}")

    files = sorted(PDF_SAMPLES.rglob("*.pdf"))
    if args.doc:
        files = [p for p in files if p.name == args.doc]
    if not files:
        raise SystemExit(f"Put PDFs in {PDF_SAMPLES} first.")

    exe = find_tesseract(args.tesseract)
    rows: list[dict] = []
    coverage: list[dict] = []
    failures: list[dict] = []
    methods: Counter = Counter()

    for path in files:
        name = path.relative_to(PDF_SAMPLES).as_posix()
        with pymupdf.open(path) as doc:
            for index in select_pages(doc, args.pages, args.pages_per_pdf):
                page = doc[index]
                try:
                    native = native_lines(page)
                    if args.force_ocr or not native_is_usable(native):
                        result = ocr_page(page, exe, args.lang, args.dpi)
                    else:
                        result = native
                except Exception as error:
                    failures.append({"document": name, "page": index + 1, "error": str(error)})
                    print(f"FAILED {name} page {index + 1}: {error}", flush=True)
                    continue
                if not args.force_ocr and result.method == "native" and not native_is_usable(result):
                    fallback = ocr_page(page, exe, args.lang, args.dpi)
                    if fallback.lines:
                        result = fallback
                page_rows_list = page_rows(name, index + 1, result, result.method)
                rows.extend(page_rows_list)
                methods[result.method] += 1
                coverage.append(
                    {
                        "document": name,
                        "page": index + 1,
                        "method": result.method,
                        "lines": len(page_rows_list),
                        "mean_confidence": round(result.mean_conf, 1),
                        "skew_angle": result.angle,
                        "ink_ratio": round(result.ink_ratio, 3),
                        "dropped_words": result.dropped_words,
                        "low_confidence_lines": sum(
                            1 for row in page_rows_list if row["needs_review"] == "yes"
                        ),
                        "notes": result.warnings,
                    }
                )
                if not page_rows_list:
                    failures.append(
                        {
                            "document": name,
                            "page": index + 1,
                            "error": "no text detected",
                            "ink_ratio": round(result.ink_ratio, 3),
                        }
                    )
                print(
                    f"{name} | page {index + 1}/{len(doc)} | {result.method} | "
                    f"{len(page_rows_list)} lines | conf {result.mean_conf:.0f}",
                    flush=True,
                )

    AUDIT.mkdir(parents=True, exist_ok=True)
    write_csv(CSV, OUT_FIELDS, rows)
    covered = {item["page"] for item in coverage}
    (AUDIT / "coverage.json").write_text(
        json.dumps(
            {
                "pdfs": len(files),
                "pages_read": len(coverage),
                "lines": len(rows),
                "methods": dict(methods),
                "pages": coverage,
                "failures": failures,
                "total_pages": {
                    path.relative_to(PDF_SAMPLES).as_posix(): len(pymupdf.open(path))
                    for path in files
                },
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(
        f"PDFs: {len(files)} | pages read: {len(coverage)} ({len(covered)} unique) | "
        f"lines: {len(rows)} | failures: {len(failures)}"
    )
    print(f"Review: {CSV}")
    print("Labels are empty on purpose. Label rows, then save as review_labeled.csv.")
    if failures:
        print("Some pages produced no text. They are listed in coverage.json, not hidden.")


if __name__ == "__main__":
    main()
