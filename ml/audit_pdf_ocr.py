"""Local PDF audit with OCR fallback. Samples five pages per PDF by default.
Writes a CSV compatible with audit_pdf.py score. No uploads or paid APIs.
"""
import argparse
import csv
import json
import os
from pathlib import Path
import shutil
import subprocess
import io
from collections import defaultdict
import pymupdf
from audit_pdf import AUDIT, CSV, FIELDS, ROOT


def find_tesseract(explicit):
    candidates = [explicit, shutil.which("tesseract")]
    for env in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
        if os.environ.get(env):
            candidates.append(str(Path(os.environ[env]) / "Tesseract-OCR" / "tesseract.exe"))
    for c in candidates:
        if c and Path(c).is_file():
            return c
    raise SystemExit("Tesseract not found. Install UB-Mannheim.TesseractOCR or use --tesseract PATH.")


def native_lines(page):
    out = []
    flags = pymupdf.TEXTFLAGS_DICT & ~pymupdf.TEXT_PRESERVE_IMAGES
    for block in page.get_text("dict", flags=flags, sort=True)["blocks"]:
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            text = "".join(s["text"] for s in line["spans"]).strip()
            if text:
                out.append((text, "native"))
    return out


def ocr_lines(page, exe, lang, dpi):
    pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY, alpha=False)
    proc = subprocess.run(
        [exe, "stdin", "stdout", "--dpi", str(dpi), "-l", lang, "--psm", "3", "tsv"],
        input=pix.tobytes("png"), capture_output=True, timeout=180, check=True)
    groups = defaultdict(list)
    for r in csv.DictReader(io.StringIO(proc.stdout.decode("utf-8")), delimiter="\t"):
        text = (r.get("text") or "").strip()
        if r.get("level") != "5" or not text:
            continue
        key = tuple(r[k] for k in ("page_num", "block_num", "par_num", "line_num"))
        groups[key].append((text, float(r["conf"])))
    result = []
    for words in groups.values():
        conf = sum(c for _, c in words) / len(words)
        reason = f"OCR confidence={conf:.1f}" + ("; review low confidence" if conf < 75 else "")
        result.append((" ".join(w for w, _ in words), reason))
    return result


def selected_pages(count, limit):
    if not limit or limit >= count:
        return range(count)
    if limit == 1:
        return [0]
    # Include cover, first question pages, middle and last page.
    if limit >= 5:
        indices = {0, 1, 2}
        for i in range(1, limit - 2):
            indices.add(round(2 + (count - 3) * i / (limit - 3)))
        for i in range(count):
            if len(indices) >= limit:
                break
            indices.add(i)
        return sorted(indices)
    return sorted({round(i * (count - 1) / (limit - 1)) for i in range(limit)})


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--pages-per-pdf", type=int, default=5, help="0 = every page")
    p.add_argument("--lang", default="eng")
    p.add_argument("--dpi", type=int, default=300)
    p.add_argument("--tesseract")
    p.add_argument("--force-ocr", action="store_true")
    args = p.parse_args()
    if args.pages_per_pdf < 0 or not 100 <= args.dpi <= 400:
        p.error("Use nonnegative page count and DPI between 100 and 400.")
    if CSV.exists():
        raise SystemExit(f"Existing {CSV}; back it up before rerunning.")
    source = ROOT / "data" / "pdf_samples"
    files = sorted(source.rglob("*.pdf"))
    if not files:
        raise SystemExit(f"Put PDFs in {source} first.")
    exe = find_tesseract(args.tesseract)
    rows, coverage, failures = [], [], []
    for path in files:
        name = path.relative_to(source).as_posix()
        with pymupdf.open(path) as doc:
            for i in selected_pages(len(doc), args.pages_per_pdf):
                page = doc[i]
                method = "native"
                try:
                    lines = native_lines(page)
                    # A scanner watermark or a sparse cover is not a useful text layer.
                    if args.force_ocr or sum(len(t.split()) for t, _ in lines) < 35:
                        method = "ocr"
                        lines = ocr_lines(page, exe, args.lang, args.dpi)
                    for n, (text, reason) in enumerate(lines, 1):
                        rows.append(dict(document=name, page=i+1, line=n, text=text,
                                         label="", reason=reason))
                    coverage.append(dict(document=name, page=i+1, method=method, lines=len(lines)))
                    if not lines:
                        failures.append(dict(document=name, page=i+1, error="No text detected"))
                    print(f"{name} | page {i+1}/{len(doc)} | {method} | {len(lines)} lines", flush=True)
                except Exception as e:
                    failures.append(dict(document=name, page=i+1, error=str(e)))
                    print(f"FAILED {name} page {i+1}: {e}", flush=True)
    AUDIT.mkdir(parents=True, exist_ok=True)
    with CSV.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    (AUDIT / "coverage.json").write_text(json.dumps({"pdfs": len(files), "pages": coverage, "failures": failures, "lines": len(rows)}, indent=2), encoding="utf-8")
    print(f"PDFs: {len(files)} | pages read: {len(coverage)} | lines: {len(rows)} | failures: {len(failures)}")
    print(f"Review: {CSV}")
    print("Labels are intentionally empty; manually review before scoring.")
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
