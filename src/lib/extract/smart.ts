import type { ExtractedQuestion, PageText } from '../../types'
import { extractWithDocModel } from '../docmodel/extract'
import { extractQuestions } from './extract'
import { parseMarker, startsWithQuestionWord } from './patterns'

/**
 * Use the local document model when every text page has line boxes.
 * Otherwise keep the rule-based extractor, which needs only plain text.
 */
export function extractQuestionsSmart(pages: PageText[]): ExtractedQuestion[] {
  const usable = pages.every(
    (page) => !page.text.trim() || (page.lines?.length ?? 0) >= 1,
  )
  if (usable) {
    try {
      const questions = extractWithDocModel(pages)
      if (questions.length) return removeLeadingCoverCredits(questions, pages)
    } catch {
      // A model failure must never block an upload.
    }
  }
  return removeLeadingCoverCredits(extractQuestions(pages), pages)
}

/**
 * Keep cover credits but flag them for review instead of dropping them.
 * Do not touch later pages, numbered questions, unnumbered questions or bullets.
 */
function removeLeadingCoverCredits(questions: ExtractedQuestion[], pages: PageText[]): ExtractedQuestion[] {
  const firstPage = pages[0]?.page
  if (firstPage === undefined) return questions
  const laterNumbered = questions.some((q) =>
    q.page !== undefined && q.page > firstPage && /^\d+$|^[০-৯]+$/.test(q.number ?? ''))
  if (!laterNumbered) return questions
  return questions.map((q) => {
    if (q.page !== firstPage || (q.number && q.number !== '•')) return q
    const probe = parseMarker(q.text)?.rest ?? q.text
    if (startsWithQuestionWord(probe) || /[?？]/.test(probe)) return q
    const credit = /\b(?:study zone|study centre|study center|prepared by|compiled by|published by|presented by)\b/i
    const audience = /^for\s+[A-Z]{2,}(?:\s|[,/&-])/i
    if (!(audience.test(probe) && credit.test(probe))) return q
    return {
      ...q,
      needsReview: true,
      reviewReason: 'Cover credit — review before sending or remove it.',
      confidence: Math.min(q.confidence, 0.2),
    }
  })
}
