import type { ExtractedQuestion, PageText } from '../../types'
import {
  isAnswerHeader,
  isAnswerKeyRow,
  isInstructionLine,
  isPageNumberLine,
  isSectionHeading,
  parseMarker,
  startsWithQuestionWord,
  type Marker,
} from './patterns'
import { normalizeText, removeRepeatedMargins, splitInlineQuestions } from './normalize'

interface Line {
  text: string
  page: number
  gapBefore: boolean
}

interface Candidate {
  text: string
  page: number
  label?: string
  markerKind?: Marker['kind']
  answerRemoved?: boolean
}

const SUB_MARKER_RE = /(?:^|\s)\(?(?:[a-h]|[ivx]{1,4})\)\s+/gi

function buildLines(pages: PageText[]): Line[] {
  const rawPages = pages.map((p) => normalizeText(p.text).split('\n').map((line) => line.trim()))
  const cleaned = removeRepeatedMargins(rawPages)
  const out: Line[] = []

  cleaned.forEach((lines, pageIndex) => {
    let gap = false
    for (const raw of lines) {
      if (!raw) {
        gap = true
        continue
      }
      if (isPageNumberLine(raw)) continue
      for (const part of splitInlineQuestions(raw)) {
        const text = part.trim()
        if (!text) continue
        out.push({ text, page: pages[pageIndex]?.page ?? pageIndex + 1, gapBefore: gap })
        gap = false
      }
    }
  })

  return out
}

