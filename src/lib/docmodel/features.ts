/**
 * Document-aware line features.
 *
 * This is a direct port of ml/doc_features.py. The order of the returned
 * numbers must match FEATURE_NAMES there, because the weights file is indexed
 * by position. Change both files together and rerun the parity test.
 */

export const FEATURE_NAMES = [
  'len_words', 'len_chars', 'marker_number', 'marker_value', 'marker_q',
  'marker_letter', 'marker_roman', 'marker_bullet', 'no_marker',
  'option_letter_a', 'option_letter_other', 'is_mcq_option',
  'ends_qmark', 'has_qmark', 'starts_interrogative', 'starts_imperative',
  'has_interrogative', 'ends_period', 'ends_colon', 'ends_dangling',
  'starts_lowercase', 'starts_relative', 'starts_conjunction',
  'upper_ratio', 'digit_ratio', 'has_blank', 'has_marks', 'marks_value',
  'answer_cue', 'answer_inline', 'instruction_cue', 'header_cue',
  'footer_cue', 'index_cue', 'is_all_caps', 'is_short',
  'prev_ends_qmark', 'prev_ends_period', 'prev_ends_colon', 'prev_has_marker',
  'prev_is_option', 'prev_ends_dangling', 'next_starts_lower',
  'next_starts_marker', 'next_has_qmark', 'next_starts_option',
  'gap_before', 'gap_after', 'page_y', 'indent_frac', 'indent_delta',
  'doc_pos', 'first_in_page', 'last_in_page', 'low_conf',
  'repeat_count', 'prev_number_adjacent', 'next_number_adjacent', 'has_layout',
] as const

export const INTERROGATIVES = 'what which who whom whose why when where how whether whichever whatever'.split(' ')
export const IMPERATIVES =
  'explain define describe discuss compare contrast differentiate distinguish illustrate calculate compute demonstrate derive prove state list enumerate mention write name give show evaluate analyse analyze justify comment elaborate outline summarize summarise identify classify draw label solve find determine express convert rewrite trace examine interpret criticise criticize propose design implement suggest estimate verify simplify expand factorize integrate sketch tabulate match fill choose select arrange prepare develop construct assess'.split(
    ' ',
  )
export const QUESTION_PHRASES = [
  'write a short note', 'write short notes', 'write a note', 'write down',
  'short note on', 'give an account', 'give reason', 'give reasons',
  'give example', 'give examples', 'state whether', 'in what way',
  'to what extent', 'comment on', 'bring out', 'elaborate on',
  'account for', 'with the help of', 'on the basis of',
]
const RELATIVE_STARTS = ['which', 'that', 'who', 'whom', 'whose', 'where', 'when']
export const CONJUNCTION_STARTS = [
  'and', 'or', 'but', 'also', 'additionally', 'moreover', 'furthermore',
  'besides', 'in addition', 'further',
]
const DANGLING_ENDS = new Set(
  'of to for with in on and or the a an is are was were by from that which who when where how why as at into about'.split(
    ' ',
  ),
)

export const NUMBER_MARKER =
  /^\s*(?:q(?:uestion)?\s*(?:no\.?|number|নং)?\s*[:.\-]?\s*)?(\d{1,3})\s*[.)\]:]\s+/i
export const ROMAN_MARKER = /^\s*\(?(i{1,3}|iv|v|vi{1,3}|ix|x)\)?\s*[.)]\s+/i
export const OPTION_MARKER = /^\s*\(?([a-hA-H])\)?\s*[.)]\s+/
export const BULLET = /^\s*[-\u2013\u2014\u2022\u25aa\u25cf\u25e6*\u00b7]\s+/

const BLANK_RE = /_{3,}|\.{4,}|\bblank\b/i
const MARKS_RE = /(?:[\[(]\s*(\d{1,3})\s*(?:marks?|mks?|mrks?)\s*[\])])|(?:[-\u2013\u2014]\s*(\d{1,3}))\s*$/i
export const ANSWER_CUE = /^(?:ans(?:wer)?s?|solutions?|explanation|marking scheme|model answer)\b\s*[:.\-]?/i
const ANSWER_INLINE = /\b(?:answer|ans)\s*[:.\-]\s*\S/i
export const INSTRUCTION_CUE =
  /^(?:answer|attempt)\s+(?:any|all|each|every|the following)\b|^(?:time|date|duration)\s*(?:allowed)?\s*[:：]|^(?:full|total|maximum|max|pass|minimum)\s*marks?\s*[:：]|^(?:instructions?|general instructions?|note|n\.?b\.?)\s*[:：.)-]|^(?:subject|course|class|semester|programme|program|stream|paper|set|exam(?:ination)?|question paper|model question)\s*[:：]|^marks?\s+distribution\b/i
