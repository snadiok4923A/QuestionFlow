import type { ExtractedQuestion, PageText } from '../../types'
import { extractWithDocModel } from '../docmodel/extract'
import { extractQuestions } from './extract'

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
      if (questions.length) return questions
    } catch {
      // A model failure must never block an upload.
    }
  }
  return extractQuestions(pages)
}