function endsWithQuestionMark(text: string): boolean {
  return /[?？]\s*["')\]]?\s*$/.test(text) || /[?？]/.test(text.slice(0, -1))
}

const CONTINUATION_OPENERS =
  /^(also|additionally|moreover|furthermore|besides|in addition|further|with|using|including|and|or)\b/i

/**
 * Decide whether a line continues the current question or is a separate
 * declarative sentence (i.e. leaked answer prose).
 */
function shouldJoin(currentText: string, text: string, gapBefore: boolean): boolean {
  const prevEndsSentence = /[.?!।]\s*["')\]]?$/.test(currentText.trimEnd())
  if (!prevEndsSentence) return true
  if (gapBefore) return false
  const endsSentence = /[.?!।]\s*["')\]]?$/.test(text.trimEnd())
  const startsUpper = /^[A-Z\u0980-\u09FF]/.test(text)
  if (endsSentence && startsUpper && !CONTINUATION_OPENERS.test(text)) return false
  return true
}

/** "Answer …" appearing mid-line suggests answer prose leaked into a question. */
function looksLikeAnswerProse(text: string): boolean {
  return /\b(answer|ans)\s*[:.-]\s*\S/i.test(text) || /\b(answer key|marking scheme)\b/i.test(text)
}

function startsLowercase(text: string): boolean {
  const first = text.replace(/^[\s"'“”([{]+/, '').charAt(0)
  return Boolean(first) && first === first.toLowerCase() && /[a-z]/.test(first)
}

export function extractMarks(text: string): { text: string; marks?: number } {
  const patterns: Array<RegExp> = [
    /\s*[\[(]\s*(\d{1,3})\s*(?:marks?|mks?|mrks?|নম্বর)\s*[\])]\s*$/i,
    /\s*\[\s*(\d{1,3})\s*\]\s*$/,
    /\s*[-–—]\s*(\d{1,3})\s*(?:marks?|mks?)\s*$/i,
  ]
  for (const re of patterns) {
    const match = text.match(re)
    if (match) {
      const marks = Number(match[1])
      if (marks > 0 && marks <= 200) {
        return { text: text.replace(re, '').trim(), marks }
      }
    }
  }
  const bare = text.match(/\s\((\d{1,3})\)\s*$/)
  if (bare) {
    const marks = Number(bare[1])
    const allowed = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 16, 20]
    if (allowed.includes(marks) && text.length > 30) {
      return { text: text.replace(/\s\(\d{1,3}\)\s*$/, '').trim(), marks }
    }
  }
  return { text }
}

function countSubQuestions(text: string): number {
  const matches = text.match(SUB_MARKER_RE)
  return matches ? matches.length : 0
}

/**
 * Lines that are never a question: links, page headers, watermarks and other
 * document furniture. They are flagged for review instead of removed, so the
 * user decides. The queue never sends a flagged question automatically.
 */
const NOISE_LINES: Array<{ test: RegExp; reason: string }> = [
  { test: /^(?:https?:\/\/|www\.)\S+$/i, reason: 'Standalone link — not a question. Review or remove it.' },
  { test: /^[\w.+-]+@[\w-]+\.[\w.]+$/i, reason: 'Email address — not a question. Review or remove it.' },
  {
    test: /\b(?:downloaded from|scanned by|courtesy of|all rights reserved|not for sale)\b/i,
    reason: 'Watermark or credit line — not a question. Review before sending.',
  },
  { test: /^(?:page\s*)?\d{1,4}\s*(?:of|\/)\s*\d{1,4}$/i, reason: 'Page header or footer — not a question. Review before sending.' },
  {
    test: /^(?:question paper|question bank|model question(?: paper)?|sample (?:paper|question)|time allowed|maximum marks|total marks|instructions to candidates)\b/i,
    reason: 'Exam header or cover line — not a question. Review before sending.',
  },
  {
    test: /^(?:unit|chapter|section|subject|class|standard)\s*[-–:]?\s*(?:\d+|[ivx]+|[A-Z])$/i,
    reason: 'Section header — not a question. Review before sending.',
  },
]

/** Cheap OCR quality probe; it flags bad text, it never deletes it. */
function ocrNoiseReason(text: string): string | undefined {
  if (text.length < 8) return undefined
  const letters = (text.match(/\p{L}/gu) ?? []).length
  const symbols = (text.match(/[^\p{L}\p{N}\s]/gu) ?? []).length
  if (symbols >= 4 && symbols / text.length > 0.35) {
    return 'Mostly symbols — likely OCR noise. Review before sending.'
  }
  if (letters > 0 && text.length > 20 && letters / text.length < 0.35) {
    return 'Low text quality — likely OCR noise. Review before sending.'
  }
  return undefined
}

function noiseReason(text: string): string | undefined {
  return NOISE_LINES.find((entry) => entry.test.test(text))?.reason ?? ocrNoiseReason(text)
}

function finalize(candidate: Candidate): ExtractedQuestion | null {
  let text = candidate.text.replace(/\s+/g, ' ').trim()
  text = text.replace(/^[-–—•▪●◦*·]\s*/, '')
  if (!text) return null
  if (text.length < 4) return null
  if (/^(answer|ans|solution|answers)\s*[:.]?$/i.test(text)) return null
  if (!/[\p{L}\p{N}]/u.test(text)) return null

  const withMarks = extractMarks(text)
  text = withMarks.text

  let confidence = 0.3
  if (candidate.markerKind === 'number' || candidate.markerKind === 'qnumber') confidence += 0.4
  else if (candidate.markerKind) confidence += 0.22

  if (endsWithQuestionMark(text)) confidence += 0.24
  if (startsWithQuestionWord(text)) confidence += 0.2
  if (text.length >= 12 && text.length <= 320) confidence += 0.08
  if (looksLikeAnswerProse(text)) confidence -= 0.35
  if (startsLowercase(text)) confidence -= 0.18
  if (text.length > 700) confidence -= 0.2

  confidence = Math.max(0.05, Math.min(0.98, Number(confidence.toFixed(2))))

  const noise = noiseReason(text)
  if (noise) confidence = Math.min(confidence, 0.25)

  let reviewReason: string | undefined = noise
  if (!reviewReason && confidence < 0.55) {
    reviewReason = candidate.markerKind
      ? 'Weak question signal — check this was not answer text.'
      : 'No question number or question word — likely answer prose.'
  } else if (text.length > 600) {
    reviewReason = 'Very long — may merge a question with its answer.'
  } else if (looksLikeAnswerProse(text)) {
    reviewReason = "Contains an 'Answer' label — review for stray answer text."
  }

  return {
    text,
    number: candidate.label,
    page: candidate.page,
    marks: withMarks.marks,
    confidence,
    needsReview: Boolean(reviewReason),
    reviewReason,
    subCount: countSubQuestions(text) || undefined,
    answerRemoved: candidate.answerRemoved || undefined,
  }
}

/**
 * Extract questions only from a paginated document, discarding answers,
 * instructions, headers and footers. Order and numbering are preserved.
 */
export function extractQuestions(pages: PageText[]): ExtractedQuestion[] {
  const lines = buildLines(pages)
  const results: ExtractedQuestion[] = []
  let current: Candidate | null = null
  let inAnswerBlock = false

  const markAnswerRemoved = () => {
    if (results.length > 0) results[results.length - 1].answerRemoved = true
  }

  const flush = () => {
    if (!current) return
    const finished = finalize(current)
    if (finished) results.push(finished)
    current = null
  }

  for (const line of lines) {
    const text = line.text
    if (!text) continue

    if (isSectionHeading(text)) {
      flush()
      inAnswerBlock = false
      continue
    }

    if (isAnswerKeyRow(text)) {
      flush()
      inAnswerBlock = true
      markAnswerRemoved()
      continue
    }

    if (isAnswerHeader(text)) {
      flush()
      inAnswerBlock = true
      markAnswerRemoved()
      continue
    }

    if (isInstructionLine(text)) {
      flush()
      continue
    }

    const marker = parseMarker(text)
    const probe = marker ? marker.rest : text
    const questionish = endsWithQuestionMark(probe) || startsWithQuestionWord(probe)

    let startsNew = false
    if (!marker) {
      startsNew = questionish
    } else if (marker.kind === 'number' || marker.kind === 'qnumber') {
      startsNew = !inAnswerBlock || questionish
    } else if (!current) {
      startsNew = true
    } else if (marker.kind === 'letter' || marker.kind === 'roman') {
      const currentEndsSentence = /[.?!।]["')\]]?$/.test(current.text.trimEnd())
      const substantial = marker.rest.length >= 12
      // A complete question followed by another lettered/roman item is a sibling.
      // MCQ options (short, no blank line) stay attached to their stem.
      if (
        currentEndsSentence &&
        substantial &&
        (line.gapBefore || current.markerKind === marker.kind)
      ) {
        startsNew = true
      } else if (
        endsWithQuestionMark(text) &&
        current.text.trimEnd().endsWith('?') &&
        !current.markerKind
      ) {
        startsNew = true
      }
    }

    if (startsNew) {
      flush()
      inAnswerBlock = false
      current = {
        text: marker ? marker.rest : text,
        page: line.page,
        label: marker?.label,
        markerKind: marker?.kind,
      }
      continue
    }

    if (inAnswerBlock) continue

    if (current) {
      if (marker || shouldJoin(current.text, text, line.gapBefore)) {
        const joined = `${current.text} ${text}`.replace(/\s+/g, ' ').trim()
        if (joined.length <= 1600) current.text = joined
      }
      continue
    }

    // Orphan question-like line with no marker.
    if (questionish && text.length >= 8) {
      current = { text, page: line.page }
    }
  }

  flush()
  return results
}

/** A readable source excerpt around a question, for the side-by-side preview. */
export function sourceExcerpt(pages: PageText[], page: number | undefined, text: string): string {
  if (!pages.length) return ''
  const target = page ? pages.find((p) => p.page === page) : pages[0]
  if (!target) return ''
  const normalized = normalizeText(target.text)
  const needle = text.slice(0, 60).replace(/\s+/g, ' ')
  const index = normalized.indexOf(needle)
  if (index === -1) return normalized.trim()
  const start = Math.max(0, index - 240)
  const end = Math.min(normalized.length, index + 700)
  return `${start > 0 ? '…' : ''}${normalized.slice(start, end).trim()}${end < normalized.length ? '…' : ''}`
}
