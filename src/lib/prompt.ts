import type {
  AnswerFormat,
  AnswerLength,
  InstructionConfig,
  Question,
  QuestionGroup,
} from '../types'
import { answerFormatInstruction, GROUP_ANSWER_MODES } from '../types'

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

/** The question's own prompt wins over the group prompt; the format preset is a hint. */
export function resolveQuestionPrompt(
  question: Question,
  group?: QuestionGroup,
): string | undefined {
  const own = (question.prompt ?? question.instructions ?? '').trim()
  if (own) return own
  const shared = (group?.prompt ?? '').trim()
  return shared || undefined
}

export function resolveQuestionFormat(
  question: Question,
  group?: QuestionGroup,
): AnswerFormat | undefined {
  return question.format ?? group?.format
}

/**
 * The plain-text prompt written into the ChatGPT composer: global instructions,
 * the active sequence instruction, the marks and format, the question's own
 * prompt (or the group prompt), then the question.
 */
export function buildQuestionPrompt(
  question: Question,
  config: InstructionConfig,
  group?: QuestionGroup,
  sequence?: string,
): string {
  const lines = [buildInstructionText(config), '']
  if (sequence?.trim()) lines.push(`Sequence instruction for this question: ${sequence.trim()}`, '')
  if (question.marks) lines.push(`This question carries ${question.marks} marks.`, '')
  const format = answerFormatInstruction(resolveQuestionFormat(question, group))
  if (format) lines.push(format, '')
  const own = resolveQuestionPrompt(question, group)
  if (own) lines.push(own, '')
  lines.push('Question:', question.text)
  return lines.join('\n')
}

/**
 * One submission for a whole group. The group prompt and mode apply to every
 * question in it; a question's own prompt still overrides the shared one.
 */
export function buildGroupPrompt(
  group: QuestionGroup,
  questions: Question[],
  config: InstructionConfig,
  /** The prompt block that governs each member. A group can cross block boundaries. */
  sequenceFor?: (question: Question) => string | undefined,
): string {
  const lines = [buildInstructionText(config), '']
  const mode = GROUP_ANSWER_MODES.find((item) => item.id === group.answerMode) ?? GROUP_ANSWER_MODES[0]
  lines.push(`This is one group of ${questions.length} questions, titled "${group.name}".`, mode.instruction, '')
  const sequences = questions.map((question) => sequenceFor?.(question)?.trim() || undefined)
  const shared = new Set(sequences.filter(Boolean))
  const everyMember = sequences.every(Boolean)
  if (shared.size === 1 && everyMember) {
    lines.push(`Sequence instruction for the whole group: ${[...shared][0]}`, '')
  }
  const format = answerFormatInstruction(group.format)
  if (format) lines.push(format, '')
  if (group.prompt?.trim()) lines.push(`Group instructions: ${group.prompt.trim()}`, '')
  lines.push('Answer every question in this group. Keep the order and the numbering.', '')
  questions.forEach((question, index) => {
    const label = question.number ? `Q${question.number}` : `Question ${index + 1}`
    const marks = question.marks ? ` (${question.marks} marks)` : ''
    lines.push(`${label}${marks}: ${question.text}`)
    const own = (question.prompt ?? question.instructions ?? '').trim()
    if (own) lines.push(`Format for this question: ${own}`)
    const sequence = sequences[index]
    if (sequence && !(shared.size === 1 && everyMember)) {
      lines.push(`Sequence instruction for this question: ${sequence}`)
    }
    lines.push('')
  })
  return lines.join('\n').trimEnd()
}
