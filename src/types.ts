export type ViewId =
  | 'upload'
  | 'questions'
  | 'queue'
  | 'history'
  | 'settings'

export type QuestionStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'paused'
  | 'skipped'
  | 'failed'

/** Answer format presets that can be attached to a question or a group. */
export type AnswerFormat =
  | 'mark1'
  | 'mark2'
  | 'mark5'
  | 'mark10'
  | 'short-note'
  | 'long-answer'
  | 'bullets'
  | 'definition-first'
  | 'exam'
  | 'concise'
  | 'simple-english'

export const ANSWER_FORMATS: Array<{
  id: AnswerFormat
  label: string
  instruction: string
}> = [
  { id: 'mark1', label: '1 mark', instruction: 'Answer as a 1-mark question: one or two sentences only.' },
  { id: 'mark2', label: '2 marks', instruction: 'Answer as a 2-mark question: a short paragraph of two or three sentences.' },
  { id: 'mark5', label: '5 marks', instruction: 'Answer as a 5-mark question: a short structured answer with the main points.' },
  { id: 'mark10', label: '10 marks', instruction: 'Answer as a 10-mark question: a full structured answer with headings and sub-points.' },
  { id: 'short-note', label: 'Short note', instruction: 'Write a short note: a compact definition followed by the key points.' },
  { id: 'long-answer', label: 'Long answer', instruction: 'Write a long, thorough answer with structure, sections and examples.' },
  { id: 'bullets', label: 'Bullet points', instruction: 'Answer mainly with bullet points and short leading phrases.' },
  { id: 'definition-first', label: 'Definition first', instruction: 'Start with a one-line definition, then explain it in the following lines.' },
  { id: 'exam', label: 'Exam style', instruction: 'Write the answer the way a good exam script should look: direct, structured, no filler.' },
  { id: 'concise', label: 'Very concise', instruction: 'Be as concise as possible without losing essential information.' },
  { id: 'simple-english', label: 'Simple English', instruction: 'Use simple, plain English and short sentences.' },
]

export function answerFormatInstruction(format?: AnswerFormat): string | undefined {
  if (!format) return undefined
  return ANSWER_FORMATS.find((item) => item.id === format)?.instruction
}

export function answerFormatLabel(format?: AnswerFormat): string | undefined {
  if (!format) return undefined
  return ANSWER_FORMATS.find((item) => item.id === format)?.label
}

/** How a group of questions is answered inside one ChatGPT submission. */
export type GroupAnswerMode = 'separate' | 'combined' | 'short-exam' | 'long-exam'

export const GROUP_ANSWER_MODES: Array<{
  id: GroupAnswerMode
  label: string
  hint: string
  instruction: string
}> = [
  {
    id: 'separate',
    label: 'Separate',
    hint: 'Each question answered one after another',
    instruction: 'Answer each question separately, in the same order, with a clear heading for each one.',
  },
  {
    id: 'combined',
    label: 'Combined note',
    hint: 'One merged note or form',
    instruction: 'Answer all the questions together as one combined note, with a heading for each part.',
  },
  {
    id: 'short-exam',
    label: 'Short exam',
    hint: 'Tight exam-style answers',
    instruction: 'Answer all the questions in short exam style: direct points, no long introductions.',
  },
  {
    id: 'long-exam',
    label: 'Long exam',
    hint: 'Full exam-style answers',
    instruction: 'Answer all the questions in full exam style, with structure and enough detail for high marks.',
  },
]

/**
 * An instruction boundary in the question list. It is not a question: it has no
 * status, no answer and no queue position. It applies to every question below
 * it until another block replaces it.
 */
export interface PromptBlock {
  id: string
  text: string
  /** Id of the question the block follows. null means before the first question. */
  afterId: string | null
}

/** ThoughtFlow chapter attached to a question group. */
export interface GroupChapter {
  enabled: boolean
  /** Chapter name without the number prefix, e.g. "Introduction". */
  name?: string
  /** Chapter number used for ordering and display. */
  number?: number
  /** Explicit notes chapter key; defaults to the group id. */
  key?: string
  /** Linked ThoughtFlow node id for an existing or created chapter. */
  nodeId?: string | number
  /** single = one chapter note; linked = chapter node with one child note per question. */
  mode?: 'single' | 'linked'
}

/** One chapter inside a persisted multi-chapter run. */
export interface ChapterRunChapter {
  groupId: string
  chapterKey: string
  title: string
  questionIds: string[]
  status: 'pending' | 'running' | 'completed' | 'paused' | 'failed' | 'stopped'
  saved: number
  error?: string
}

/** Persisted chapter-wise progress for Start All Chapters. */
export interface ChapterRunState {
  id: string
  status: 'running' | 'paused' | 'stopped' | 'completed' | 'failed'
  currentChapter: number
  chapters: ChapterRunChapter[]
  updatedAt: string
  error?: string
}

export interface QuestionGroup {
  id: string
  name: string
  /** Shared prompt for every question in the group. */
  prompt?: string
  format?: AnswerFormat
  answerMode: GroupAnswerMode
  /** Present when this group is assigned as a ThoughtFlow chapter. */
  chapter?: GroupChapter
}

