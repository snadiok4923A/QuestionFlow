"""Local OCR engine with preprocessing and fallbacks.

Design goals:
- keep every page that has ink; never silently drop a page
- parse Tesseract TSV by levels, so no TSV text reaches the output
- repair reading order for two-column pages
- deskew photos of scanned pages before OCR
- keep word confidence and flag low-confidence lines for manual review

Uses pymupdf for rendering, Pillow/numpy for image work and the local
Tesseract binary for OCR. No network access.
"""
from __future__ import annotations

import csv
import io
import os
import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pymupdf
from PIL import Image, ImageFilter, ImageOps
from scipy.ndimage import gaussian_filter


# ---------------------------------------------------------------- tesseract

def find_tesseract(explicit: str | None = None) -> str:
    candidates = [explicit, shutil.which("tesseract")]
    for env in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
        base = os.environ.get(env)
        if base:
            candidates.append(str(Path(base) / "Tesseract-OCR" / "tesseract.exe"))
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return str(candidate)
    raise SystemExit(
        "Tesseract not found. Install UB-Mannheim Tesseract-OCR, or pass --tesseract PATH."
    )


@dataclass
class Word:
    text: str
    conf: float
    x0: float
    y0: float
    x1: float
    y1: float
    block: int
    par: int
    line: int


@dataclass
class Line:
    text: str
    conf: float
    bbox: tuple[float, float, float, float]
    page_width: float
    page_height: float

    @property
    def x0(self) -> float:
        return self.bbox[0]

    def fractions(self) -> tuple[float, float, float, float]:
        width = self.page_width or 1.0
        height = self.page_height or 1.0
        x0, y0, x1, y1 = self.bbox
        return (
            round(x0 / width, 4),
            round(y0 / height, 4),
            round(x1 / width, 4),
            round(y1 / height, 4),
        )


@dataclass
class PageResult:
    lines: list[Line] = field(default_factory=list)
    method: str = "native"
    mean_conf: float = 0.0
    warnings: list[str] = field(default_factory=list)
    dropped_words: int = 0
    angle: float = 0.0
    ink_ratio: float = 0.0


# ------------------------------------------------------------------ imaging

def render_gray(page: pymupdf.Page, dpi: int) -> np.ndarray:
    pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY, alpha=False)
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width).copy()


def _otsu(gray: np.ndarray) -> int:
    hist = np.bincount(gray.ravel(), minlength=256).astype(np.float64)
    total = gray.size
    sum_all = np.dot(np.arange(256), hist)
    weight_bg = np.cumsum(hist)
    sum_bg = np.cumsum(hist * np.arange(256))
    weight_fg = total - weight_bg
    valid = (weight_bg > 0) & (weight_fg > 0)
    if not valid.any():
        return 128
    mean_bg = np.divide(sum_bg, weight_bg, out=np.zeros_like(sum_bg), where=weight_bg > 0)
    mean_fg = np.divide(
        sum_all - sum_bg, weight_fg, out=np.zeros_like(sum_bg), where=weight_fg > 0
    )
    between = weight_bg * weight_fg * (mean_bg - mean_fg) ** 2
    between[~valid] = 0
    return int(np.argmax(between))


