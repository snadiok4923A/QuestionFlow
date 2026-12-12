import type { AnswerLength, InstructionConfig, Question } from '../types'

const LENGTH_GUIDE: Record<AnswerLength, string> = {
  short: 'Keep each answer to roughly 60–120 words unless the question demands more.',
  medium: 'Aim for roughly 150–250 words per answer.',
  detailed: 'Give a thorough answer, roughly 300–500 words, with structure and examples.',
}

const LEVEL_GUIDE: Record<InstructionConfig['level'], string> = {
  school: 'Write for a school student (grades 9–12) using clear, simple language.',
  undergraduate: 'Write for an undergraduate student; use correct technical terminology.',
  postgraduate: 'Write for a postgraduate reader; be precise and reasonably rigorous.',
  professional: 'Write for a working professional; be practical and precise.',
}

export function buildInstructionText(config: InstructionConfig): string {
  const parts: string[] = []
  parts.push(
    'You are an expert examiner and subject teacher writing model answers for an examination.',
  )
  parts.push(`Answer in ${config.language || 'English'}.`)
  parts.push(LEVEL_GUIDE[config.level])
  parts.push(LENGTH_GUIDE[config.length])
  if (config.examOriented) {
    parts.push(
      'Write exam-oriented answers: lead with a direct definition or statement, then support it with the key points an examiner looks for.',
    )
  }
  if (config.marksBased) {
    parts.push(
      'Follow the marks carried by the question: 1–2 marks get a sentence or two, 3–5 marks a short structured answer, 8+ marks a fuller answer with headings.',
    )
  }
  if (config.includeDiagrams) {
    parts.push(
      'Where a diagram, flowchart or table genuinely clarifies the answer, include a compact text/ASCII diagram or a markdown table. Never invent an image.',
    )
  } else {
    parts.push('Do not include diagrams or tables; use prose and lists only.')
  }
  if (config.includeExamples) {
    parts.push('Include a concrete example wherever it makes the answer clearer.')
  } else {
    parts.push('Keep examples minimal.')
  }
  parts.push(
    'Do not repeat or restate the question. Do not add greetings, preambles or closing remarks. Use clean markdown with short paragraphs and, where useful, bullet points.',
  )
  // A single consolidated reply avoids asking the reader to pick between drafts.
  // This cannot disable a platform preference screen; the extension handles that.
  parts.push(
    'Provide exactly one final, consolidated answer. Do not provide alternative versions or ask the user to choose between answers.',
  )
  if (config.custom.trim()) parts.push(`Additional instructions: ${config.custom.trim()}`)
  return parts.join('\n')
}

/**
 * The plain-text prompt written into the ChatGPT composer: global instructions,
 * the question's marks and any per-question instructions, then the question.
 */
export function buildQuestionPrompt(question: Question, config: InstructionConfig): string {
  const lines = [buildInstructionText(config), '']
  if (question.marks) lines.push(`This question carries ${question.marks} marks.`, '')
  if (question.instructions?.trim()) lines.push(question.instructions.trim(), '')
  lines.push('Question:', question.text)
  return lines.join('\n')
}