export const HEADER_CUE =
  /\b(?:module|unit|chapter|semester|subject|question paper|model question|section|part|group|paper)\b/i
export const FOOTER_CUE =
  /^(?:page\s*[-:]?\s*\d+|\d{1,3}\s*(?:of|\/)\s*\d{1,3}|[-\u2013\u2014\s]*\d{1,4}[-\u2013\u2014\s]*)$|\b(?:printed at|www\.|https?:\/\/|isbn|©|copyright)\b/i
export const INDEX_CUE = /\b(?:index|table of contents|contents|syllabus|bibliography|references)\b/i

export interface DocLine {
  text: string
  page: number
  line: number
  bbox?: { x0: number; y0: number; x1: number; y1: number }
  confidence?: number
  /** Filled by prepareDocument. */
  gapBefore?: boolean
  gapAfter?: boolean
  pageY?: number
  indentFrac?: number
  repeatCount?: number
  index?: number
  total?: number
  firstInPage?: boolean
  lastInPage?: boolean
}

export function markerOf(text: string): { kind: string | null; value: number; hasQ: boolean } {
  const number = text.match(NUMBER_MARKER)
  if (number) {
    const offset = (number.index ?? 0) + number[0].indexOf(number[1])
    const prefix = text.slice(0, offset).trim().toLowerCase()
    return { kind: 'number', value: Number(number[1]), hasQ: prefix.startsWith('q') }
  }
  if (ROMAN_MARKER.test(text)) return { kind: 'roman', value: 0, hasQ: false }
  if (OPTION_MARKER.test(text)) return { kind: 'letter', value: 0, hasQ: false }
  if (BULLET.test(text)) return { kind: 'bullet', value: 0, hasQ: false }
  return { kind: null, value: 0, hasQ: false }
}

