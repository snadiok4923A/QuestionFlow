export type ViewId =
  | 'upload'
  | 'questions'
  | 'queue'
  | 'answers'
  | 'history'
  | 'settings'

export type QuestionStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'paused'
  | 'skipped'
  | 'failed'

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
  page?: number
  marks?: number
  status: QuestionStatus
  selected: boolean
  answer: string
  error?: string
  instructions?: string
  confidence: number
  needsReview?: boolean
  reviewReason?: string
  subCount?: number
  duplicateOf?: string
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
  instructions: InstructionConfig
  activeQuestionId?: string
  /** Id of the question last inserted into the ChatGPT composer. */
  filledQuestionId?: string
  running: boolean
  lastRunAt?: string
  autoMode?: boolean
  autoPendingId?: string
}

export interface AppSettings {
  ocrLang: string
  theme: 'dark' | 'light'
  /**
   * When on, an explicit ChatGPT conversation-length notice lets one approved
   * run continue in a new conversation. Usage and rate limits always pause.
   */
  autoRollover: boolean
}

export interface Toast {
  id: string
  kind: 'success' | 'error' | 'info'
  message: string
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
  autoRollover: false,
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