export type DocKind = 'pdf' | 'docx' | 'txt' | 'text'

export interface PageLine {
  text: string
  /** Page fractions, 0..1, measured from the top-left corner. */
  x0: number
  y0: number
  x1: number
  y1: number
  /** 0..100 when the line came from OCR. */
  confidence?: number
}

export interface PageText {
  page: number
  text: string
  /** Line boxes when the PDF has a text layer. Used by the local model. */
  lines?: PageLine[]
}

export interface DocInfo {
  name: string
  kind: DocKind
  size: number
  pages?: number
  usedOcr?: boolean
  addedAt: string
  /** Per-page extracted text, used for extraction and source preview. */
  pageTexts?: PageText[]
  /** True when the original file is stored in IndexedDB for preview. */
  hasOriginal?: boolean
}

export interface ExtractedQuestion {
  text: string
  number?: string
  page?: number
  marks?: number
  confidence: number
  needsReview?: boolean
  reviewReason?: string
  subCount?: number
  answerRemoved?: boolean
}

/** Metadata for a question that was handed to the extension. It proves whether a
 *  submission was ever attempted, so a reconcile never resends it blind. */
export interface AutoTracking {
  runId: string
  token: string
  tabId?: number
  submittedAt: string
}

export interface Question {
  id: string
  text: string
  number?: string
  /** Optional chapter name. Empty means the session document or group is the chapter. */
  chapter?: string
  page?: number
  marks?: number
  status: QuestionStatus
  selected: boolean
  answer: string
  error?: string
  /** Question-specific instructions (legacy field, still read). */
  instructions?: string
  /** Question-specific prompt. Overrides the group prompt. */
  prompt?: string
  /** Answer format preset for this question only. */
  format?: AnswerFormat
  /** Group membership, when the question is answered with other questions. */
  groupId?: string
  confidence: number
  needsReview?: boolean
  reviewReason?: string
  subCount?: number
  duplicateOf?: string
  /** The user marked this question as important. */
  priority?: boolean
  edited?: boolean
  answeredAt?: string
  updatedAt?: string
  auto?: AutoTracking
}

export type AnswerLength = 'short' | 'medium' | 'detailed'
export type AcademicLevel =
  | 'school'
  | 'undergraduate'
  | 'postgraduate'
  | 'professional'

export interface InstructionConfig {
  language: string
  length: AnswerLength
  level: AcademicLevel
  examOriented: boolean
  marksBased: boolean
  includeDiagrams: boolean
  includeExamples: boolean
  custom: string
}

export interface Session {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  doc?: DocInfo
  questions: Question[]
  groups?: QuestionGroup[]
  /** Sequential instructions, in list order. Never part of the queue. */
  promptBlocks?: PromptBlock[]
  /** Saved progress of the chapter-wise automation run. */
  chapterRun?: ChapterRunState
  instructions: InstructionConfig
  activeQuestionId?: string
  /** Id of the question last inserted into the ChatGPT composer. */
  filledQuestionId?: string
  running: boolean
  lastRunAt?: string
  autoMode?: boolean
  autoPendingId?: string
}

export const FONT_SCALES = [90, 100, 110, 125, 150] as const
export type FontScale = (typeof FONT_SCALES)[number]

export interface AppSettings {
  ocrLang: string
  theme: 'dark' | 'light'
  /** Text size in percent. 100 is the default. */
  fontScale: FontScale
  /**
   * When on, an explicit ChatGPT conversation-length notice lets one approved
   * run continue in a new conversation. Usage and rate limits always pause.
   */
  autoRollover: boolean
  /**
   * When on, each completed automatic answer is also saved into one
   * ThoughtFlow chapter note through the StudyFlow extension. Off by default:
   * no reply text is read while this is off.
   */
  notesToThoughtFlow: boolean
}

export interface Toast {
  id: string
  kind: 'success' | 'error' | 'info'
  message: string
  /** Optional inline action, such as Undo after a delete or grouping change. */
  action?: { id: 'undo-delete' | 'undo-grouping'; label: string }
}

export const DEFAULT_INSTRUCTIONS: InstructionConfig = {
  language: 'English',
  length: 'medium',
  level: 'undergraduate',
  examOriented: true,
  marksBased: true,
  includeDiagrams: true,
  includeExamples: true,
  custom:
    'Provide concise, accurate, high-quality, exam-oriented answers in English. Keep answers as short as possible without removing essential information. Follow the marks assigned to each question. Include diagrams, examples, and comparison tables wherever necessary.',
}

export const DEFAULT_SETTINGS: AppSettings = {
  ocrLang: 'eng',
  theme: 'dark',
  fontScale: 100,
  autoRollover: false,
  notesToThoughtFlow: false,
}

export function emptyQuestion(text: string, partial: Partial<Question> = {}): Question {
  return {
    id: partial.id ?? crypto.randomUUID(),
    text,
    status: 'pending',
    selected: true,
    answer: '',
    confidence: 1,
    ...partial,
  }
}