/** Fill geometry, gap and repetition fields for one document in order. */
export function prepareDocument(lines: DocLine[]): DocLine[] {
  lines.sort((a, b) => a.page - b.page || a.line - b.line)
  const counts = new Map<string, number>()
  for (const line of lines) {
    const key = line.text.trim().toLowerCase().replace(/\s+/g, ' ')
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  lines.forEach((line, index) => {
    line.index = index
    line.total = lines.length
    line.repeatCount = counts.get(line.text.trim().toLowerCase().replace(/\s+/g, ' ')) ?? 1
    line.firstInPage = index === 0 || lines[index - 1].page !== line.page
    line.lastInPage = index === lines.length - 1 || lines[index + 1].page !== line.page
    if (line.bbox) {
      line.pageY = Math.max(0, Math.min(1, (line.bbox.y0 + line.bbox.y1) / 2))
      line.indentFrac = Math.max(0, Math.min(1, line.bbox.x0))
      if (!line.firstInPage) {
        const previous = lines[index - 1]
        line.gapBefore = Boolean(previous.bbox && line.bbox.y0 - previous.bbox.y1 > 0.012)
      }
    }
  })
  lines.forEach((line, index) => {
    if (index + 1 < lines.length) line.gapAfter = lines[index + 1].gapBefore
  })
  return lines
}

function isLowerStart(text: string): boolean {
  const first = text.replace(/^[^A-Za-z0-9]+/, '').charAt(0)
  return Boolean(first) && first === first.toLowerCase() && /[a-z]/.test(first)
}

function lastWord(text: string): string {
  const parts = text.toLowerCase().replace(/[ .:;,]+$/, '').split(' ')
  return parts[parts.length - 1] ?? ''
}

function alphaStats(text: string): { letters: number; upper: number } {
  let letters = 0
  let upper = 0
  for (const char of text) {
    if (/\p{L}/u.test(char)) {
      letters += 1
      if (char === char.toUpperCase() && char !== char.toLowerCase()) upper += 1
    }
  }
  return { letters, upper }
}

export function lineFeatures(lines: DocLine[], index: number): number[] {
  const line = lines[index]
  const text = line.text.trim()
  const low = text.toLowerCase()
  const words = text.split(/\s+/).filter(Boolean)
  const wordCount = words.length
  const firstWord = low.replace(/^[^A-Za-z0-9]+/, '').split(' ')[0] ?? ''
  const startsWithPhrase = QUESTION_PHRASES.some((phrase) => low.startsWith(phrase))

  const marker = markerOf(text)
  const option = text.match(OPTION_MARKER)
  const optionLetter = option ? option[1].toLowerCase() : ''
  const marks = text.match(MARKS_RE)
  const marksValue = marks ? Number(marks[1] ?? marks[2] ?? 0) : 0

  const { letters, upper } = alphaStats(text)
  const upperRatio = letters ? upper / letters : 0
  const digits = (text.match(/\d/g) ?? []).length

  const previous = index > 0 ? lines[index - 1] : undefined
  const following = index + 1 < lines.length ? lines[index + 1] : undefined
  const prevText = previous?.text.trim() ?? ''
  const nextText = following?.text.trim() ?? ''
  const prevMarker = previous ? markerOf(prevText) : { kind: null, value: 0, hasQ: false }
  const nextMarker = following ? markerOf(nextText) : { kind: null, value: 0, hasQ: false }

  const endsQ = text.endsWith('?') || text.endsWith('？')
  const endsPeriod = /[.?!\u0964]\s*['")\]]?$/.test(text)
  const endsDangling = words.length > 0 && DANGLING_ENDS.has(lastWord(text))
  let indentDelta = 0
  if (previous?.bbox && line.bbox) {
    indentDelta = Math.max(-1, Math.min(1, (line.bbox.x0 - previous.bbox.x0) * 5))
  }

  return [
    Math.min(wordCount, 40) / 40,
    Math.min(text.length, 300) / 300,
    marker.kind === 'number' ? 1 : 0,
    Math.min(marker.value, 60) / 60,
    marker.hasQ ? 1 : 0,
    marker.kind === 'letter' ? 1 : 0,
    marker.kind === 'roman' ? 1 : 0,
    marker.kind === 'bullet' ? 1 : 0,
    marker.kind === null ? 1 : 0,
    optionLetter === 'a' ? 1 : 0,
    optionLetter && optionLetter !== 'a' ? 1 : 0,
    option && text.length < 120 ? 1 : 0,
    endsQ ? 1 : 0,
    text.includes('?') || text.includes('？') ? 1 : 0,
    INTERROGATIVES.includes(firstWord) || startsWithPhrase ? 1 : 0,
    IMPERATIVES.includes(firstWord) ? 1 : 0,
    INTERROGATIVES.some((word) => new RegExp(`\\b${word}\\b`).test(low)) ? 1 : 0,
    endsPeriod ? 1 : 0,
    text.endsWith(':') ? 1 : 0,
    endsDangling ? 1 : 0,
    isLowerStart(text) ? 1 : 0,
    RELATIVE_STARTS.includes(firstWord) ? 1 : 0,
    CONJUNCTION_STARTS.some((word) => low.startsWith(`${word} `)) ? 1 : 0,
    upperRatio,
    Math.min(digits, 20) / 20,
    BLANK_RE.test(text) ? 1 : 0,
    marks ? 1 : 0,
    Math.min(marksValue, 20) / 20,
    ANSWER_CUE.test(text) ? 1 : 0,
    ANSWER_INLINE.test(text) ? 1 : 0,
    INSTRUCTION_CUE.test(text) ? 1 : 0,
    HEADER_CUE.test(text) ? 1 : 0,
    FOOTER_CUE.test(text) ? 1 : 0,
    INDEX_CUE.test(text) ? 1 : 0,
    letters > 0 && upperRatio > 0.8 && wordCount >= 2 ? 1 : 0,
    text.length < 25 ? 1 : 0,
    prevText.endsWith('?') ? 1 : 0,
    /[.!]\s*['")\]]?$/.test(prevText) ? 1 : 0,
    prevText.endsWith(':') ? 1 : 0,
    previous && prevMarker.kind !== null ? 1 : 0,
    previous && OPTION_MARKER.test(prevText) ? 1 : 0,
    previous && DANGLING_ENDS.has(lastWord(prevText)) ? 1 : 0,
    following && isLowerStart(nextText) ? 1 : 0,
    following && nextMarker.kind !== null ? 1 : 0,
    nextText.includes('?') ? 1 : 0,
    following && OPTION_MARKER.test(nextText) ? 1 : 0,
    line.gapBefore ? 1 : 0,
    line.gapAfter ? 1 : 0,
    line.pageY ?? 0,
    line.indentFrac ?? 0,
    indentDelta,
    (line.index ?? index) / Math.max(1, (line.total ?? lines.length) - 1),
    line.firstInPage ? 1 : 0,
    line.lastInPage ? 1 : 0,
    (line.confidence ?? 99) < 55 ? 1 : 0,
    Math.min(line.repeatCount ?? 1, 10) / 10,
    marker.kind === 'number' && prevMarker.kind === 'number' && Math.abs(marker.value - prevMarker.value - 1) < 0.01 ? 1 : 0,
    marker.kind === 'number' && nextMarker.kind === 'number' && Math.abs(nextMarker.value - marker.value - 1) < 0.01 ? 1 : 0,
    line.bbox ? 1 : 0,
  ]
}

export function featureMatrix(lines: DocLine[]): number[][] {
  return lines.map((_, index) => lineFeatures(lines, index))
}
