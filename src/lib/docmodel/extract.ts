/**
 * Question extraction with the document-aware model.
 *
 * Mirrors ml/extract_questions.py: predict a role for each line, clean the
 * roles with document rules, then join question lines into blocks.
 */
import type { ExtractedQuestion, PageText } from '../../types'
import { prepareDocument, type DocLine } from './features'
import { postprocessRoles, predictRoles, type Role } from './predict'

const INLINE_ANSWER = /\b(?:ans(?:wer)?|solution)\s*[:.\-]/i
const MARKS = /\s*(?:[\[(]\s*(\d{1,3})\s*(?:marks?|mks?|mrks?)\s*[\])]|[-\u2013\u2014]\s*(\d{1,3}))\s*$/i
const NUMBER = /^\s*(?:q(?:uestion)?\s*(?:no\.?|number)?\s*[:.\-]?\s*)?(\d{1,3})\s*[.)\]:]\s+/i
const SUB = /(?:^|\s)\(?(?:[a-h]|[ivx]{1,4})\)\s+/gi

function cleanJoin(parts: string[]): string {
  let text = ''
  for (const raw of parts) {
    const part = raw.trim()
    if (!part) continue
    if (text.endsWith('-') && /^[a-z]/.test(part)) text = text.slice(0, -1) + part
    else text = `${text} ${part}`.trim()
  }
  return text.replace(/\s+/g, ' ').trim()
}

function stripInlineAnswer(text: string): { text: string; removed: boolean } {
  const match = INLINE_ANSWER.exec(text)
  if (match && match.index > 12) return { text: text.slice(0, match.index).trim(), removed: true }
  return { text, removed: false }
}

interface Block {
  start: number
  end: number
  parts: string[]
  number?: string
  confidence: number
}

function buildBlocks(lines: DocLine[], roles: Role[]): ExtractedQuestion[] {
  const blocks: ExtractedQuestion[] = []
  let current: Block | null = null

  const close = () => {
    if (!current) return
    const joined = cleanJoin(current.parts)
    const stripped = stripInlineAnswer(joined)
    let text = stripped.text
    let marks: number | undefined
    const marksMatch = MARKS.exec(text)
    if (marksMatch) {
      const value = Number(marksMatch[1] ?? marksMatch[2])
      if (value > 0 && value <= 200) {
        marks = value
        text = text.replace(MARKS, '').trim()
      }
    }
    if (text.length >= 4) {
      const subCount = (text.match(SUB) ?? []).length
      const confidence = Math.max(0.05, Math.min(0.99, current.confidence / 100))
      const needsReview = confidence < 0.55 || text.length > 600
      blocks.push({
        text,
        number: current.number,
        page: lines[current.start]?.page,
        marks,
        confidence: Number(confidence.toFixed(2)),
        needsReview,
        reviewReason: needsReview
          ? confidence < 0.55
            ? 'Low OCR confidence — check the words.'
            : 'Very long — may merge a question with its answer.'
          : undefined,
        subCount: subCount || undefined,
        answerRemoved: stripped.removed || undefined,
      })
    }
    current = null
  }

  lines.forEach((line, index) => {
    const role = roles[index]
    if (role === 'QUESTION_START' || role === 'SUB_QUESTION' || (role === 'QUESTION_CONTINUATION' && !current)) {
      close()
      current = {
        start: index,
        end: index,
        parts: [line.text],
        number: NUMBER.exec(line.text)?.[1],
        confidence: line.confidence ?? 99,
      }
    } else if ((role === 'QUESTION_CONTINUATION' || role === 'MCQ_OPTION') && current) {
      current.parts.push(line.text)
      current.end = index
      current.confidence = Math.min(current.confidence, line.confidence ?? 99)
    } else {
      close()
    }
  })
  close()
  return blocks
}

export function extractWithDocModel(pages: PageText[]): ExtractedQuestion[] {
  const lines: DocLine[] = []
  for (const page of pages) {
    for (const [index, line] of (page.lines ?? []).entries()) {
      if (!line.text.trim()) continue
      lines.push({
        text: line.text,
        page: page.page,
        line: index + 1,
        bbox: { x0: line.x0, y0: line.y0, x1: line.x1, y1: line.y1 },
        confidence: line.confidence ?? 99,
      })
    }
  }
  if (lines.length < 3) return []
  prepareDocument(lines)
  const roles = postprocessRoles(lines, predictRoles(lines))
  return buildBlocks(lines, roles)
}