def flat_field(gray: np.ndarray) -> np.ndarray:
    """Even out shadows and page curvature before thresholding.

    A large blur estimates the paper brightness. Dividing by it keeps the ink
    dark and the paper light, even under a phone-photo hotspot.
    """
    blur = gaussian_filter(gray.astype(np.float32), sigma=max(12, min(gray.shape) // 30))
    flat = gray.astype(np.float32) / (blur + 8.0) * 190.0
    return np.clip(flat, 0, 255).astype(np.uint8)


def crop_ink(gray: np.ndarray) -> tuple[np.ndarray, int, int]:
    """Crop to the inked area. Removes scanner frames, hands and blank margins."""
    cutoff = _otsu(gray)
    ink = gray < max(90, min(200, cutoff))
    if ink.mean() < 0.0005:
        return gray, 0, 0
    rows = ink.mean(axis=1) > max(0.002, ink.mean() * 0.05)
    cols = ink.mean(axis=0) > max(0.002, ink.mean() * 0.05)
    if rows.sum() < 20 or cols.sum() < 20:
        return gray, 0, 0
    top = int(np.argmax(rows))
    bottom = int(len(rows) - np.argmax(rows[::-1]))
    left = int(np.argmax(cols))
    right = int(len(cols) - np.argmax(cols[::-1]))
    pad = max(6, int(min(gray.shape) * 0.004))
    top, left = max(0, top - pad), max(0, left - pad)
    bottom = min(gray.shape[0], bottom + pad)
    right = min(gray.shape[1], right + pad)
    if (bottom - top) < gray.shape[0] * 0.2 or (right - left) < gray.shape[1] * 0.2:
        return gray, 0, 0
    return gray[top:bottom, left:right], left, top


def _ink_profile_variance(gray: np.ndarray, angle: float, cutoff: int) -> float:
    image = Image.fromarray(gray)
    rotated = image.rotate(angle, resample=Image.Resampling.BILINEAR, expand=True, fillcolor=255)
    ink = (np.asarray(rotated) < cutoff).astype(np.float32)
    if ink.sum() < 100:
        return 0.0
    return float(np.var(ink.sum(axis=1)))


def estimate_skew(gray: np.ndarray, max_angle: float = 10.0) -> float:
    """Text skew from the horizontal projection of the central text block."""
    height, width = gray.shape
    # Two-page photos: the outer strip is a second page, not text to align to.
    central = gray[int(height * 0.05): int(height * 0.95), int(width * 0.15): int(width * 0.75)]
    if central.size < 10_000:
        central = gray
    cutoff = _otsu(central)
    scale = max(1, int(np.sqrt(central.size / 400_000)))
    small = central[::scale, ::scale]
    coarse = max(np.arange(-max_angle, max_angle + 0.01, 2.0), key=lambda a: _ink_profile_variance(small, a, cutoff))
    fine = max(
        np.arange(coarse - 2, coarse + 2.01, 0.5),
        key=lambda a: _ink_profile_variance(small, a, cutoff),
    )
    return round(float(fine), 1)


def preprocess(
    gray: np.ndarray, dpi: int, deskew: bool = True, binarize: bool = False
) -> tuple[Image.Image, float, list[str]]:
    """Return an OCR-ready image, the applied skew angle and notes."""
    warnings: list[str] = []
    if gray.size == 0:
        return Image.new("L", (1, 1), 255), 0.0, ["empty render"]
    if float(gray.mean()) < 100:
        gray = 255 - gray
        warnings.append("inverted colours")
    flat = flat_field(gray)
    flat, _, _ = crop_ink(flat)
    angle = 0.0
    if deskew:
        angle = estimate_skew(flat)
        if abs(angle) >= 0.5:
            flat = np.asarray(
                Image.fromarray(flat).rotate(
                    angle, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=255
                )
            )
            warnings.append(f"deskew {angle:+.1f} deg")
    image = Image.fromarray(flat)
    # Tesseract wants roughly 30 px tall lowercase letters.
    target_width = 1700
    if image.width < target_width:
        scale = min(2.5, target_width / max(1, image.width))
        image = image.resize(
            (int(image.width * scale), int(image.height * scale)), Image.Resampling.LANCZOS
        )
    image = image.filter(ImageFilter.MedianFilter(3))
    image = image.filter(ImageFilter.UnsharpMask(radius=2, percent=130, threshold=3))
    if binarize:
        cutoff = _otsu(np.asarray(image))
        image = image.point(lambda p: 255 if p > cutoff else 0)
    return image, angle, warnings


# ---------------------------------------------------------------------- OCR

def run_tesseract(
    image: Image.Image, exe: str, lang: str, psm: int, dpi: int
) -> list[Word]:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    command = [
        exe,
        "stdin",
        "stdout",
        "--oem",
        "1",
        "--dpi",
        str(dpi),
        "-l",
        lang,
        "--psm",
        str(psm),
        "-c",
        "preserve_interword_spaces=1",
        "tsv",
    ]
    proc = subprocess.run(
        command, input=buffer.getvalue(), capture_output=True, timeout=300
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.decode("utf-8", "replace").strip()[:300])
    return parse_tsv(proc.stdout.decode("utf-8", "replace"))


def parse_tsv(payload: str) -> list[Word]:
    """Read only level-5 word rows; TSV fields never become page text."""
    words: list[Word] = []
    for row in csv.DictReader(io.StringIO(payload), delimiter="\t"):
        if len(row) < 12:
            continue
        try:
            level = int(row.get("level") or 0)
            conf = float(row.get("conf") or -1)
        except ValueError:
            continue
        text = (row.get("text") or "").strip()
        if level != 5 or not text or conf < 0:
            continue
        words.append(
            Word(
                text=text,
                conf=conf,
                x0=float(row["left"]),
                y0=float(row["top"]),
                x1=float(row["left"]) + float(row["width"]),
                y1=float(row["top"]) + float(row["height"]),
                block=int(row["block_num"]),
                par=int(row["par_num"]),
                line=int(row["line_num"]),
            )
        )
    return words


def group_lines(words: list[Word], page_width: float, page_height: float) -> list[Line]:
    if not words:
        return []
    groups: dict[tuple[int, int, int], list[Word]] = {}
    for word in words:
        groups.setdefault((word.block, word.par, word.line), []).append(word)
    raw: list[Line] = []
    for items in groups.values():
        items.sort(key=lambda w: w.x0)
        text = " ".join(w.text for w in items).strip()
        if not text:
            continue
        raw.append(
            Line(
                text=text,
                conf=float(np.mean([w.conf for w in items])),
                bbox=(
                    min(w.x0 for w in items),
                    min(w.y0 for w in items),
                    max(w.x1 for w in items),
                    max(w.y1 for w in items),
                ),
                page_width=page_width,
                page_height=page_height,
            )
        )
    if not raw:
        return []
    return order_columns(raw)


def order_columns(lines: list[Line]) -> list[Line]:
    """Order a two-column page left column first, then right column."""
    width = lines[0].page_width or max(line.bbox[2] for line in lines)
    left = [line for line in lines if line.bbox[2] <= width * 0.52]
    right = [line for line in lines if line.bbox[0] >= width * 0.48]
    spanning = [line for line in lines if line not in left and line not in right]
    words_left = sum(len(line.text.split()) for line in left)
    words_right = sum(len(line.text.split()) for line in right)
    total_words = sum(len(line.text.split()) for line in lines) or 1
    two_columns = (
        len(left) >= 3
        and len(right) >= 3
        and words_left > total_words * 0.2
        and words_right > total_words * 0.2
    )
    by_position = lambda line: (round(line.bbox[1] / 4), line.bbox[0])
    if not two_columns:
        return sorted(lines, key=by_position)
    top = min(line.bbox[1] for line in lines)
    bottom = max(line.bbox[3] for line in lines)
    header = [line for line in spanning if line.bbox[1] < top + (bottom - top) * 0.12]
    footer = [line for line in spanning if line.bbox[1] > top + (bottom - top) * 0.90]
    ordered = (
        sorted(header, key=by_position)
        + sorted(left, key=by_position)
        + sorted(right, key=by_position)
        + sorted(footer, key=by_position)
    )
    seen: set[int] = set()
    unique: list[Line] = []
    for line in ordered:
        if id(line) not in seen:
            seen.add(id(line))
            unique.append(line)
    return unique


def filter_noise(words: list[Word]) -> tuple[list[Word], int]:
    """Drop watermark-like and punctuation-only words, and count them."""
    if not words:
        return [], 0
    heights = np.array([w.y1 - w.y0 for w in words])
    median_height = float(np.median(heights)) or 1.0
    kept, dropped = [], 0
    for word in words:
        height = word.y1 - word.y0
        if height > median_height * 2.6 and word.conf < 70:
            dropped += 1
            continue
        if len(word.text) == 1 and not word.text.isalnum():
            dropped += 1
            continue
        kept.append(word)
    return kept, dropped


def score_result(lines: list[Line]) -> float:
    if not lines:
        return 0.0
    words = sum(len(line.text.split()) for line in lines)
    if words == 0:
        return 0.0
    conf = float(np.mean([line.conf for line in lines]))
    alnum = sum(ch.isalnum() for line in lines for ch in line.text)
    letters = sum(len(line.text) for line in lines) or 1
    clean = alnum / letters
    # Garbage often looks confident but has many one-character tokens.
    short = sum(1 for line in lines for word in line.text.split() if len(word) == 1)
    short_ratio = short / max(1, words)
    return conf * clean * min(1.0, words / 40.0) * max(0.2, 1.0 - short_ratio)


def ocr_page(
    page: pymupdf.Page,
    exe: str,
    lang: str = "eng",
    dpi: int = 300,
    deskew: bool = True,
) -> PageResult:
    gray = render_gray(page, dpi)
    result = PageResult()
    if gray.size == 0 or float(gray.std()) < 2:
        result.warnings.append("page render is blank")
        return result
    cutoff = _otsu(gray)
    result.ink_ratio = float((gray < cutoff).mean())

    best: PageResult | None = None
    attempts: list[tuple[bool, int]] = [(False, 3), (False, 6), (True, 3)]
    if result.ink_ratio > 0.12:
        attempts.append((True, 1))
    for binarize, psm in attempts:
        image, angle, warnings = preprocess(gray, dpi, deskew=deskew, binarize=binarize)
        try:
            words = run_tesseract(image, exe, lang, psm, max(dpi, 260))
        except Exception as error:
            result.warnings.append(f"psm {psm} failed: {error}")
            continue
        words, dropped = filter_noise(words)
        lines = group_lines(words, float(image.width), float(image.height))
        candidate = PageResult(
            lines=lines,
            method=f"ocr:psm{psm}" + ("+bin" if binarize else ""),
            mean_conf=float(np.mean([line.conf for line in lines])) if lines else 0.0,
            warnings=warnings,
            dropped_words=dropped,
            angle=angle,
            ink_ratio=result.ink_ratio,
        )
        if best is None or score_result(candidate.lines) > score_result(best.lines):
            best = candidate
        if score_result(candidate.lines) >= 72 and len(candidate.lines) >= 4:
            break
    return best or result


# ------------------------------------------------------------- native text

def native_lines(page: pymupdf.Page) -> PageResult:
    """Extract the PDF text layer with position metadata."""
    flags = pymupdf.TEXTFLAGS_DICT & ~pymupdf.TEXT_PRESERVE_IMAGES
    lines: list[Line] = []
    for block in page.get_text("dict", flags=flags, sort=True)["blocks"]:
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            text = "".join(span["text"] for span in line["spans"] if span.get("text")).strip()
            if not text:
                continue
            lines.append(
                Line(
                    text=text,
                    conf=99.0,
                    bbox=tuple(line["bbox"]),
                    page_width=page.rect.width,
                    page_height=page.rect.height,
                )
            )
    return PageResult(lines=lines, method="native", mean_conf=99.0)


def native_is_usable(result: PageResult) -> bool:
    if len(result.lines) < 3:
        return False
    text = " ".join(line.text for line in result.lines)
    alnum = sum(ch.isalnum() for ch in text)
    if alnum < 120:
        return False
    if "(cid:" in text or "\ufffd" in text:
        return False
    return True
