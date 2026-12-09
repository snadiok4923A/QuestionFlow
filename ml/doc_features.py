"""Document-aware line features for question recognition.

The same feature list is implemented in TypeScript (src/lib/docmodel/features.ts)
so the browser and this trainer must stay in sync. Change both together.

Features use only line text, neighbouring lines and line geometry. They never
look at the label, so they are safe for leave-one-document-out evaluation.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

INTERROGATIVES = (
    "what which who whom whose why when where how whether whichever whatever"
).split()

IMPERATIVES = (
    "explain define describe discuss compare contrast differentiate distinguish "
    "illustrate calculate compute demonstrate derive prove state list enumerate "
    "mention write name give show evaluate analyse analyze justify comment elaborate "
    "outline summarize summarise identify classify draw label solve find determine "
    "express convert rewrite trace examine interpret criticise criticize propose "
    "design implement suggest estimate verify simplify expand factorize integrate "
    "sketch tabulate match fill choose select arrange prepare develop construct assess"
).split()

QUESTION_PHRASES = (
    "write a short note", "write short notes", "write a note", "write down",
    "short note on", "give an account", "give reason", "give reasons",
    "give example", "give examples", "state whether", "in what way",
    "to what extent", "comment on", "bring out", "elaborate on",
    "account for", "with the help of", "on the basis of",
)

RELATIVE_STARTS = ("which", "that", "who", "whom", "whose", "where", "when")
CONJUNCTION_STARTS = (
    "and", "or", "but", "also", "additionally", "moreover", "furthermore",
    "besides", "in addition", "further",
)
DANGLING_ENDS = (
    "of", "to", "for", "with", "in", "on", "and", "or", "the", "a", "an",
    "is", "are", "was", "were", "by", "from", "that", "which", "who", "when",
    "where", "how", "why", "as", "at", "into", "about",
)

NUMBER_MARKER = re.compile(
    r"^\s*(?:q(?:uestion)?\s*(?:no\.?|number|নং)?\s*[:.\-]?\s*)?(\d{1,3})\s*[.)\]:]\s+",
    re.I,
)
ROMAN_MARKER = re.compile(
    r"^\s*\(?(i{1,3}|iv|v|vi{1,3}|ix|x)\)?\s*[.)]\s+", re.I
)
OPTION_MARKER = re.compile(r"^\s*\(?([a-hA-H])\)?\s*[.)]\s+")
BULLET = re.compile(r"^\s*[-\u2013\u2014\u2022\u25aa\u25cf\u25e6*\u00b7]\s+")

BLANK_RE = re.compile(r"_{3,}|\.{4,}|\bblank\b", re.I)
MARKS_RE = re.compile(
    r"(?:[\[(]\s*(\d{1,3})\s*(?:marks?|mks?|mrks?)\s*[\])])|(?:[-–—]\s*(\d{1,3}))\s*$",
    re.I,
)
ANSWER_CUE = re.compile(
    r"^(?:ans(?:wer)?s?|solutions?|explanation|marking scheme|model answer)\b\s*[:.\-]?",
    re.I,
)
ANSWER_INLINE = re.compile(r"\b(?:answer|ans)\s*[:.\-]\s*\S", re.I)
INSTRUCTION_CUE = re.compile(
    r"^(?:answer|attempt)\s+(?:any|all|each|every|the following)\b|"
    r"^(?:time|date|duration)\s*(?:allowed)?\s*[:：]|"
    r"^(?:full|total|maximum|max|pass|minimum)\s*marks?\s*[:：]|"
    r"^(?:instructions?|general instructions?|note|n\.?b\.?)\s*[:：.)-]|"
    r"^(?:subject|course|class|semester|programme|program|stream|paper|set|"
    r"exam(?:ination)?|question paper|model question)\s*[:：]|"
    r"^marks?\s+distribution\b",
    re.I,
)
HEADER_CUE = re.compile(
    r"\b(?:module|unit|chapter|semester|subject|question paper|model question|"
    r"section|part|group|paper)\b",
    re.I,
)
FOOTER_CUE = re.compile(
    r"^(?:page\s*[-:]?\s*\d+|\d{1,3}\s*(?:of|/)\s*\d{1,3}|[-–—\s]*\d{1,4}[-–—\s]*)$|"
    r"\b(?:printed at|www\.|https?://|isbn|©|copyright)\b",
    re.I,
)
INDEX_CUE = re.compile(
    r"\b(?:index|table of contents|contents|syllabus|bibliography|references)\b",
    re.I,
)

FEATURE_NAMES = [
    "len_words", "len_chars", "marker_number", "marker_value", "marker_q",
    "marker_letter", "marker_roman", "marker_bullet", "no_marker",
    "option_letter_a", "option_letter_other", "is_mcq_option",
    "ends_qmark", "has_qmark", "starts_interrogative", "starts_imperative",
    "has_interrogative", "ends_period", "ends_colon", "ends_dangling",
    "starts_lowercase", "starts_relative", "starts_conjunction",
    "upper_ratio", "digit_ratio", "has_blank", "has_marks", "marks_value",
    "answer_cue", "answer_inline", "instruction_cue", "header_cue",
    "footer_cue", "index_cue", "is_all_caps", "is_short",
    "prev_ends_qmark", "prev_ends_period", "prev_ends_colon", "prev_has_marker",
    "prev_is_option", "prev_ends_dangling", "next_starts_lower",
    "next_starts_marker", "next_has_qmark", "next_starts_option",
    "gap_before", "gap_after", "page_y", "indent_frac", "indent_delta",
    "doc_pos", "first_in_page", "last_in_page", "low_conf",
    "repeat_count", "prev_number_adjacent", "next_number_adjacent", "has_layout",
]


@dataclass
class DocLine:
    text: str
    page: int
    line: int
    document: str
    label: str = ""
    bbox: tuple[float, float, float, float] | None = None
    confidence: float = 99.0
    gap_before: bool = False
    gap_after: bool = False
    page_y: float = 0.0
    indent_frac: float = 0.0
    repeat_count: int = 0
    index: int = 0
    total: int = 1
    first_in_page: bool = False
    last_in_page: bool = False
    extra: dict = field(default_factory=dict)

    @property
    def words(self) -> list[str]:
        return self.text.split()


def parse_bbox(value: str | None) -> tuple[float, float, float, float] | None:
    if not value:
        return None
    parts = str(value).replace(" ", "").split(",")
    if len(parts) != 4:
        return None
    try:
        x0, y0, x1, y1 = (float(p) for p in parts)
    except ValueError:
        return None
    if max(x0, y0, x1, y1) <= 1.5:
        return (x0, y0, x1, y1)
    return None


def marker_of(text: str) -> tuple[str | None, float, bool]:
    """Return (kind, numeric value or 0, has_q_prefix)."""
    match = NUMBER_MARKER.match(text)
    if match:
        prefix = text[: match.start(1)].strip().lower()
        return "number", float(match.group(1)), prefix.startswith("q")
    match = ROMAN_MARKER.match(text)
    if match:
        return "roman", 0.0, False
    match = OPTION_MARKER.match(text)
    if match:
        return "letter", 0.0, False
    if BULLET.match(text):
        return "bullet", 0.0, False
    return None, 0.0, False


def prepare_document(lines: list[DocLine]) -> list[DocLine]:
    """Fill geometry, gap and repetition fields for one document in order."""
    lines.sort(key=lambda item: (item.page, item.line))
    total = len(lines)
    counts = Counter(re.sub(r"\s+", " ", item.text.strip().lower()) for item in lines)
    for index, item in enumerate(lines):
        item.index = index
        item.total = total
        item.repeat_count = counts[re.sub(r"\s+", " ", item.text.strip().lower())]
        item.first_in_page = index == 0 or lines[index - 1].page != item.page
        item.last_in_page = index == total - 1 or lines[index + 1].page != item.page
        if item.bbox:
            x0, y0, x1, y1 = item.bbox
            item.page_y = max(0.0, min(1.0, (y0 + y1) / 2))
            item.indent_frac = max(0.0, min(1.0, x0))
            if not item.first_in_page:
                previous = lines[index - 1]
                item.gap_before = bool(
                    previous.bbox and (y0 - previous.bbox[3]) > 0.012
                )
    for index, item in enumerate(lines[:-1]):
        item.gap_after = lines[index + 1].gap_before
    return lines


def _ratio(value: int, total: int) -> float:
    return value / total if total else 0.0


def starts_lowercase(text: str) -> bool:
    first = re.sub(r"^[^A-Za-z0-9]+", "", text).strip()[:1]
    return bool(first) and first.islower() and first.isalpha()


def line_features(lines: list[DocLine], index: int) -> list[float]:
    line = lines[index]
    text = line.text.strip()
    low = text.lower()
    words = text.split()
    word_count = len(words)
    first_word = re.sub(r"^[^A-Za-z0-9]+", "", low).split(" ")[0] if low else ""
    starts_with_phrase = any(low.startswith(phrase) for phrase in QUESTION_PHRASES)

    kind, number, has_q = marker_of(text)
    option = OPTION_MARKER.match(text)
    option_letter = option.group(1).lower() if option else ""
    marks = MARKS_RE.search(text)
    marks_value = next((float(g) for g in (marks.groups() if marks else []) if g), 0.0)

    letters = [ch for ch in text if ch.isalpha()]
    upper_ratio = _ratio(sum(ch.isupper() for ch in letters), len(letters))
    digits = sum(ch.isdigit() for ch in text)

    previous = lines[index - 1] if index > 0 else None
    following = lines[index + 1] if index + 1 < len(lines) else None

    def prev_flag(predicate) -> float:
        return 1.0 if previous is not None and predicate(previous.text.strip()) else 0.0

    def next_flag(predicate) -> float:
        return 1.0 if following is not None and predicate(following.text.strip()) else 0.0

    prev_kind, prev_number, _ = marker_of(previous.text) if previous else (None, 0.0, False)
    next_kind, next_number, _ = marker_of(following.text) if following else (None, 0.0, False)

    ends_q = text.endswith("?") or text.endswith("？")
    ends_period = bool(re.search(r"[.?!\u0964]\s*['\")\]]?$", text))
    ends_dangling = low.rstrip(" .:;,").split(" ")[-1] in DANGLING_ENDS if words else False
    indent_delta = 0.0
    if previous and line.bbox and previous.bbox:
        indent_delta = max(-1.0, min(1.0, (line.bbox[0] - previous.bbox[0]) * 5))

    return [
        min(word_count, 40) / 40.0,
        min(len(text), 300) / 300.0,
        1.0 if kind == "number" else 0.0,
        min(number, 60) / 60.0,
        1.0 if has_q else 0.0,
        1.0 if kind == "letter" else 0.0,
        1.0 if kind == "roman" else 0.0,
        1.0 if kind == "bullet" else 0.0,
        1.0 if kind is None else 0.0,
        1.0 if option_letter == "a" else 0.0,
        1.0 if option_letter and option_letter != "a" else 0.0,
        1.0 if option and len(text) < 120 else 0.0,
        1.0 if ends_q else 0.0,
        1.0 if ("?" in text or "？" in text) else 0.0,
        1.0 if first_word in INTERROGATIVES or starts_with_phrase else 0.0,
        1.0 if first_word in IMPERATIVES else 0.0,
        1.0 if any(re.search(r"\b" + re.escape(w) + r"\b", low) for w in INTERROGATIVES) else 0.0,
        1.0 if ends_period else 0.0,
        1.0 if text.endswith(":") else 0.0,
        1.0 if ends_dangling else 0.0,
        1.0 if starts_lowercase(text) else 0.0,
        1.0 if first_word in RELATIVE_STARTS else 0.0,
        1.0 if any(low.startswith(c + " ") for c in CONJUNCTION_STARTS) else 0.0,
        upper_ratio,
        min(digits, 20) / 20.0,
        1.0 if BLANK_RE.search(text) else 0.0,
        1.0 if marks else 0.0,
        min(marks_value, 20) / 20.0,
        1.0 if ANSWER_CUE.match(text) else 0.0,
        1.0 if ANSWER_INLINE.search(text) else 0.0,
        1.0 if INSTRUCTION_CUE.match(text) else 0.0,
        1.0 if HEADER_CUE.search(text) else 0.0,
        1.0 if FOOTER_CUE.search(text) else 0.0,
        1.0 if INDEX_CUE.search(text) else 0.0,
        1.0 if letters and upper_ratio > 0.8 and word_count >= 2 else 0.0,
        1.0 if len(text) < 25 else 0.0,
        prev_flag(lambda t: t.endswith("?")),
        prev_flag(lambda t: bool(re.search(r"[.!]\s*['\")\]]?$", t))),
        prev_flag(lambda t: t.endswith(":")),
        1.0 if previous is not None and prev_kind is not None else 0.0,
        1.0 if previous is not None and OPTION_MARKER.match(previous.text) is not None else 0.0,
        prev_flag(lambda t: t.lower().rstrip(" .:;,").split(" ")[-1] in DANGLING_ENDS),
        next_flag(starts_lowercase),
        1.0 if following is not None and next_kind is not None else 0.0,
        next_flag(lambda t: "?" in t),
        1.0 if following is not None and OPTION_MARKER.match(following.text) is not None else 0.0,
        1.0 if line.gap_before else 0.0,
        1.0 if line.gap_after else 0.0,
        line.page_y,
        line.indent_frac,
        indent_delta,
        _ratio(index, max(1, line.total - 1)),
        1.0 if line.first_in_page else 0.0,
        1.0 if line.last_in_page else 0.0,
        1.0 if line.confidence < 55 else 0.0,
        min(line.repeat_count, 10) / 10.0,
        1.0 if (kind == "number" and prev_kind == "number" and abs(number - prev_number - 1) < 0.01) else 0.0,
        1.0 if (kind == "number" and next_kind == "number" and abs(next_number - number - 1) < 0.01) else 0.0,
        1.0 if line.bbox else 0.0,
    ]


def feature_matrix(lines: list[DocLine]) -> list[list[float]]:
    return [line_features(lines, i) for i in range(len(lines))]
