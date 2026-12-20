import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  DEFAULT_INSTRUCTIONS,
  DEFAULT_SETTINGS,
  type AnswerFormat,
  type AppSettings,
  type ChapterRunChapter,
  type ChapterRunState,
  type DocInfo,
  type ExtractedQuestion,
  type GroupChapter,
  type InstructionConfig,
  type PromptBlock,
  type Question,
  type QuestionGroup,
  type QuestionStatus,
  type Session,
  type Toast,
  type ViewId,
} from '../types'
import { loadSessions, saveFile, saveSessions, deleteSession as deleteSessionRow } from '../lib/db'
import { applyFontScale, applyTheme, loadSettings, saveSettings } from '../lib/settings'
import { extractQuestionsSmart } from '../lib/extract/smart'
import { findDuplicateGroups } from '../lib/extract/duplicates'
import { parseFile, textToPages, type ParseProgress } from '../lib/document/parse'
import { firstActionableId, nextActionableId, nextSelectedId, previousSelectedId, pruneSessionPointers, queueProgress, resolveQuestion as resolveQuestionEntry, selectedQuestions, type ResolutionAction } from '../lib/queue/machine'
import { buildGroupPrompt, buildQuestionPrompt } from '../lib/prompt'
import { activePromptBlock, orderPromptBlocks, promptBlockText } from '../lib/promptBlocks'
import {
  removeQuestionsFromSession,
  restoreDeletedQuestions,
  type DeleteUndo,
} from '../lib/questionSelection'
import {
  fetchExtensionStatus,
  fillWithExtension,
  postSiteState,
  submitAutomaticTurn,
  readAutomaticTurn,
  openNewChat,
  releaseAutomaticTurn,
  onExtensionLost,
  readTurnAnswer,
  fetchNotesStatus,
  ensureChapterNote,
  deliverChapterEntry,
  listThoughtFlowChapters,
  type ExtensionInfo,
  type ThoughtFlowChapterNode,
} from '../lib/extension/bridge'
import { buildChapterDeliveryPayload, buildEnsureChapterPayload } from '../lib/notes/chapterNotes'
import {
  chapterGroups,
  chapterKeyFor,
  chapterTitleFor,
  nextChapterNumber,
} from '../lib/chapters'
import { applyInstructionPlan, planInstructions, type InstructionPlan } from '../lib/instructions/parser'

interface ParseState {
  busy: boolean
  fileName: string
  progress?: ParseProgress
}

/** Turns an extension error code into a step the user can take. */
function automaticErrorText(raw: string): string {
  const text = raw || 'no confirmation from the extension'
  if (/Extension context invalidated|extension-reloaded|completion-unconfirmed-check-chat|extension-unavailable/i.test(text)) {
    return 'the StudyFlow connection was lost. Reload StudyFlow in the browser and reload this page, then check ChatGPT.'
  }
  if (/unknown-action/i.test(text)) {
    return 'the loaded StudyFlow extension is out of date. Download the latest StudyFlow.zip, replace the files in your StudyFlow folder, reload the extension, then reload this page.'
  }
  if (/composer-has-user-draft/i.test(text)) {
    return 'ChatGPT has your own draft in the message box. QuestionFlow did not overwrite it. Clear or send that draft in ChatGPT, then start again.'
  }
  if (/composer-not-found|composer-not-ready/i.test(text)) {
    return 'the ChatGPT page was still starting, so its message box was not ready. Nothing was typed. Open the ChatGPT tab, wait for the page to finish loading, then press Auto Start.'
  }
  if (/auto-start-requires-user-click/i.test(text)) {
    return 'press Auto Start again to approve this run.'
  }
  if (/conversation-changed/i.test(text)) {
    return 'ChatGPT moved to another conversation, so no further question was sent.'
  }
  if (/turn-elsewhere/i.test(text)) {
    return 'this prompt was sent in a different ChatGPT conversation. Check that conversation, then choose Answered, Skip or Retry.'
  }
  if (/conversation-context-limit/i.test(text)) {
    return 'this ChatGPT conversation reached its length limit. Open a new chat and check the last prompt before starting again.'
  }
  if (/new-chat-(control-not-found|not-ready|click-failed|unconfirmed)/i.test(text)) {
    return 'ChatGPT did not show a usable New Chat control. Open a new chat yourself, then press Auto Start again.'
  }
  if (/new-chat-requires-user-click|auto-start-requires-user-click/i.test(text)) {
    return 'press Auto Start again to approve this run.'
  }
  if (/question-already-submitted/i.test(text)) {
    return 'this question was already sent. Check ChatGPT, then confirm the question in the queue before sending it again.'
  }
  if (/send-control/i.test(text)) {
    return 'the ChatGPT Send control was not usable. Send this prompt by hand, or retry after the page has loaded.'
  }
  if (/preference-choice-required/i.test(text)) {
    return 'ChatGPT asked you to choose between responses. QuestionFlow did not pick or rate a reply. Pick the answer in ChatGPT, then choose Answered or Skip for this question.'
  }
  if (/service-restriction/i.test(text)) {
    return 'ChatGPT reported a service limit, so the queue stopped.'
  }
  if (/turn-not-found/i.test(text)) {
    return 'the extension no longer holds this turn. Check ChatGPT, then choose Answered, Skip or Retry for the question.'
  }
  if (/completion-stalled|completion-timeout|completion-not-confirmed|generation-start-not-confirmed/.test(text)) {
    return 'the answer did not reach a verifiable finished state, so the queue stopped. Check ChatGPT, then choose Answered, Skip or Retry for the question.'
  }
  if (/notes-save-failed/i.test(text)) {
    return 'the answer is in ChatGPT, but the ThoughtFlow chapter note was not saved. Open ThoughtFlow with a board, check that Save answers to ThoughtFlow is on, then choose Retry or Answered.'
  }
  return text
}

/** Questions that are answered together with a group leader. */
function groupMembers(session: Session, groupId: string): Question[] {
  return session.questions.filter(
    (q) => q.selected && q.groupId === groupId && q.status !== 'skipped',
  )
}

function groupOf(session: Session, question: Question): QuestionGroup | undefined {
  if (!question.groupId) return undefined
  return session.groups?.find((group) => group.id === question.groupId)
}

/** The first usable question of a group carries the whole group in one prompt. */
function isGroupLeader(session: Session, question: Question): boolean {
  if (!question.groupId) return false
  const members = groupMembers(session, question.groupId)
  return members.length > 1 && members[0]?.id === question.id
}

function isGroupFollower(session: Session, question: Question): boolean {
  if (!question.groupId) return false
  const members = groupMembers(session, question.groupId)
  return members.length > 1 && members[0]?.id !== question.id
}

/** The sequence instruction that governs one question, if a block is above it. */
export function sequenceInstructionFor(session: Session, question: Question): string | undefined {
  return promptBlockText(
    activePromptBlock(session.questions, session.promptBlocks, question.id),
  )
}

/** The prompt for one send. A group leader carries all of its group's questions. */
export function promptForQuestion(session: Session, question: Question, single = false): string {
  const group = groupOf(session, question)
  if (!single && group && isGroupLeader(session, question)) {
    return buildGroupPrompt(
      group,
      groupMembers(session, group.id),
      session.instructions,
      (member) => sequenceInstructionFor(session, member),
    )
  }
  return buildQuestionPrompt(
    question,
    session.instructions,
    group,
    sequenceInstructionFor(session, question),
  )
}

/** Unfinished groupmates covered by the leader's single answer. */
function coveredGroupIds(session: Session, question: Question): string[] {
  if (!isGroupLeader(session, question) || !question.groupId) return []
  return groupMembers(session, question.groupId)
    .filter((q) => q.id !== question.id && !['completed', 'skipped'].includes(q.status))
    .map((q) => q.id)
}

/**
 * Errors that happen before ChatGPT receives the prompt. The question is then safe
 * to prepare again, so it must not keep a tracking token that looks submitted.
 */
const PRE_SEND_ERROR = /composer-|composer-not-ready|send-control|conversation-context-limit|conversation-turn-changed|empty-prompt|invalid-auto-request|another-answer-is-in-progress/i

/** One-level undo record for the most recent instruction grouping change. */
interface GroupingUndo {
  sessionId: string
  groups: QuestionGroup[]
  questions: Array<{ id: string; groupId?: string }>
  label: string
}

/** Chapter plan for Start All Chapters. */
function buildChapterRun(session: Session, groupIds?: string[]): ChapterRunState | null {
  const wanted = groupIds ? new Set(groupIds) : null
  const groups = chapterGroups(session).filter((group) => !wanted || wanted.has(group.id))
  const chapters: ChapterRunChapter[] = []
  for (const group of groups) {
    const members = session.questions.filter(
      (q) => q.groupId === group.id && q.status !== 'completed' && q.status !== 'skipped',
    )
    if (!members.length) continue
    chapters.push({
      groupId: group.id,
      chapterKey: chapterKeyFor(session.id, group),
      title: chapterTitleFor(group),
      questionIds: members.map((q) => q.id),
      status: 'pending',
      saved: 0,
    })
  }
  if (!chapters.length) return null
  return {
    id: crypto.randomUUID(),
    status: 'running',
    currentChapter: 0,
    chapters,
    updatedAt: now(),
  }
}

/** Recomputes chapter completion after one question finished. */
function advanceChapterRun(
  run: ChapterRunState,
  session: Session | undefined,
  completedId: string,
): ChapterRunState {
  const questions = session?.questions ?? []
  const isDone = (id: string) => {
    const question = questions.find((item) => item.id === id)
    return !question || question.status === 'completed' || question.status === 'skipped'
  }
  const chapters: ChapterRunChapter[] = run.chapters.map((chapter) => {
    if (!chapter.questionIds.includes(completedId)) return chapter
    const saved = chapter.questionIds.filter(isDone).length
    const complete = chapter.questionIds.every(isDone)
    return {
      ...chapter,
      saved,
      status: complete ? 'completed' : 'running',
      error: undefined,
    }
  })
  const nextIndex = chapters.findIndex((chapter) => chapter.status !== 'completed')
  return {
    ...run,
    chapters,
    currentChapter: nextIndex < 0 ? chapters.length : nextIndex,
    status: nextIndex < 0 ? 'completed' : 'running',
    updatedAt: now(),
  }
}

interface AppState {
  ready: boolean
  sessions: Session[]
  activeId: string | null
  view: ViewId
  settings: AppSettings
  toasts: Toast[]
  parse: ParseState | null
  extracting: boolean
  extension: ExtensionInfo
  /** One-level undo record for the most recent question deletion. */
  lastDelete: DeleteUndo | null
  /** One-level undo record for the most recent instruction grouping change. */
  lastGrouping: GroupingUndo | null
}

type Action =
  | { type: 'hydrate'; sessions: Session[]; activeId: string | null; settings: AppSettings }
  | { type: 'view'; view: ViewId }
  | { type: 'toast'; toast: Toast }
  | { type: 'dismiss'; id: string }
  | { type: 'settings'; settings: AppSettings }
  | { type: 'session:add'; session: Session; activate?: boolean }
  | { type: 'session:patch'; id: string; patch: Partial<Session> }
  | { type: 'session:remove'; id: string }
  | { type: 'session:active'; id: string }
  | { type: 'questions:set'; sessionId: string; questions: Question[] }
  | { type: 'question:patch'; sessionId: string; id: string; patch: Partial<Question> }
  | { type: 'question:append'; sessionId: string; id: string; chunk: string }
  | { type: 'question:add'; sessionId: string; question: Question }
  | { type: 'question:delete'; sessionId: string; ids: string[] }
  | { type: 'question:undoDelete' }
  | { type: 'question:replace'; sessionId: string; id: string; questions: Question[] }
  | { type: 'question:reorder'; sessionId: string; from: number; to: number }
  | { type: 'questions:selectAll'; sessionId: string; selected: boolean; ids?: string[] }
  | { type: 'questions:setSelected'; sessionId: string; ids: string[]; selected: boolean }
  | { type: 'parse'; parse: ParseState | null }
  | { type: 'extracting'; value: boolean }
  | { type: 'extension'; info: ExtensionInfo }
  | { type: 'grouping:set'; undo: GroupingUndo | null }
  | { type: 'grouping:undo' }

const now = () => new Date().toISOString()

export function createSession(name: string, instructions: InstructionConfig = DEFAULT_INSTRUCTIONS): Session {
  return {
    id: crypto.randomUUID(),
    name,
    createdAt: now(),
    updatedAt: now(),
    questions: [],
    instructions: { ...instructions },
    running: false,
  }
}

function withSession(state: AppState, id: string, update: (session: Session) => Session): AppState {
  let changed = false
  const sessions = state.sessions.map((session) => {
    if (session.id !== id) return session
    changed = true
    return { ...update(session), updatedAt: now() }
  })
  return changed ? { ...state, sessions } : state
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'hydrate':
      return { ...state, ready: true, sessions: action.sessions, activeId: action.activeId, settings: action.settings }
    case 'view':
      return { ...state, view: action.view }
    case 'toast':
      return { ...state, toasts: [...state.toasts.slice(-3), action.toast] }
    case 'dismiss':
      return { ...state, toasts: state.toasts.filter((t) => t.id !== action.id) }
    case 'settings':
      return { ...state, settings: action.settings }
    case 'session:add': {
      const sessions = [action.session, ...state.sessions]
      return {
        ...state,
        sessions,
        activeId: action.activate === false ? state.activeId : action.session.id,
      }
    }
    case 'session:patch':
      return withSession(state, action.id, (session) => ({ ...session, ...action.patch }))
    case 'session:remove': {
      const sessions = state.sessions.filter((s) => s.id !== action.id)
      const nextActive =
        state.activeId === action.id ? sessions[0]?.id ?? null : state.activeId
      return { ...state, sessions, activeId: nextActive, view: 'upload' }
    }
    case 'session:active':
      return { ...state, activeId: action.id, view: 'upload', lastDelete: null }
    case 'questions:set':
      return withSession(state, action.sessionId, (session) =>
        pruneSessionPointers({
          ...session,
          questions: action.questions,
          activeQuestionId: action.questions[0]?.id,
        }),
      )
    case 'question:patch':
      return withSession(state, action.sessionId, (session) => ({
        ...session,
        questions: session.questions.map((q) =>
          q.id === action.id ? { ...q, ...action.patch, updatedAt: now() } : q,
        ),
      }))
    case 'question:append':
      return withSession(state, action.sessionId, (session) => ({
        ...session,
        questions: session.questions.map((q) =>
          q.id === action.id ? { ...q, answer: q.answer + action.chunk, updatedAt: now() } : q,
        ),
      }))
    case 'question:add':
      return withSession(state, action.sessionId, (session) => ({
        ...session,
        questions: [...session.questions, action.question],
        activeQuestionId: session.activeQuestionId ?? action.question.id,
      }))
    case 'question:delete': {
      let undo: DeleteUndo | null = null
      const next = withSession(state, action.sessionId, (session) => {
        const result = removeQuestionsFromSession(session, action.ids)
        undo = result.undo
        return result.session
      })
      return undo ? { ...next, lastDelete: undo } : next
    }
    case 'question:undoDelete': {
      const undo = state.lastDelete
      if (!undo) return state
      const session = state.sessions.find((item) => item.id === undo.sessionId)
      if (!session) return { ...state, lastDelete: null }
      const restored = restoreDeletedQuestions(session, undo)
      return {
        ...state,
        sessions: state.sessions.map((item) =>
          item.id === restored.id ? { ...restored, updatedAt: now() } : item,
        ),
        lastDelete: null,
      }
    }
    case 'question:replace':
      return withSession(state, action.sessionId, (session) => {
        const index = session.questions.findIndex((q) => q.id === action.id)
        if (index === -1) return session
        const questions = [...session.questions]
        questions.splice(index, 1, ...action.questions)
        return pruneSessionPointers({ ...session, questions, activeQuestionId: action.questions[0]?.id })
      })
    case 'question:reorder':
      return withSession(state, action.sessionId, (session) => {
        if (
          action.from === action.to ||
          action.from < 0 ||
          action.to < 0 ||
          action.from >= session.questions.length ||
          action.to >= session.questions.length
        ) {
          return session
        }
        const questions = [...session.questions]
        const [moved] = questions.splice(action.from, 1)
        questions.splice(action.to, 0, moved)
        return { ...session, questions }
      })
    case 'questions:selectAll': {
      const ids = action.ids ? new Set(action.ids) : null
      return withSession(state, action.sessionId, (session) => ({
        ...session,
        questions: session.questions.map((q) =>
          !ids || ids.has(q.id) ? { ...q, selected: action.selected } : q,
        ),
      }))
    }
    case 'questions:setSelected': {
      const ids = new Set(action.ids)
      return withSession(state, action.sessionId, (session) => ({
        ...session,
        questions: session.questions.map((q) =>
          ids.has(q.id) ? { ...q, selected: action.selected } : q,
        ),
      }))
    }
    case 'parse':
      return { ...state, parse: action.parse }
    case 'extracting':
      return { ...state, extracting: action.value }
    case 'extension':
      return { ...state, extension: action.info }
    case 'grouping:set':
      return { ...state, lastGrouping: action.undo }
    case 'grouping:undo': {
      const undo = state.lastGrouping
      if (!undo) return state
      const session = state.sessions.find((item) => item.id === undo.sessionId)
      if (!session) return { ...state, lastGrouping: null }
      const previous = new Map(undo.questions.map((item) => [item.id, item.groupId]))
      return {
        ...state,
        lastGrouping: null,
        sessions: state.sessions.map((item) =>
          item.id !== undo.sessionId
            ? item
            : {
                ...item,
                groups: undo.groups.map((group) => ({
                  ...group,
                  ...(group.chapter ? { chapter: { ...group.chapter } } : {}),
                })),
                questions: item.questions.map((question) => {
                  if (!previous.has(question.id)) return question
                  const groupId = previous.get(question.id)
                  if (groupId === question.groupId) return question
                  return { ...question, groupId }
                }),
                updatedAt: now(),
              },
        ),
      }
    }
    default:
      return state
  }
}

function toQuestions(extracted: ExtractedQuestion[]): Question[] {
  return extracted.map((item) => ({
    id: crypto.randomUUID(),
    text: item.text,
    number: item.number,
    page: item.page,
    marks: item.marks,
    status: 'pending' as QuestionStatus,
    selected: true,
    answer: '',
    confidence: item.confidence,
    needsReview: item.needsReview,
    reviewReason: item.reviewReason,
    subCount: item.subCount,
  }))
}

export interface AppContextValue {
  state: AppState
  session: Session | null
  progress: ReturnType<typeof queueProgress>
  queue: Question[]
  activeQuestion: Question | null
  setView: (view: ViewId) => void
  toast: (kind: Toast['kind'], message: string, action?: Toast['action']) => void
  dismissToast: (id: string) => void
  updateSettings: (patch: Partial<AppSettings>) => void
  newSession: (name?: string) => void
  renameSession: (id: string, name: string) => void
  duplicateSession: (id: string) => void
  deleteSession: (id: string) => Promise<void>
  selectSession: (id: string) => void
  importDocument: (file: File) => Promise<void>
  importText: (text: string, name?: string) => Promise<void>
  reExtract: () => void
  updateQuestion: (id: string, patch: Partial<Question>) => void
  addQuestion: (text: string, index?: number) => void
  deleteQuestion: (id: string) => void
  /** Deletes only the given stable question IDs. */
  deleteSelected: (ids: string[]) => void
  /** Restores the questions removed by the last deletion. */
  undoDelete: () => void
  toggleSelect: (id: string) => void
  selectAll: (selected: boolean, ids?: string[]) => void
  setSelected: (ids: string[], selected: boolean) => void
  reorderQuestions: (from: number, to: number) => void
  splitQuestion: (id: string, parts: string[]) => void
  mergeWithNext: (id: string) => void
  detectDuplicates: () => void
  removeDuplicates: () => void
  setInstructions: (patch: Partial<InstructionConfig>) => void
  setActiveQuestion: (id: string) => void
  setAnswer: (id: string, answer: string) => void
  markCompleted: (id: string) => void
  completeAndNext: () => void
  fillCurrent: () => void
  refreshExtension: () => void
  startQueue: () => void
  startAutoQueue: (options?: { chapters?: 'all' | 'resume' | string[] }) => void
  /** Starts every assigned chapter in chapter order. */
  startAllChapters: () => void
  /** Starts automation for one chapter group only. */
  startChapterAutomation: (groupId: string) => void
  /** Clears failed/interrupted rows of one chapter and starts it again. */
  retryChapter: (groupId: string) => Promise<void>
  pauseQueue: () => void
  stopQueue: () => void
  skipQuestion: () => void
  retryQuestion: (id: string) => void
  restartQueue: () => void
  nextQuestion: () => void
  previousQuestion: () => void
  resetStatuses: (clearAnswers: boolean) => void
  resetInterruptedQuestions: () => Promise<void>
  resolveQuestion: (id: string, action: ResolutionAction) => void
  clearReview: (id: string) => void
  groups: QuestionGroup[]
  promptBlocks: PromptBlock[]
  addPromptBlock: (afterId: string | null) => void
  updatePromptBlock: (id: string, text: string) => void
  deletePromptBlock: (id: string) => void
  movePromptBlock: (id: string, direction: -1 | 1) => void
  createGroup: (ids: string[]) => void
  /** Search shortcut: start a new group with one question and an automatic name. */
  createGroupWithQuestion: (questionId: string) => void
  /** Search shortcut: put one question in an existing group, moving it if needed. */
  addQuestionToGroup: (questionId: string, groupId: string) => void
  updateGroup: (id: string, patch: Partial<QuestionGroup>) => void
  deleteGroup: (id: string) => void
  removeFromGroup: (ids: string[]) => void
  setPromptFor: (ids: string[], prompt: string) => void
  setFormatFor: (ids: string[], format?: AnswerFormat) => void
  setReviewFor: (ids: string[], needsReview: boolean) => void
  isRunning: () => boolean
  /** Builds a preview plan for organization instructions without applying it. */
  previewInstructions: (text: string) => InstructionPlan
  /** Applies organization instructions and keeps one undo snapshot. */
  applyInstructions: (text: string) => InstructionPlan
  /** Restores the groups and memberships before the last instruction plan. */
  undoGrouping: () => void
  /** Creates, edits or removes a chapter on a group. Null removes the chapter link. */
  setGroupChapter: (groupId: string, patch: Partial<GroupChapter> | null) => void
  /** Removes the chapter link but keeps the group, questions, answers and notes. */
  removeChapterLink: (groupId: string) => void
  /** Creates one ThoughtFlow chapter node for this group and links it. */
  createThoughtFlowChapter: (groupId: string) => Promise<{ ok: boolean; nodeId?: string | number; error?: string }>
  /** Links an existing ThoughtFlow node as this group's chapter. */
  linkThoughtFlowChapter: (groupId: string, node: { id: string | number; title?: string }) => Promise<{ ok: boolean; nodeId?: string | number; error?: string }>
  /** Lists ThoughtFlow nodes that can be linked as a chapter. */
  listThoughtFlowChapters: () => Promise<{ ok: boolean; nodes: ThoughtFlowChapterNode[]; error?: string }>
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => ({
    ready: false,
    sessions: [],
    activeId: null,
    view: 'upload',
    settings: loadSettings(),
    toasts: [],
    parse: null,
    extracting: false,
    extension: { connection: 'checking', chatGptOpen: false, chatGptReady: false },
    lastDelete: null,
    lastGrouping: null,
  }))

  const mirror = useRef(state)
  const fillInFlight = useRef(false)
  const fillEpoch = useRef(0)
  const autoRun = useRef<{sessionId:string;paused:boolean;stopped:boolean} | null>(null)
  const dispatch = useCallback((action: Action) => {
    const next = reducer(mirror.current, action)
    mirror.current = next
    setState(next)
  }, [])

  const toast = useCallback(
    (kind: Toast['kind'], message: string, action?: Toast['action']) => {
      // A stopped run can report the same failure more than once. Keep one copy
      // so the user is not asked to read the same notice again.
      const last = mirror.current.toasts[mirror.current.toasts.length - 1]
      if (last && last.kind === kind && last.message === message && last.action?.id === action?.id) return
      dispatch({ type: 'toast', toast: { id: crypto.randomUUID(), kind, message, ...(action ? { action } : {}) } })
    },
    [dispatch],
  )

  const currentSession = useCallback(
    () => mirror.current.sessions.find((s) => s.id === mirror.current.activeId) ?? null,
    [],
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const settings = { ...DEFAULT_SETTINGS, ...loadSettings() }
      applyTheme(settings.theme)
      applyFontScale(settings.fontScale)
      let sessions: Session[] = []
      try {
        sessions = await loadSessions()
      } catch {
        sessions = []
      }
      sessions = sessions.map((session) => pruneSessionPointers({
        ...session,
        running: false,
        autoMode: false,
        autoPendingId: undefined,
        // A chapter run interrupted by reload shows as paused and can be resumed.
        ...(session.chapterRun
          ? {
              chapterRun: {
                ...session.chapterRun,
                status: session.chapterRun.status === 'running' ? 'paused' as const : session.chapterRun.status,
                chapters: session.chapterRun.chapters.map((chapter) =>
                  chapter.status === 'running' ? { ...chapter, status: 'paused' as const } : chapter,
                ),
              },
            }
          : {}),
        // A tracked turn is kept for reconciliation, but it is shown as Paused so
        // the row never says Processing while no run is active. A legacy turn
        // without tracking stays failed, because a resend could duplicate an answer.
        questions: session.questions.map((q) => {
          if (q.status !== 'processing' && q.id !== session.autoPendingId) return q
          if (q.auto?.token) return {
            ...q, status: 'paused' as QuestionStatus,
            error: 'Turn interrupted by a page reload. Auto Start will reconcile it; check ChatGPT if the answer is uncertain.',
          }
          if (q.id === session.autoPendingId) return { ...q, status: 'failed' as QuestionStatus, error: 'Automatic turn interrupted by reload; check ChatGPT before retrying.' }
          return { ...q, status: 'pending' as QuestionStatus }
        }),
      }))
      if (cancelled) return
      // Start on a blank workspace. Saved documents remain accessible in History.
      // Reuse an untouched default session rather than adding one on every reload.
      let startup = sessions.find((s) =>
        (s.name === 'New session' || s.name === 'First session') &&
        !s.doc && s.questions.length === 0 && !s.activeQuestionId && !s.filledQuestionId &&
        Object.keys(DEFAULT_INSTRUCTIONS).every((key) =>
          s.instructions[key as keyof InstructionConfig] === DEFAULT_INSTRUCTIONS[key as keyof InstructionConfig]),
      )
      if (!startup) {
        startup = createSession(sessions.length ? 'New session' : 'First session')
        sessions = [startup, ...sessions]
      }
      dispatch({
        type: 'hydrate',
        sessions,
        activeId: startup.id,
        settings,
      })
    })()
    return () => {
      cancelled = true
    }
  }, [dispatch])

  useEffect(() => {
    if (!state.ready) return
    applyTheme(state.settings.theme)
    applyFontScale(state.settings.fontScale)
    saveSettings(state.settings)
    const timer = setTimeout(() => {
      saveSessions(state.sessions).catch(() => undefined)
    }, 450)
    return () => clearTimeout(timer)
  }, [state.sessions, state.settings, state.ready])

  const session = useMemo(
    () => state.sessions.find((s) => s.id === state.activeId) ?? null,
    [state.sessions, state.activeId],
  )
  const queue = useMemo(() => (session ? selectedQuestions(session.questions) : []), [session])
  const progress = useMemo(() => queueProgress(session?.questions ?? []), [session?.questions])
  const groups = useMemo(() => session?.groups ?? [], [session])
  const promptBlocks = useMemo(() => session?.promptBlocks ?? [], [session])
  const activeQuestion = useMemo(
    () => session?.questions.find((q) => q.id === session.activeQuestionId) ?? queue[0] ?? null,
    [session, queue],
  )

  const patchSession = useCallback(
    (patch: Partial<Session>, id?: string) => {
      const sessionId = id ?? mirror.current.activeId
      if (!sessionId) return
      dispatch({ type: 'session:patch', id: sessionId, patch })
    },
    [dispatch],
  )

  const setView = useCallback((view: ViewId) => dispatch({ type: 'view', view }), [dispatch])
  const dismissToast = useCallback((id: string) => dispatch({ type: 'dismiss', id }), [dispatch])

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const settings = { ...mirror.current.settings, ...patch }
      dispatch({ type: 'settings', settings })
    },
    [dispatch],
  )

  const newSession = useCallback(
    (name?: string) => {
      const count = mirror.current.sessions.length + 1
      const created = createSession(name?.trim() || `Session ${count}`)
      dispatch({ type: 'session:add', session: created })
      dispatch({ type: 'view', view: 'upload' })
    },
    [dispatch],
  )

  const renameSession = useCallback(
    (id: string, name: string) => {
      const clean = name.trim()
      if (clean) dispatch({ type: 'session:patch', id, patch: { name: clean } })
    },
    [dispatch],
  )

  const duplicateSession = useCallback(
    (id: string) => {
      const source = mirror.current.sessions.find((s) => s.id === id)
      if (!source) return
      const copy: Session = {
        ...structuredClone(source),
        id: crypto.randomUUID(),
        name: `${source.name} copy`,
        createdAt: now(),
        updatedAt: now(),
        running: false,
        questions: source.questions.map((q) => {
          const status = q.status === 'processing' ? 'pending' : q.status
          return { ...structuredClone(q), id: crypto.randomUUID(), status }
        }),
      }
      copy.activeQuestionId = copy.questions[0]?.id
      dispatch({ type: 'session:add', session: copy })
    },
    [dispatch],
  )

  const deleteSession = useCallback(
    async (id: string) => {
      await deleteSessionRow(id).catch(() => undefined)
      dispatch({ type: 'session:remove', id })
    },
    [dispatch],
  )

  const selectSession = useCallback(
    (id: string) => {
      if (id === mirror.current.activeId) return
      const active = Boolean(
        mirror.current.sessions.find((s) => s.id === mirror.current.activeId)?.running,
      )
      if (active) {
        toast('error', 'Pause or stop the queue before switching sessions.')
        return
      }
      dispatch({ type: 'session:active', id })
    },
    [dispatch, toast],
  )

  const applyImport = useCallback(
    (doc: DocInfo, questions: Question[], warnings: string[]) => {
      const sessionId = mirror.current.activeId
      if (!sessionId) return
      dispatch({
        type: 'session:patch',
        id: sessionId,
        patch: {
          doc,
          questions,
          activeQuestionId: questions[0]?.id,
          running: false,
        },
      })
      dispatch({ type: 'view', view: 'questions' })
      if (questions.length === 0) {
        toast(
          'info',
          'No questions were detected. Add them manually or try a cleaner copy of the document.',
        )
      } else {
        toast('success', `${questions.length} questions extracted from ${doc.name}.`)
      }
      warnings.slice(0, 2).forEach((warning) => toast('info', warning))
    },
    [dispatch, toast],
  )

  const importDocument = useCallback(
    async (file: File) => {
      const sessionId = mirror.current.activeId
      if (!sessionId) return
      dispatch({
        type: 'parse',
        parse: {
          busy: true,
          fileName: file.name,
          progress: { stage: 'reading', page: 0, total: 0, message: 'Opening document' },
        },
      })
      try {
        const result = await parseFile(file, {
          ocrLang: mirror.current.settings.ocrLang,
          onProgress: (progress) =>
            dispatch({ type: 'parse', parse: { busy: true, fileName: file.name, progress } }),
        })
        if (!result.pages.length) {
          throw new Error('No readable text was found. The file may be empty or image-only.')
        }
        dispatch({ type: 'extracting', value: true })
        const questions = toQuestions(extractQuestionsSmart(result.pages))
        const doc: DocInfo = {
          name: file.name,
          kind: result.kind,
          size: file.size,
          pages: result.pageCount,
          usedOcr: result.usedOcr,
          addedAt: now(),
          pageTexts: result.pages,
          hasOriginal: result.kind === 'pdf',
        }
        if (result.kind === 'pdf') await saveFile(sessionId, file).catch(() => undefined)
        applyImport(doc, questions, result.warnings)
      } catch (error) {
        toast('error', (error as Error).message || 'The document could not be processed.')
      } finally {
        dispatch({ type: 'parse', parse: null })
        dispatch({ type: 'extracting', value: false })
      }
    },
    [applyImport, dispatch, toast],
  )

  const importText = useCallback(
    async (text: string, name = 'Pasted text') => {
      const sessionId = mirror.current.activeId
      if (!sessionId) return
      if (!text.trim()) {
        toast('error', 'Paste some text first.')
        return
      }
      try {
        const pages = textToPages(text)
        const questions = toQuestions(extractQuestionsSmart(pages))
        const doc: DocInfo = {
          name,
          kind: 'text',
          size: new Blob([text]).size,
          addedAt: now(),
          pageTexts: pages,
        }
        applyImport(doc, questions, [])
      } catch (error) {
        toast('error', (error as Error).message || 'The text could not be processed.')
      }
    },
    [applyImport, toast],
  )

  const reExtract = useCallback(() => {
    const current = currentSession()
    if (!current?.doc?.pageTexts) {
      toast('error', 'There is no stored document text to re-extract from.')
      return
    }
    dispatch({ type: 'extracting', value: true })
    try {
      const questions = toQuestions(extractQuestionsSmart(current.doc.pageTexts))
      dispatch({ type: 'session:patch', id: current.id, patch: { questions, activeQuestionId: questions[0]?.id } })
      toast('success', `Re-extracted ${questions.length} questions.`)
    } finally {
      dispatch({ type: 'extracting', value: false })
    }
  }, [currentSession, dispatch, toast])

  const updateQuestion = useCallback(
    (id: string, patch: Partial<Question>) => {
      const current = currentSession()
      const sessionId = current?.id ?? mirror.current.activeId
      if (!sessionId) return
      let safe = patch.text !== undefined ? { ...patch, edited: true } : patch
      const question = current?.questions.find((q) => q.id === id)
      // A sentence change makes the recorded turn refer to old text. Keep the
      // token (the answer may exist) but stop tracking it as a pending send.
      if (question && question.auto?.token && patch.text !== undefined &&
          patch.text.trim() !== question.text &&
          !['completed', 'skipped'].includes(question.status)) {
        safe = {
          ...safe,
          status: 'paused',
          error: 'Question text changed after it was submitted. Check ChatGPT, then choose Answered, Skip or Retry.',
        }
      }
      dispatch({ type: 'question:patch', sessionId, id, patch: safe })
    },
    [currentSession, dispatch],
  )

  const addQuestion = useCallback(
    (text: string, index?: number) => {
      const sessionId = mirror.current.activeId
      if (!sessionId || !text.trim()) return
      const question: Question = {
        id: crypto.randomUUID(),
        text: text.trim(),
        status: 'pending',
        selected: true,
        answer: '',
        confidence: 1,
        edited: true,
      }
      if (index !== undefined) {
        const current = currentSession()
        if (current) {
          const questions = [...current.questions]
          questions.splice(index, 0, question)
          dispatch({ type: 'questions:set', sessionId, questions })
          return
        }
      }
      dispatch({ type: 'question:add', sessionId, question })
    },
    [currentSession, dispatch],
  )

  // A removed, skipped or reset question must not leave a turn record or a
  // duplicate guard in the extension. A release can only free a settled turn,
  // never a live answer.
  const releaseTurns = useCallback((sessionId: string, questions: Question[]) => {
    for (const question of questions) {
      const auto = question.auto
      if (!auto?.token) continue
      void releaseAutomaticTurn({
        runId: auto.runId, token: auto.token, sessionId, questionId: question.id,
        ...(typeof auto.tabId === 'number' ? { tabId: auto.tabId } : {}),
      })
        .then((result) => {
          if (!result.ok) console.info('[QF] queue: kept extension guard', question.id, result.error ?? '')
        })
        .catch(() => undefined)
    }
  }, [])

  const releaseDeletedTurn = useCallback(
    (sessionId: string, question: Question) => releaseTurns(sessionId, [question]),
    [releaseTurns],
  )

  const deleteQuestion = useCallback(
    (id: string) => {
      const current = currentSession()
      if (!current) return
      const question = current.questions.find((q) => q.id === id)
      if (!question) return
      dispatch({ type: 'question:delete', sessionId: current.id, ids: [id] })
      releaseDeletedTurn(current.id, question)
      toast('success', 'Deleted 1 question.', { id: 'undo-delete', label: 'Undo' })
    },
    [currentSession, dispatch, releaseDeletedTurn, toast],
  )

  const deleteSelected = useCallback(
    (ids: string[]) => {
      const current = currentSession()
      if (!current) return
      const wanted = new Set(ids)
      const removed = current.questions.filter((q) => wanted.has(q.id))
      if (!removed.length) {
        toast('info', 'No questions are selected.')
        return
      }
      const deleteIds = removed.map((q) => q.id)
      dispatch({ type: 'question:delete', sessionId: current.id, ids: deleteIds })
      removed.forEach((question) => releaseDeletedTurn(current.id, question))
      toast(
        'success',
        `Deleted ${deleteIds.length} ${deleteIds.length === 1 ? 'question' : 'questions'}.`,
        { id: 'undo-delete', label: 'Undo' },
      )
    },
    [currentSession, dispatch, releaseDeletedTurn, toast],
  )

  const undoDelete = useCallback(() => {
    if (!mirror.current.lastDelete) return
    dispatch({ type: 'question:undoDelete' })
  }, [dispatch])

  const toggleSelect = useCallback(
    (id: string) => {
      const current = currentSession()
      const question = current?.questions.find((q) => q.id === id)
      if (!current || !question) return
      dispatch({
        type: 'question:patch',
        sessionId: current.id,
        id,
        patch: { selected: !question.selected },
      })
    },
    [currentSession, dispatch],
  )

  const selectAll = useCallback(
    (selected: boolean, ids?: string[]) => {
      const sessionId = mirror.current.activeId
      if (!sessionId) return
      dispatch({ type: 'questions:selectAll', sessionId, selected, ids })
    },
    [dispatch],
  )

  const reorderQuestions = useCallback(
    (from: number, to: number) => {
      const sessionId = mirror.current.activeId
      if (!sessionId) return
      dispatch({ type: 'question:reorder', sessionId, from, to })
    },
    [dispatch],
  )

  /** One batched write for marquee selection, so a drag does not patch each row. */
  const setSelected = useCallback(
    (ids: string[], selected: boolean) => {
      const sessionId = mirror.current.activeId
      if (!sessionId || !ids.length) return
      dispatch({ type: 'questions:setSelected', sessionId, ids, selected })
    },
    [dispatch],
  )

  const addPromptBlock = useCallback(
    (afterId: string | null) => {
      const current = currentSession()
      if (!current) return
      const block: PromptBlock = { id: crypto.randomUUID(), text: '', afterId }
      patchSession({ promptBlocks: [...(current.promptBlocks ?? []), block] }, current.id)
    },
    [currentSession, patchSession],
  )

  const updatePromptBlock = useCallback(
    (id: string, text: string) => {
      const current = currentSession()
      if (!current) return
      patchSession(
        {
          promptBlocks: (current.promptBlocks ?? []).map((block) =>
            block.id === id ? { ...block, text } : block,
          ),
        },
        current.id,
      )
    },
    [currentSession, patchSession],
  )

  const deletePromptBlock = useCallback(
    (id: string) => {
      const current = currentSession()
      if (!current) return
      patchSession(
        { promptBlocks: (current.promptBlocks ?? []).filter((block) => block.id !== id) },
        current.id,
      )
    },
    [currentSession, patchSession],
  )

  /** Swaps two neighbouring blocks. Their anchor questions move with them. */
  const movePromptBlock = useCallback(
    (id: string, direction: -1 | 1) => {
      const current = currentSession()
      if (!current) return
      const ordered = orderPromptBlocks(current.questions, current.promptBlocks ?? [])
      const at = ordered.findIndex((item) => item.block.id === id)
      const target = at + direction
      if (at < 0 || target < 0 || target >= ordered.length) return
      const anchorId = (anchor: number) =>
        anchor < 0 ? null : current.questions[anchor]?.id ?? null
      const items = ordered.map((item) => item.block)
      const moved: PromptBlock = { ...items[at], afterId: anchorId(ordered[target].anchor) }
      const other: PromptBlock = { ...items[target], afterId: anchorId(ordered[at].anchor) }
      const next = items.map((item, index) =>
        index === at ? moved : index === target ? other : item,
      )
      patchSession({ promptBlocks: next }, current.id)
    },
    [currentSession, patchSession],
  )

  const splitQuestion = useCallback(
    (id: string, parts: string[]) => {
      const current = currentSession()
      const question = current?.questions.find((q) => q.id === id)
      if (!current || !question) return
      const cleaned = parts.map((p) => p.trim()).filter(Boolean)
      if (cleaned.length < 2) {
        toast('error', 'A split needs at least two non-empty parts.')
        return
      }
      dispatch({
        type: 'question:replace',
        sessionId: current.id,
        id,
        questions: cleaned.map((text, index) => ({
          id: crypto.randomUUID(),
          text,
          number: index === 0 ? question.number : undefined,
          page: question.page,
          marks: undefined,
          status: 'pending',
          selected: true,
          answer: '',
          confidence: question.confidence,
          edited: true,
        })),
      })
      releaseTurns(current.id, [question])
      toast('success', `Split into ${cleaned.length} questions.`)
    },
    [currentSession, dispatch, releaseTurns, toast],
  )

  const mergeWithNext = useCallback(
    (id: string) => {
      const current = currentSession()
      if (!current) return
      const index = current.questions.findIndex((q) => q.id === id)
      const next = current.questions[index + 1]
      if (index === -1 || !next) {
        toast('error', 'There is no next question to merge with.')
        return
      }
      const merged: Question = {
        ...current.questions[index],
        text: `${current.questions[index].text} ${next.text}`.replace(/\s+/g, ' ').trim(),
        marks: current.questions[index].marks ?? next.marks,
        answer: '',
        status: 'pending',
        edited: true,
        auto: undefined,
      }
      const questions = [...current.questions]
      questions.splice(index, 2, merged)
      dispatch({ type: 'questions:set', sessionId: current.id, questions })
      releaseTurns(current.id, [current.questions[index], next])
      toast('success', 'Questions merged.')
    },
    [currentSession, dispatch, releaseTurns, toast],
  )

  const detectDuplicates = useCallback(() => {
    const current = currentSession()
    if (!current) return
    const groups = findDuplicateGroups(current.questions.map((q) => q.text))
    if (!groups.length) {
      dispatch({
        type: 'session:patch',
        id: current.id,
        patch: { questions: current.questions.map((q) => ({ ...q, duplicateOf: undefined })) },
      })
      toast('info', 'No duplicate questions found.')
      return
    }
    const duplicateMap = new Map<string, string>()
    for (const group of groups) {
      const canonical = current.questions[group.canonicalIndex]
      for (const index of group.indexes) {
        if (index === group.canonicalIndex) continue
        duplicateMap.set(current.questions[index].id, canonical.id)
      }
    }
    dispatch({
      type: 'session:patch',
      id: current.id,
      patch: {
        questions: current.questions.map((q) => ({ ...q, duplicateOf: duplicateMap.get(q.id) })),
      },
    })
    toast('success', `${duplicateMap.size} duplicate questions flagged.`)
  }, [currentSession, dispatch, toast])

  const removeDuplicates = useCallback(() => {
    const current = currentSession()
    if (!current) return
    const ids = current.questions.filter((q) => q.duplicateOf).map((q) => q.id)
    if (!ids.length) {
      toast('info', 'Run "Find duplicates" first.')
      return
    }
    const removed = current.questions.filter((q) => ids.includes(q.id))
    dispatch({ type: 'question:delete', sessionId: current.id, ids })
    removed.forEach((question) => releaseDeletedTurn(current.id, question))
    toast('success', `Removed ${ids.length} duplicates.`)
  }, [currentSession, dispatch, releaseDeletedTurn, toast])

  const setInstructions = useCallback(
    (patch: Partial<InstructionConfig>) => {
      const current = currentSession()
      if (!current) return
      patchSession({ instructions: { ...current.instructions, ...patch } })
    },
    [currentSession, patchSession],
  )

  const setActiveQuestion = useCallback(
    (id: string) => patchSession({ activeQuestionId: id }),
    [patchSession],
  )

  const setAnswer = useCallback(
    (id: string, answer: string) => {
      const current = currentSession()
      if (!current) return
      dispatch({ type: 'question:patch', sessionId: current.id, id, patch: { answer } })
    },
    [currentSession, dispatch],
  )

  /** Fills the composer once; submission and completion still require user action. */
  const sendQuestion = useCallback(
    async (id: string, options: { force?: boolean } = {}): Promise<boolean> => {
      const current = currentSession()
      if (!current || fillInFlight.current) return false
      if (current.running && current.filledQuestionId && current.filledQuestionId !== id &&
          current.questions.some((q) => q.id === current.filledQuestionId && q.status === 'processing')) {
        toast('info', 'Confirm or pause the current question before inserting another.')
        return false
      }
      const question = current.questions.find((q) => q.id === id)
      if (!question || ['completed', 'skipped'].includes(question.status)) return false
      if (!options.force && current.filledQuestionId === id && question.status === 'processing') {
        return true
      }

      const queue = selectedQuestions(current.questions)
      const index = queue.findIndex((q) => q.id === id)
      const epoch = ++fillEpoch.current
      fillInFlight.current = true
      patchSession({ running: true, activeQuestionId: id }, current.id)
      try {
        const result = await fillWithExtension({
          questionId: question.id,
          questionText: question.text,
          prompt: promptForQuestion(current, question),
          index: index >= 0 ? index + 1 : 1,
          total: queue.length,
          force: options.force,
        })

        // Pause/stop invalidates a late acknowledgement; no auto-advance follows it.
        if (epoch !== fillEpoch.current) return false
        const latest = currentSession()
        if (latest?.id !== current.id || latest.activeQuestionId !== id ||
            !latest.questions.some((q) => q.id === id)) {
          patchSession({ running: false }, current.id)
          return false
        }
        if (!result.ok) {
          if (result.missing) {
            dispatch({
              type: 'extension',
              info: { ...mirror.current.extension, connection: 'missing', detail: result.error },
            })
          }
          throw new Error(result.error || 'unknown extension error')
        }
        dispatch({
          type: 'question:patch',
          sessionId: current.id,
          id,
          patch: { status: 'processing', error: undefined },
        })
        patchSession({ running: true, activeQuestionId: id, filledQuestionId: id }, current.id)
        if (result.duplicate) toast('info', 'This question is already in the ChatGPT composer.')
        return true
      } catch (error) {
        if (epoch !== fillEpoch.current) return false
        const detail = error instanceof Error ? error.message : String(error)
        patchSession({ running: false }, current.id)
        dispatch({ type: 'question:patch', sessionId: current.id, id,
          patch: { status: 'failed', error: detail } })
        toast('error', `Could not confirm the question was inserted: ${detail}. Check ChatGPT before retrying.`)
        return false
      } finally {
        fillInFlight.current = false
      }
    },
    [currentSession, dispatch, patchSession, toast],
  )

  const markCompleted = useCallback(
    (id: string) => {
      const current = currentSession()
      if (!current || fillInFlight.current) return
      const question = current.questions.find((q) => q.id === id)
      if (!question || ['completed', 'skipped'].includes(question.status)) return
      // During a run only the acknowledged, currently filled prompt can advance it.
      if (current.running && (current.filledQuestionId !== id || question.status !== 'processing')) return
      dispatch({
        type: 'question:patch',
        sessionId: current.id,
        id,
        patch: { status: 'completed', answeredAt: now(), error: undefined },
      })
      // A grouped submission answers every question in its group.
      for (const covered of coveredGroupIds(current, question)) {
        dispatch({
          type: 'question:patch',
          sessionId: current.id,
          id: covered,
          patch: { status: 'completed', answeredAt: now(), error: undefined },
        })
      }

      const after = currentSession()
      const nextId = after ? nextActionableId(after.questions, id) : undefined
      if (nextId && nextId !== id) {
        patchSession({ activeQuestionId: nextId })
        if (current.running) void sendQuestion(nextId)
      } else {
        patchSession({ running: false })
        const remaining = (after ?? current).questions.some(
          (q) => q.selected && q.id !== id && !['completed', 'skipped'].includes(q.status),
        )
        if (remaining) toast('info', 'Earlier questions remain. Press Start to continue.')
        else toast('success', 'All selected questions are completed or skipped.')
      }
    },
    [currentSession, dispatch, patchSession, sendQuestion, toast],
  )

  /** Confirms the active question and moves the queue on. */
  const completeAndNext = useCallback(() => {
    const current = currentSession()
    if (!current) return
    const id = current.activeQuestionId ?? selectedQuestions(current.questions)[0]?.id
    if (!id) {
      toast('info', 'There is no question to confirm.')
      return
    }
    markCompleted(id)
  }, [currentSession, markCompleted, toast])

  const fillCurrent = useCallback(() => {
    const current = currentSession()
    if (!current) return
    const id =
      current.activeQuestionId ?? selectedQuestions(current.questions)[0]?.id
    if (!id) {
      toast('info', 'Select a question first.')
      return
    }
    void sendQuestion(id, { force: true })
  }, [currentSession, sendQuestion, toast])

  const startQueue = useCallback(() => {
    const current = currentSession()
    if (!current) return
    const queue = selectedQuestions(current.questions)
    if (!queue.length) {
      toast('error', 'Select at least one question first.')
      return
    }
    if (!mirror.current.extension || mirror.current.extension.connection === 'missing') {
      toast(
        'error',
        'The StudyFlow extension is not installed. Download StudyFlow.zip from this page, load the StudyFlow folder once, then reload this page.',
      )
      return
    }
    const active = current.questions.find((q) => q.id === current.activeQuestionId)
    const reusable = Boolean(
      active && active.selected && !['completed', 'skipped'].includes(active.status),
    )
    if (current.running || fillInFlight.current) return
    const targetId = reusable && active ? active.id : firstActionableId(current.questions)
    if (!targetId) {
      toast('info', 'All selected questions are already completed or skipped. Restart explicitly to repeat them.')
      return
    }
    void sendQuestion(targetId, { force: true })
  }, [currentSession, sendQuestion, toast])

  /**
   * Reconciles questions left open by an earlier run. Tracking metadata decides:
   * a question with a token may already be answered, so it is never resent blind.
   * An unknown turn pauses only its own question: completed work is kept, and the
   * user resolves the doubt with Answered, Skip or Retry. Returns null when the
   * queue may continue, or a message that stops the run.
   */
  const reconcileAutomatic = useCallback(async (sessionId: string, runId: string): Promise<string | null> => {
    const current = mirror.current.sessions.find((s) => s.id === sessionId)
    if (!current) return 'The session is no longer open.'
    const open = current.questions.filter(
      (q) => q.selected && !['completed', 'skipped'].includes(q.status),
    )
    const unresolved: string[] = []
    for (const question of open) {
      const auto = question.auto
      if (!auto?.token) {
        // No submission was ever recorded, so this question is safe to queue again.
        if (question.status !== 'pending') {
          console.info('[QF] queue: no submission record, question back to pending', question.id)
          dispatch({ type: 'question:patch', sessionId, id: question.id,
            patch: { status: 'pending', error: undefined, auto: undefined } })
        }
        continue
      }
      // Use the approved run id, not the old stored one: the extension binds the
      // single Auto Start click to the id of the first status or submit call.
      const readTurn = () => readAutomaticTurn({
        runId, token: auto.token, sessionId, questionId: question.id,
        ...(typeof auto.tabId === 'number' ? { tabId: auto.tabId } : {}),
      })
      let result = await readTurn()
      console.info('[QF] queue: reconciling recorded turn', question.id, result.state ?? 'unknown', result.error ?? '')
      if (result.ok && result.state === 'completed') {
        console.info('[QF] queue: earlier answer was finished, marking completed', question.id)
        dispatch({ type: 'question:patch', sessionId, id: question.id,
          patch: { status: 'completed', answeredAt: now(), error: undefined, auto: undefined } })
        continue
      }
      if (result.ok && (result.state === 'waiting' || result.state === 'generating')) {
        // A reload can interrupt the poll loop while the answer still streams.
        // Keep checking for a bounded time instead of failing the whole queue.
        const until = Date.now() + 30000
        while (result.ok && (result.state === 'waiting' || result.state === 'generating') && Date.now() < until) {
          await new Promise((resolve) => window.setTimeout(resolve, 1500))
          result = await readTurn()
          console.info('[QF] queue: reconcile still waiting', question.id, result.state ?? 'unknown')
        }
        if (result.ok && result.state === 'completed') {
          dispatch({ type: 'question:patch', sessionId, id: question.id,
            patch: { status: 'completed', answeredAt: now(), error: undefined, auto: undefined } })
          continue
        }
        return 'The earlier answer is still generating in ChatGPT. Wait for it to finish, then press Auto Start again.'
      }
      if (result.error === 'turn-not-submitted-check-chat') {
        // The recorded attempt never left the page, so a resend is safe.
        console.info('[QF] queue: recorded attempt was never sent, question back to pending', question.id)
        dispatch({ type: 'question:patch', sessionId, id: question.id,
          patch: { status: 'pending', error: undefined, auto: undefined } })
        continue
      }
      // The extension no longer holds this turn, so its outcome is unknown. Keep
      // the token (never resend blind), pause only this question, and let the
      // queue continue with the questions that are clearly pending.
      unresolved.push(question.id)
      const explanation = result.error
        ? `Outcome unknown: ${automaticErrorText(result.error)}`
        : 'Outcome unknown: the extension no longer holds this turn. Check ChatGPT, then choose Answered, Skip or Retry.'
      console.info('[QF] queue: question needs confirmation', question.id, result.error ?? '')
      dispatch({ type: 'question:patch', sessionId, id: question.id,
        patch: { status: 'paused', error: explanation } })
    }
    if (unresolved.length) {
      toast('info', `${unresolved.length} interrupted question(s) are paused with a yellow check row. The other questions continue; use Answered, Skip or Retry on each paused one.`)
    }
    return null
  }, [dispatch, toast])

  /**
   * Saves one completed automatic answer into the ThoughtFlow chapter note.
   * Called only when the user enabled "Save answers to ThoughtFlow". The note
   * is created once per chapter and every later answer is appended inside it.
   */
  const saveAnswerToThoughtFlow = useCallback(async (args: {
    sessionId: string
    questionId: string
    runId: string
    token: string
    tabId?: number
  }): Promise<{ ok: boolean; reason?: string }> => {
    const current = mirror.current.sessions.find((s) => s.id === args.sessionId)
    const question = current?.questions.find((q) => q.id === args.questionId)
    if (!current || !question) return { ok: false, reason: 'question-no-longer-open' }
    const notes = await fetchNotesStatus()
    if (!notes.ok) {
      return {
        ok: false,
        reason: notes.error === 'no-thoughtflow-tab'
          ? 'ThoughtFlow tab is not open'
          : 'StudyFlow note bridge is not ready',
      }
    }
    const answer = await readTurnAnswer({
      runId: args.runId, token: args.token, sessionId: args.sessionId, questionId: args.questionId,
      ...(typeof args.tabId === 'number' ? { tabId: args.tabId } : {}),
    })
    if (!answer.ok || typeof answer.text !== 'string' || !answer.text.trim()) {
      return { ok: false, reason: answer.error || 'answer-not-available' }
    }
    // Keep the answer in QuestionFlow as well.
    dispatch({ type: 'question:patch', sessionId: args.sessionId, id: args.questionId, patch: { answer: answer.text } })
    const latest = mirror.current.sessions.find((s) => s.id === args.sessionId)
    const latestQuestion = latest?.questions.find((q) => q.id === args.questionId)
    if (!latest || !latestQuestion) return { ok: false, reason: 'question-no-longer-open' }
    // Each chapter gets exactly one note; an existing note is left in place.
    const ensured = await ensureChapterNote(buildEnsureChapterPayload(latest, latestQuestion))
    if (!ensured.ok) return { ok: false, reason: ensured.reason || ensured.error || 'chapter-note-failed' }
    const delivered = await deliverChapterEntry(buildChapterDeliveryPayload({
      session: latest,
      question: latestQuestion,
      answerText: answer.text,
      ...(answer.html ? { answerHtml: answer.html } : {}),
      mode: 'auto',
    }))
    if (!delivered.ok) return { ok: false, reason: delivered.reason || delivered.error || 'note-append-failed' }
    return { ok: true }
  }, [dispatch])

  // One explicit Auto Start approves the selected prompts as they exist now.
  // Reply text is read only when the StudyFlow notes option is ON.
  const startAutoQueue = useCallback((options?: { chapters?: 'all' | 'resume' | string[] }) => {
    const current = currentSession()
    if (!current) return
    const existing = autoRun.current
    if (existing) {
      if (existing.sessionId === current.id && existing.paused && !existing.stopped) {
        existing.paused = false
        const resumed = current.chapterRun && current.chapterRun.status !== 'completed'
          ? { ...current.chapterRun, status: 'running' as const, updatedAt: now() }
          : undefined
        patchSession({ running: true, ...(resumed ? { chapterRun: resumed } : {}) }, current.id)
      }
      return
    }
    if (current.running || fillInFlight.current) return
    const chapterRequest = options?.chapters
    const chapterMode = chapterRequest !== undefined
    let chapterRun: ChapterRunState | undefined
    if (chapterMode) {
      if (chapterRequest === 'resume' && current.chapterRun) {
        const groupIdsNow = new Set(current.questions.map((q) => q.groupId).filter(Boolean))
        const chapters = current.chapterRun.chapters
          .filter((item) => groupIdsNow.has(item.groupId))
          .map((item) => ({
            ...item,
            questionIds: item.questionIds.filter((id) => current.questions.some((q) => q.id === id)),
          }))
          .filter((item) => item.questionIds.length > 0)
        if (chapters.some((item) => item.status !== 'completed')) {
          chapterRun = {
            ...current.chapterRun,
            status: 'running',
            updatedAt: now(),
            chapters: chapters.map((chapter) =>
              chapter.status === 'completed' || chapter.status === 'pending'
                ? chapter
                : { ...chapter, status: 'pending' as const },
            ),
          }
        }
      }
      if (!chapterRun) {
        const groupIds = Array.isArray(chapterRequest) ? chapterRequest : undefined
        const built = buildChapterRun(current, groupIds)
        if (!built) {
          toast('info', groupIds?.length ? 'No pending questions in this chapter.' : 'Assign at least one chapter to a group first.')
          return
        }
        chapterRun = built
      }
    } else {
      const selected = selectedQuestions(current.questions).filter(q => !['completed','skipped'].includes(q.status))
      if (!selected.length) { toast('info','No pending questions.'); return }
    }
    if (mirror.current.extension.connection !== 'connected') {
      // Probe once more before giving up: the page may have opened before the
      // extension bridge finished loading. No prompt is sent without a click.
      void fetchExtensionStatus().then((info) => {
        dispatch({ type: 'extension', info })
        toast(
          info.connection === 'connected' ? 'success' : 'error',
          info.connection === 'connected'
            ? 'StudyFlow connected. Press Auto Start again to start the queue.'
            : 'StudyFlow is not connected yet. Load StudyFlow in the browser, reload this page, then press Auto Start again.',
        )
      })
      return
    }
    const singleMode = chapterMode
    if (chapterRun) patchSession({ chapterRun }, current.id)
    const run = {sessionId:current.id,paused:false,stopped:false,single:singleMode}
    const runId = crypto.randomUUID()
    const sleep = (ms:number) => new Promise<void>(resolve => window.setTimeout(resolve,ms))
    // A fresh chat can take a moment to show its editor. A bounded readiness
    // retry covers that without resending an unconfirmed prompt: the extension
    // has not created a turn while it reports a missing composer.
    const submitWhenReady = async (payload: Parameters<typeof submitAutomaticTurn>[0]) => {
      let attempt = await submitAutomaticTurn(payload)
      for (let retry = 0; retry < 5 && !attempt.ok &&
          /^(composer-not-found|composer-not-ready)$/.test(attempt.error || ''); retry++) {
        console.info('[QF] queue: ChatGPT composer is not ready, waiting for the page', payload.questionId, retry + 1)
        await sleep(2000)
        while (run.paused && !run.stopped && currentSession()?.id === run.sessionId) await sleep(250)
        // A readiness failure is known to be before any submission. Do not
        // retry if the user stopped the run, switched sessions or edited it.
        if (run.stopped || currentSession()?.id !== run.sessionId) return attempt
        const current = currentSession()
        const question = current?.questions.find(q => q.id === payload.questionId)
        if (!current || !question || (!singleMode && !question.selected) || question.status !== 'processing' ||
            promptForQuestion(current, question, singleMode) !== payload.prompt) return attempt
        attempt = await submitAutomaticTurn(payload)
      }
      return attempt
    }
    autoRun.current = run
    fillInFlight.current = true
    patchSession({running:true,autoMode:true,autoPendingId:undefined},current.id)
    void (async () => {
      let tabId: number | undefined
      let pendingId: string | undefined
      // True when the loop already recorded the reason for this question.
      let marked = false
      let stage = 'start'
      let runFailed = false
      let runError = ''
      try {
        // Reconcile before the first send so a finished answer is not resent.
        stage = 'reconcile'
        const blocked = await reconcileAutomatic(run.sessionId, runId)
        if (blocked) throw new Error(blocked)
        const open = currentSession()
        // Catch up chapters whose questions were finished by hand between runs.
        if (chapterMode && chapterRun && open) {
          let changed = false
          const chapters = chapterRun.chapters.map((chapter) => {
            const isDone = (id: string) => {
              const question = open.questions.find((item) => item.id === id)
              return !question || question.status === 'completed' || question.status === 'skipped'
            }
            const saved = chapter.questionIds.filter(isDone).length
            const complete = chapter.questionIds.every(isDone)
            if ((complete && chapter.status !== 'completed') || saved !== chapter.saved) {
              changed = true
              return {
                ...chapter,
                saved,
                status: complete ? 'completed' as const : chapter.status === 'completed' ? 'pending' as const : chapter.status,
                error: complete ? undefined : chapter.error,
              }
            }
            return chapter
          })
          if (changed) {
            const nextIndex = chapters.findIndex((chapter) => chapter.status !== 'completed')
            chapterRun = {
              ...chapterRun,
              chapters,
              currentChapter: nextIndex < 0 ? chapters.length : Math.max(0, nextIndex),
              updatedAt: now(),
            }
            patchSession({ chapterRun }, run.sessionId)
          }
        }
        // A question flagged for review is never sent by the automatic queue.
        // The user clears the amber warning first, so a link, header or OCR
        // fragment cannot become a prompt on its own.
        let held: Question[] = []
        let planned: Array<{ id: string; prompt: string }> = []
        if (chapterMode && chapterRun && open) {
          // Chapter mode sends each question on its own, in chapter order.
          for (const chapter of chapterRun.chapters) {
            if (chapter.status === 'completed') continue
            for (const id of chapter.questionIds) {
              const q = open.questions.find((item) => item.id === id)
              if (!q) continue
              if (q.needsReview) { if (q.status === 'pending') held.push(q); continue }
              if (q.status !== 'pending') continue
              planned.push({ id, prompt: promptForQuestion(open, q, true) })
            }
          }
        } else {
          // Only clearly pending questions are sent. A paused or failed question
          // stays out of the run until the user resolves it.
          const openQueue = open ? selectedQuestions(open.questions) : []
          held = openQueue.filter(q => q.status === 'pending' && q.needsReview)
          // A group is sent once, through its leader. Its other questions are covered
          // by the same answer and are not planned again.
          planned = openQueue
            .filter(q => q.status === 'pending' && !q.needsReview && !(open && isGroupFollower(open, q)))
            .map(q => ({id:q.id,prompt:open ? promptForQuestion(open, q) : buildQuestionPrompt(q,current.instructions)}))
        }
        if (held.length) toast('info',`${held.length} question(s) are held for review and stay out of this run. Clear their amber warning on the Questions page when they are ready.`)
        if (!planned.length) {
          if (chapterMode && chapterRun && open) {
            const unfinished = chapterRun.chapters.some((chapter) =>
              chapter.status !== 'completed' &&
              chapter.questionIds.some((id) => {
                const q = open.questions.find((item) => item.id === id)
                return Boolean(q && q.status !== 'completed' && q.status !== 'skipped')
              }),
            )
            if (!unfinished) {
              patchSession({ chapterRun: { ...chapterRun, status: 'completed', currentChapter: chapterRun.chapters.length, updatedAt: now() } }, run.sessionId)
              toast('success', 'All assigned chapters are complete.')
            } else {
              toast('info', 'No pending questions. Resolve paused or failed rows to continue the chapter run.')
            }
          } else {
            toast('info','No pending questions.')
          }
          return
        }
        for (const item of planned) {
          while (run.paused && !run.stopped && currentSession()?.id === run.sessionId) await sleep(250)
          if (run.stopped || currentSession()?.id !== run.sessionId) break
          const latest = currentSession()
          const q = latest?.questions.find(x => x.id === item.id)
          if (!latest || !q || (!chapterMode && !q.selected) || q.status !== 'pending' || promptForQuestion(latest, q, chapterMode) !== item.prompt) {
            throw new Error('A question was deleted, excluded or edited during the run. Start again after reviewing the queue.')
          }
          if (chapterMode && chapterRun) {
            const chapterIndex = chapterRun.chapters.findIndex((chapter) => chapter.questionIds.includes(item.id))
            if (chapterIndex >= 0 && (chapterRun.currentChapter !== chapterIndex || chapterRun.chapters[chapterIndex].status !== 'running')) {
              chapterRun = {
                ...chapterRun,
                currentChapter: chapterIndex,
                updatedAt: now(),
                chapters: chapterRun.chapters.map((chapter, index) =>
                  index === chapterIndex ? { ...chapter, status: 'running' as const } : chapter,
                ),
              }
              patchSession({ chapterRun }, run.sessionId)
            }
          }
          pendingId = item.id
          stage = 'prepare ' + item.id
          let token: string = crypto.randomUUID()
          let submittedAt = now()
          patchSession({activeQuestionId:item.id,filledQuestionId:undefined,autoPendingId:item.id},run.sessionId)
          // The tracking record is stored before the external call, so a crash or a
          // timeout can never make this question look unreported.
          dispatch({type:'question:patch',sessionId:run.sessionId,id:item.id,
            patch:{status:'processing',error:undefined,auto:{runId,token,submittedAt}}})
          // Persist before the external side effect. If persistence fails, do not send.
          await saveSessions(mirror.current.sessions)
          if (run.stopped || run.paused || currentSession()?.id !== run.sessionId) {
            dispatch({type:'question:patch',sessionId:run.sessionId,id:item.id,patch:{status:'pending',auto:undefined}})
            patchSession({autoPendingId:undefined},run.sessionId)
            pendingId = undefined
            // No submission occurred; a new explicit Auto Start may safely resume.
            break
          }
          stage = 'submit ' + item.id
          let result = await submitWhenReady({runId,token,sessionId:run.sessionId,questionId:item.id,prompt:item.prompt,tabId})
          if (!result.ok && /conversation-context-limit/i.test(result.error || '')) {
            // Verify the last prompt before any transition. A recorded or visible
            // turn means its outcome is unknown, so the user confirms it instead of
            // receiving the same question a second time.
            const check = await readAutomaticTurn({runId,token,sessionId:run.sessionId,questionId:item.id,tabId})
            console.info('[QF] queue: conversation length limit', item.id, check.state ?? check.error ?? 'unknown')
            if (check.ok && (check.state === 'waiting' || check.state === 'generating' || check.state === 'completed')) {
              dispatch({type:'question:patch',sessionId:run.sessionId,id:item.id,
                patch:{status:'paused',error:'The ChatGPT conversation is full. The last prompt may already be in the conversation. Check ChatGPT, then choose Answered, Skip or Retry before starting again.'}})
              marked = true
              throw new Error('conversation-context-limit: the last prompt may already be in the conversation')
            }
            if (!mirror.current.settings.autoRollover) {
              // The check just confirmed that this prompt was never sent, so the
              // question goes back to pending. After the user opens a new chat by
              // hand, the next Auto Start sends it once, with no extra retry step.
              dispatch({type:'question:patch',sessionId:run.sessionId,id:item.id,
                patch:{status:'pending',error:'This conversation reached its length limit and the prompt was not sent. Open a new chat, then press Auto Start again. Automatic New Chat is off in Settings.',auto:undefined}})
              marked = true
              throw new Error('conversation-context-limit')
            }
            stage = 'new chat'
            const opened = await openNewChat({runId,sessionId:run.sessionId,questionId:item.id,
              ...(typeof tabId === 'number' ? {tabId} : {})})
            if (!opened.ok) {
              // No prompt reached the new chat, so it stays ready to send once the
              // user opens a chat by hand and presses Auto Start again.
              dispatch({type:'question:patch',sessionId:run.sessionId,id:item.id,
                patch:{status:'pending',error:`${automaticErrorText(opened.error || 'new-chat-not-ready')} The question was not sent.`,auto:undefined}})
              marked = true
              throw new Error(opened.error || 'new-chat-not-ready')
            }
            console.info('[QF] queue: continued in a new conversation', opened.conversation || '(new chat)')
            // ChatGPT can replace its tab during New Chat; follow the answering tab.
            if (typeof opened.tabId === 'number') tabId = opened.tabId
            toast('info','The conversation reached its length limit. QuestionFlow opened a new chat and continues the same queue. Completed answers and notes are kept.')
            // The failed attempt never left the page, so this question starts clean.
            token = crypto.randomUUID()
            submittedAt = now()
            dispatch({type:'question:patch',sessionId:run.sessionId,id:item.id,
              patch:{status:'processing',error:undefined,auto:{runId,token,submittedAt}}})
            await saveSessions(mirror.current.sessions)
            stage = 'submit in new chat ' + item.id
            result = await submitWhenReady({runId,token,sessionId:run.sessionId,questionId:item.id,prompt:item.prompt,tabId})
            if (!result.ok && /conversation-context-limit/i.test(result.error || '')) {
              dispatch({type:'question:patch',sessionId:run.sessionId,id:item.id,
                patch:{status:'paused',error:'ChatGPT still reports a full conversation in the new chat. Check ChatGPT, then start again.',auto:undefined}})
              marked = true
              throw new Error('conversation-context-limit')
            }
          }
          if (result.ok && result.reattached && typeof result.token === 'string' && result.token) {
            console.info('[QF] queue: re-attached to the earlier turn for question', item.id)
            token = result.token
          }
          if (!result.ok || result.token !== token || typeof result.tabId !== 'number' ||
              (tabId !== undefined && tabId !== result.tabId)) throw new Error(result.error || 'Submission not confirmed.')
          tabId = result.tabId
          console.info('[QF] queue: submission acknowledged', item.id, result.state)
          patchSession({filledQuestionId:item.id},run.sessionId)
          dispatch({type:'question:patch',sessionId:run.sessionId,id:item.id,
            patch:{auto:{runId,token,tabId,submittedAt}}})
          stage = 'await completion ' + item.id
          const deadline = Date.now() + 605000
          let waitingOn = ''
          while (result.state === 'waiting' || result.state === 'generating') {
            if (Date.now() >= deadline) throw new Error('completion-timeout: the extension reported no finished answer in 10 minutes')
            await sleep(1000)
            result = await readAutomaticTurn({runId,token,sessionId:run.sessionId,questionId:item.id,tabId})
            if (!result.ok || result.token !== token || result.tabId !== tabId) throw new Error(result.error || 'Completion not confirmed.')
            if (result.detail && result.detail !== waitingOn) {
              waitingOn = result.detail
              console.info('[QF] queue: still waiting on', result.detail, 'for question', item.id)
            }
          }
          if (result.state !== 'completed') throw new Error(result.error || 'Answer did not complete.')
          if (mirror.current.settings.notesToThoughtFlow) {
            const saved = await saveAnswerToThoughtFlow({
              sessionId: run.sessionId, questionId: item.id, runId, token, tabId,
            })
            if (!saved.ok) {
              dispatch({type:'question:patch',sessionId:run.sessionId,id:item.id,
                patch:{status:'paused',error:`Answer is ready in ChatGPT, but the ThoughtFlow chapter note was not saved (${saved.reason || 'unavailable'}). Check that ThoughtFlow is open, then choose Retry or Answered.`}})
              marked = true
              throw new Error('notes-save-failed: ' + (saved.reason || 'unavailable'))
            }
            console.info('[QF] queue: chapter note saved for question', item.id)
          }
          console.info('[QF] queue: answer completed, advancing', item.id)
          dispatch({type:'question:patch',sessionId:run.sessionId,id:item.id,
            patch:{status:'completed',answeredAt:now(),error:undefined,auto:undefined}})
          if (!chapterMode) {
            // The group answer covers every question in the group.
            const finishedSession = currentSession()
            const finishedQuestion = finishedSession?.questions.find(x => x.id === item.id)
            if (finishedSession && finishedQuestion) {
              for (const covered of coveredGroupIds(finishedSession, finishedQuestion)) {
                dispatch({type:'question:patch',sessionId:run.sessionId,id:covered,
                  patch:{status:'completed',answeredAt:now(),error:undefined,auto:undefined}})
              }
            }
          } else if (chapterRun) {
            chapterRun = advanceChapterRun(chapterRun, mirror.current.sessions.find(s => s.id === run.sessionId), item.id)
            patchSession({ chapterRun }, run.sessionId)
            if (chapterRun.status === 'completed') {
              await saveSessions(mirror.current.sessions)
              break
            }
          }
          patchSession({autoPendingId:undefined},run.sessionId)
          pendingId = undefined
          await saveSessions(mirror.current.sessions)
        }
        if (chapterMode && chapterRun?.status === 'completed') {
          toast('success', 'All assigned chapters are complete.')
        } else {
          toast('info',run.stopped ? 'Automatic queue stopped; no further prompt was sent.' :
            currentSession()?.id !== run.sessionId ? 'Automatic queue ended after switching sessions.' :
            run.paused ? 'Paused before submitting; use Auto Resume to continue.' : 'Automatic run ended.')
        }
      } catch (error) {
        runFailed = true
        const detail = error instanceof Error ? error.message : String(error)
        runError = automaticErrorText(detail)
        console.warn('[QF] queue: stopped at stage', stage, '-', detail)
        if (pendingId && !marked) {
          // A prompt that never reached ChatGPT keeps no tracking token, so the next
          // Auto Start prepares the same question again without a false doubt.
          dispatch({type:'question:patch',sessionId:run.sessionId,id:pendingId,
            patch: PRE_SEND_ERROR.test(detail)
              ? {status:'pending',error:automaticErrorText(detail),auto:undefined}
              : /service-restriction|preference-choice-required/i.test(detail)
                ? {status:'paused',error:automaticErrorText(detail)}
                : {status:'failed',error:detail}})
        }
        toast('error',`Automatic queue stopped at ${stage}: ${automaticErrorText(detail)} Check ChatGPT before retrying.`)
      } finally {
        patchSession({running:false,autoMode:false,autoPendingId:undefined},run.sessionId)
        // A stopped run must not leave a row in Processing. The row would then
        // disagree with the error toast and the idle Start button. A tracked row
        // needs a check in ChatGPT; an untracked row was never sent.
        const ended = mirror.current.sessions.find(s => s.id === run.sessionId)
        for (const leftover of ended?.questions ?? []) {
          if (leftover.status !== 'processing') continue
          dispatch({type:'question:patch',sessionId:run.sessionId,id:leftover.id,
            patch: leftover.auto?.token
              ? {status:'paused',error:'The automatic run stopped while this question was in progress. Check ChatGPT, then choose Answered, Skip or Retry.'}
              : {status:'pending',error:'The automatic run stopped before this question was sent.'}})
        }
        const endedRun = mirror.current.sessions.find(s => s.id === run.sessionId)?.chapterRun
        if (chapterMode && endedRun && endedRun.status !== 'completed') {
          const fallbackStatus: ChapterRunState['status'] = run.stopped ? 'stopped' : run.paused ? 'paused' : runFailed ? 'failed' : endedRun.status
          const chapterStatus: ChapterRunChapter['status'] = fallbackStatus === 'failed' ? 'failed' : fallbackStatus === 'paused' ? 'paused' : fallbackStatus === 'stopped' ? 'stopped' : 'running'
          patchSession({
            chapterRun: {
              ...endedRun,
              status: fallbackStatus,
              ...(runFailed && runError ? { error: runError } : {}),
              updatedAt: now(),
              chapters: endedRun.chapters.map((chapter) =>
                chapter.status === 'running' ? { ...chapter, status: chapterStatus } : chapter,
              ),
            },
          }, run.sessionId)
        }
        autoRun.current = null
        fillInFlight.current = false
        await saveSessions(mirror.current.sessions).catch(() => undefined)
      }
    })()
  }, [currentSession, dispatch, patchSession, saveAnswerToThoughtFlow, toast])

  /** Starts every assigned chapter in chapter order, resuming when possible. */
  const startAllChapters = useCallback(() => {
    const current = currentSession()
    if (!current) return
    const assigned = chapterGroups(current)
    if (!assigned.length) {
      toast('info', 'Assign at least one chapter to a group first.')
      return
    }
    const hasWork = assigned.some((group) =>
      current.questions.some((q) => q.groupId === group.id && q.status !== 'completed' && q.status !== 'skipped'),
    )
    if (!hasWork) {
      toast('info', 'All assigned chapters are complete.')
      return
    }
    const existingRun = current.chapterRun
    const unfinished = existingRun && existingRun.status !== 'completed' &&
      existingRun.chapters.some((chapter) =>
        chapter.status !== 'completed' && chapter.questionIds.some((id) => {
          const q = current.questions.find((item) => item.id === id)
          return Boolean(q && q.status !== 'completed' && q.status !== 'skipped')
        }),
      )
    startAutoQueue({ chapters: unfinished ? 'resume' : 'all' })
  }, [currentSession, startAutoQueue, toast])

  /** Starts automation for one chapter group only. */
  const startChapterAutomation = useCallback((groupId: string) => {
    const current = currentSession()
    if (!current) return
    if (current.autoMode) {
      toast('info', 'An automatic run is paused or active. Use Resume or Stop before starting one chapter.')
      return
    }
    const group = (current.groups ?? []).find((item) => item.id === groupId)
    if (!group?.chapter?.enabled) {
      toast('info', 'Set this group as a chapter first.')
      return
    }
    const questions = current.questions.filter((q) => q.groupId === groupId && q.status !== 'completed' && q.status !== 'skipped')
    if (!questions.length) {
      toast('info', 'No pending questions in this chapter.')
      return
    }
    startAutoQueue({ chapters: [groupId] })
  }, [currentSession, startAutoQueue, toast])

  /** Resets failed or interrupted rows in one chapter and starts it again. */
  const retryChapter = useCallback(async (groupId: string) => {
    const current = currentSession()
    if (!current) return
    if (autoRun.current || current.running || fillInFlight.current) {
      toast('info', 'Pause or stop the current run before retrying a chapter.')
      return
    }
    const group = (current.groups ?? []).find((item) => item.id === groupId)
    if (!group?.chapter?.enabled) {
      toast('info', 'Set this group as a chapter first.')
      return
    }
    const members = current.questions.filter((q) => q.groupId === groupId)
    const interrupted = members.filter((q) => ['failed', 'paused', 'processing'].includes(q.status))
    for (const question of interrupted) {
      if (!question.auto?.token) continue
      const released = await releaseAutomaticTurn({
        runId: question.auto.runId,
        token: question.auto.token,
        sessionId: current.id,
        questionId: question.id,
        ...(typeof question.auto.tabId === 'number' ? { tabId: question.auto.tabId } : {}),
      })
      if (!released.ok) {
        toast('error', 'ChatGPT is still answering one of these questions. Wait, then retry the chapter.')
        return
      }
    }
    const ids = new Set(interrupted.map((q) => q.id))
    if (ids.size) {
      patchSession({
        questions: members.length
          ? current.questions.map((q) => ids.has(q.id)
              ? { ...q, status: 'pending' as QuestionStatus, error: undefined, answeredAt: undefined, auto: undefined }
              : q)
          : current.questions,
        chapterRun: current.chapterRun
          ? {
              ...current.chapterRun,
              status: 'stopped',
              currentChapter: Math.max(0, current.chapterRun.chapters.findIndex((chapter) => chapter.groupId === groupId)),
              updatedAt: now(),
              chapters: current.chapterRun.chapters.map((chapter) =>
                chapter.groupId === groupId
                  ? { ...chapter, status: 'pending' as const, error: undefined }
                  : chapter,
              ),
            }
          : undefined,
      }, current.id)
      await saveSessions(mirror.current.sessions).catch(() => undefined)
    }
    startAutoQueue({ chapters: [groupId] })
  }, [currentSession, fillInFlight, patchSession, startAutoQueue, toast])

  const pauseQueue = useCallback(() => {
    const current = currentSession()
    if (!current) return
    if (autoRun.current?.sessionId === current.id) {
      autoRun.current.paused = true
      const chapterRun = current.chapterRun && current.chapterRun.status !== 'completed'
        ? {
            ...current.chapterRun,
            status: 'paused' as const,
            updatedAt: now(),
            chapters: current.chapterRun.chapters.map((chapter) =>
              chapter.status === 'running' ? { ...chapter, status: 'paused' as const } : chapter,
            ),
          }
        : undefined
      patchSession({ running: false, ...(chapterRun ? { chapterRun } : {}) }, current.id)
      void saveSessions(mirror.current.sessions).catch(() => undefined)
      toast('info','Automatic queue paused. The current answer may finish; no next question will be sent until Auto Resume.')
      return
    }
    if (!current.running) {
      toast('info', 'The queue is not running.')
      return
    }
    ++fillEpoch.current
    patchSession({ running: false })
    const active = current.questions.find((q) => q.id === current.activeQuestionId)
    if (active && (active.status === 'processing' || fillInFlight.current)) {
      dispatch({
        type: 'question:patch',
        sessionId: current.id,
        id: active.id,
        patch: { status: 'paused' },
      })
    }
    toast('info', 'Queue paused. Check the ChatGPT composer before resuming; an in-flight insertion may still finish.')
  }, [currentSession, dispatch, patchSession, toast])

  const stopQueue = useCallback(() => {
    const current = currentSession()
    if (!current) return
    if (autoRun.current?.sessionId === current.id) {
      autoRun.current.stopped = true
      patchSession({running:false},current.id)
      toast('info','Stopping after the current turn. No further question will be sent.')
      return
    }
    ++fillEpoch.current
    patchSession({ running: false })
    const active = current.questions.find((q) => q.id === current.activeQuestionId)
    if (active && (active.status === 'paused' || active.status === 'processing')) {
      dispatch({
        type: 'question:patch',
        sessionId: current.id,
        id: active.id,
        patch: { status: 'pending', error: undefined },
      })
    }
    toast('info', 'Queue stopped.')
  }, [currentSession, dispatch, patchSession, toast])

  const skipQuestion = useCallback(() => {
    const current = currentSession()
    if (!current) return
    if (fillInFlight.current) return
    const id = current.activeQuestionId
    if (!id) {
      toast('info', 'No question is selected.')
      return
    }
    const question = current.questions.find((q) => q.id === id)
    if (!question || ['completed', 'skipped'].includes(question.status)) return
    if (current.running && current.filledQuestionId !== id) return
    const nextId = nextActionableId(current.questions, id)
    dispatch({
      type: 'question:patch',
      sessionId: current.id,
      id,
      // A skipped question must not keep a token that still looks pending.
      patch: { status: 'skipped', error: undefined, auto: undefined },
    })
    patchSession({
      filledQuestionId: current.filledQuestionId === id ? undefined : current.filledQuestionId,
      autoPendingId: current.autoPendingId === id ? undefined : current.autoPendingId,
    })
    if (question.auto?.token) releaseTurns(current.id, [question])
    if (nextId && nextId !== id) {
      patchSession({ activeQuestionId: nextId })
      if (current.running) void sendQuestion(nextId, { force: true })
    } else {
      patchSession({ running: false })
    }
  }, [currentSession, dispatch, patchSession, releaseTurns, sendQuestion])

  const retryQuestion = useCallback(
    (id: string) => {
      const current = currentSession()
      if (!current || fillInFlight.current) return
      const previous = current.questions.find((q) => q.id === id)?.auto
      dispatch({
        type: 'question:patch',
        sessionId: current.id,
        id,
        patch: { status: 'pending', error: undefined, answer: '', auto: undefined },
      })
      patchSession({ activeQuestionId: id })
      void (async () => {
        // The user asked for this retry, so the duplicate guard may be cleared.
        if (previous?.token) {
          const released = await releaseAutomaticTurn({
            runId: previous.runId, token: previous.token, sessionId: current.id, questionId: id,
            ...(typeof previous.tabId === 'number' ? { tabId: previous.tabId } : {}),
          })
          if (!released.ok) {
            toast('error', 'ChatGPT is still working on this question. Wait for the answer, then retry.')
            return
          }
        }
        void sendQuestion(id, { force: true })
      })()
    },
    [currentSession, dispatch, patchSession, sendQuestion, toast],
  )

  const restartQueue = useCallback(() => {
    const current = currentSession()
    if (!current) return
    if (fillInFlight.current) return
    const first = selectedQuestions(current.questions)[0]?.id
    const tracked = current.questions.filter((q) => q.auto?.token)
    dispatch({
      type: 'session:patch',
      id: current.id,
      patch: {
                  questions: current.questions.map((q) => ({
            ...q,
            answer: '',
            status: 'pending' as QuestionStatus,
            error: undefined,
            answeredAt: undefined,
            auto: undefined,
          })),
          activeQuestionId: first,
        filledQuestionId: undefined,
        running: false,
      },
    })
    releaseTurns(current.id, tracked)
    toast('info', 'Queue restarted from the first question. Answers were cleared.')
    if (first) void sendQuestion(first, { force: true })
  }, [currentSession, dispatch, releaseTurns, sendQuestion, toast])

  const nextQuestion = useCallback(() => {
    const current = currentSession()
    if (!current) return
    const id = nextSelectedId(current.questions, current.activeQuestionId)
    if (id) patchSession({ activeQuestionId: id })
  }, [currentSession, patchSession])

  const previousQuestion = useCallback(() => {
    const current = currentSession()
    if (!current) return
    const id = previousSelectedId(current.questions, current.activeQuestionId)
    if (id) patchSession({ activeQuestionId: id })
  }, [currentSession, patchSession])

  const resetStatuses = useCallback(
    (clearAnswers: boolean) => {
      const current = currentSession()
      if (!current) return
      if (current.running || fillInFlight.current) {
        toast('error', 'Stop the queue before resetting.')
        return
      }
      releaseTurns(current.id, current.questions.filter((q) => q.auto?.token))
      dispatch({
        type: 'session:patch',
        id: current.id,
        patch: {
          questions: current.questions.map((q) => ({
            ...q,
            status: 'pending' as QuestionStatus,
            error: undefined,
            auto: undefined,
            ...(clearAnswers ? { answer: '', answeredAt: undefined } : {}),
          })),
          activeQuestionId: current.questions[0]?.id,
          filledQuestionId: undefined,
        },
      })
      toast('success', clearAnswers ? 'Answers cleared and queue reset.' : 'Queue statuses reset.')
    },
    [currentSession, dispatch, releaseTurns, toast],
  )

  // Called only after explicit confirmation that these questions were not answered.
  // Do not resend here or change completed/skipped questions or stored notes.
    const resetInterruptedQuestions = useCallback(async () => {
    const current = currentSession()
    if (!current || current.running || fillInFlight.current || autoRun.current) {
      toast('error', 'Stop the queue before resetting interrupted questions.')
      return
    }
    const interrupted = current.questions.filter(q =>
      q.selected && ['failed', 'paused', 'processing'].includes(q.status)
    )
    if (!interrupted.length) return
    // Clear the extension's duplicate guard, or the reset could never resubmit.
    for (const question of interrupted) {
      if (!question.auto?.token) continue
      const released = await releaseAutomaticTurn({
        runId: question.auto.runId, token: question.auto.token, sessionId: current.id,
        questionId: question.id,
        ...(typeof question.auto.tabId === 'number' ? { tabId: question.auto.tabId } : {}),
      })
      if (!released.ok) {
        toast('error', 'ChatGPT is still answering one of these questions. Wait, then reset again.')
        return
      }
    }
    const ids = new Set(interrupted.map(q => q.id))
    const questions = current.questions.map(q => ids.has(q.id)
      ? { ...q, status: 'pending' as QuestionStatus, error: undefined, answeredAt: undefined, auto: undefined }
      : q)
    patchSession({
      questions,
      activeQuestionId: firstActionableId(questions),
      filledQuestionId: undefined,
      autoPendingId: undefined,
    }, current.id)
    toast('success', `${interrupted.length} interrupted question(s) reset. Press Auto Start when ready.`)
  }, [currentSession, patchSession, toast])

  /**
   * Resolves one interrupted question with the user's own decision. A retry asks
   * for a second confirmation because a resent prompt can create a duplicate
   * answer. Completed questions and their notes are never touched here.
   */
  const resolveInterrupted = useCallback(
    (id: string, action: ResolutionAction) => {
      const current = currentSession()
      if (!current) return
      if (current.running || fillInFlight.current || autoRun.current) {
        toast('error', 'Stop the queue before resolving an interrupted question.')
        return
      }
      const question = current.questions.find((q) => q.id === id)
      if (!question) return
      if (action === 'retry') {
        const confirmed = typeof window === 'undefined' || typeof window.confirm !== 'function'
          ? true
          : window.confirm('Retry only if ChatGPT did not receive this question. A second send of the same question can create a duplicate answer. Continue?')
        if (!confirmed) return
        retryQuestion(id)
        return
      }
      const questions = resolveQuestionEntry(current.questions, id, action)
      patchSession({
        questions,
        activeQuestionId: firstActionableId(questions) ?? current.activeQuestionId,
        filledQuestionId: current.filledQuestionId === id ? undefined : current.filledQuestionId,
        autoPendingId: current.autoPendingId === id ? undefined : current.autoPendingId,
      }, current.id)
      // The user settled this question, so its extension guard must not block a
      // later reset. A live turn is refused by the extension and stays intact.
      if (question.auto?.token) releaseTurns(current.id, [question])
      toast('success', action === 'answered'
        ? 'Marked as answered. The answer and progress are kept.'
        : 'Question skipped. It will not be sent.')
    },
    [currentSession, patchSession, releaseTurns, retryQuestion, toast],
  )

  /** Clears a yellow review warning after the user checked the question text. */
  const clearReview = useCallback(
    (id: string) => {
      const current = currentSession()
      if (!current) return
      dispatch({ type: 'question:patch', sessionId: current.id, id,
        patch: { needsReview: false, reviewReason: undefined } })
    },
    [currentSession, dispatch],
  )

  /** Joins the selected questions into one group with a shared prompt. */
  const createGroup = useCallback(
    (ids: string[]) => {
      const current = currentSession()
      if (!current) return
      const wanted = new Set(ids)
      // One group per question: a question that already belongs to a group is
      // skipped, so a second membership can never replace the first by accident.
      const memberIds = current.questions
        .filter((q) => wanted.has(q.id) && !q.groupId)
        .map((q) => q.id)
      if (memberIds.length < 2) {
        toast('info', 'Select at least two questions that are not in a group.')
        return
      }
      const used = new Set(
        (current.groups ?? []).map((item) => Number(/^Group (\d+)$/.exec(item.name)?.[1] ?? 0)),
      )
      let nextNumber = 1
      while (used.has(nextNumber)) nextNumber += 1
      const group: QuestionGroup = {
        id: crypto.randomUUID(),
        name: `Group ${nextNumber}`,
        answerMode: 'separate',
      }
      dispatch({
        type: 'session:patch',
        id: current.id,
        patch: {
          groups: [...(current.groups ?? []), group],
          questions: current.questions.map((q) =>
            memberIds.includes(q.id) ? { ...q, groupId: group.id } : q,
          ),
        },
      })
      toast('success', `${memberIds.length} questions grouped.`)
    },
    [currentSession, dispatch, toast],
  )

  /** Creates an automatically named group that starts with one question. */
  const createGroupWithQuestion = useCallback(
    (questionId: string) => {
      const current = currentSession()
      if (!current) return
      if (!current.questions.some((q) => q.id === questionId)) return
      const used = new Set(
        (current.groups ?? []).map((item) => Number(/^Group (\d+)$/.exec(item.name)?.[1] ?? 0)),
      )
      let nextNumber = 1
      while (used.has(nextNumber)) nextNumber += 1
      const group: QuestionGroup = {
        id: crypto.randomUUID(),
        name: `Group ${nextNumber}`,
        answerMode: 'separate',
      }
      dispatch({
        type: 'session:patch',
        id: current.id,
        patch: {
          groups: [...(current.groups ?? []), group],
          questions: current.questions.map((q) =>
            q.id === questionId ? { ...q, groupId: group.id } : q,
          ),
        },
      })
      toast('success', `Added to ${group.name}.`)
    },
    [currentSession, dispatch, toast],
  )

  /** Adds one question to an existing group. It never joins the group twice. */
  const addQuestionToGroup = useCallback(
    (questionId: string, groupId: string) => {
      const current = currentSession()
      if (!current) return
      const question = current.questions.find((q) => q.id === questionId)
      const group = (current.groups ?? []).find((item) => item.id === groupId)
      if (!question || !group) return
      if (question.groupId === groupId) {
        toast('info', `Already in ${group.name}.`)
        return
      }
      dispatch({
        type: 'session:patch',
        id: current.id,
        patch: {
          questions: current.questions.map((q) =>
            q.id === questionId ? { ...q, groupId } : q,
          ),
        },
      })
      toast('success', question.groupId ? `Moved to ${group.name}.` : `Added to ${group.name}.`)
    },
    [currentSession, dispatch, toast],
  )

  const updateGroup = useCallback(
    (id: string, patch: Partial<QuestionGroup>) => {
      const current = currentSession()
      if (!current) return
      dispatch({
        type: 'session:patch',
        id: current.id,
        patch: {
          groups: (current.groups ?? []).map((group) =>
            group.id === id ? { ...group, ...patch } : group,
          ),
        },
      })
    },
    [currentSession, dispatch],
  )

  const deleteGroup = useCallback(
    (id: string) => {
      const current = currentSession()
      if (!current) return
      dispatch({
        type: 'session:patch',
        id: current.id,
        patch: {
          groups: (current.groups ?? []).filter((group) => group.id !== id),
          questions: current.questions.map((q) =>
            q.groupId === id ? { ...q, groupId: undefined } : q,
          ),
        },
      })
      toast('info', 'Group removed. Its questions stay in the list.')
    },
    [currentSession, dispatch, toast],
  )

  const removeFromGroup = useCallback(
    (ids: string[]) => {
      const current = currentSession()
      if (!current) return
      dispatch({
        type: 'session:patch',
        id: current.id,
        patch: {
          questions: current.questions.map((q) =>
            ids.includes(q.id) ? { ...q, groupId: undefined } : q,
          ),
        },
      })
    },
    [currentSession, dispatch],
  )

  /** Builds an instruction preview plan without changing the session. */
  const previewInstructions = useCallback(
    (text: string): InstructionPlan => {
      const current = currentSession()
      if (!current) {
        return {
          text, hasChanges: false,
          preview: [{ kind: 'noop', text: 'Open a session first.' }],
          warnings: [], errors: [], opCount: 0, result: null,
        }
      }
      const selectedIds = current.questions.filter((q) => q.selected).map((q) => q.id)
      return planInstructions(current, text, selectedIds)
    },
    [currentSession],
  )

  /** Applies one instruction submission and keeps a single undo snapshot. */
  const applyInstructions = useCallback(
    (text: string): InstructionPlan => {
      const current = currentSession()
      if (!current) {
        return {
          text, hasChanges: false,
          preview: [{ kind: 'noop', text: 'Open a session first.' }],
          warnings: [], errors: [], opCount: 0, result: null,
        }
      }
      const selectedIds = current.questions.filter((q) => q.selected).map((q) => q.id)
      const plan = planInstructions(current, text, selectedIds)
      if (!plan.hasChanges || !plan.result) {
        const message = plan.errors[0] || plan.warnings[0] || 'No changes to apply.'
        toast(plan.errors.length ? 'error' : 'info', message)
        return plan
      }
      const undo: GroupingUndo = {
        sessionId: current.id,
        groups: (current.groups ?? []).map((group) => ({
          ...group,
          ...(group.chapter ? { chapter: { ...group.chapter } } : {}),
        })),
        questions: current.questions.map((q) => ({ id: q.id, groupId: q.groupId })),
        label: text.slice(0, 200),
      }
      const next = applyInstructionPlan(current, plan)
      dispatch({ type: 'grouping:set', undo })
      patchSession({ groups: next.groups, questions: next.questions }, current.id)
      toast(
        'success',
        `${plan.opCount} ${plan.opCount === 1 ? 'change' : 'changes'} applied.`,
        { id: 'undo-grouping', label: 'Undo' },
      )
      return plan
    },
    [currentSession, dispatch, patchSession, toast],
  )

  const undoGrouping = useCallback(() => {
    const undo = mirror.current.lastGrouping
    if (!undo) return
    dispatch({ type: 'grouping:undo' })
    toast('info', 'Grouping changes undone.')
  }, [dispatch, toast])

  /** Enables, edits or removes the chapter attached to one group. */
  const setGroupChapter = useCallback(
    (groupId: string, patch: Partial<GroupChapter> | null) => {
      const current = currentSession()
      if (!current) return
      const groups = (current.groups ?? []).map((group) => {
        if (group.id !== groupId) return group
        if (patch === null) {
          const { chapter: _removed, ...rest } = group
          return rest
        }
        const base: GroupChapter = group.chapter ?? {
          enabled: true,
          number: nextChapterNumber(current.groups ?? []),
          mode: 'single',
        }
        const next: GroupChapter = { ...base, ...patch }
        if (!next.enabled) {
          const { chapter: _removed, ...rest } = group
          return rest
        }
        return { ...group, chapter: next }
      })
      patchSession({ groups }, current.id)
    },
    [currentSession, patchSession],
  )

  const removeChapterLink = useCallback(
    (groupId: string) => {
      const current = currentSession()
      if (!current) return
      const group = (current.groups ?? []).find((item) => item.id === groupId)
      if (!group) return
      setGroupChapter(groupId, null)
      toast('info', 'Chapter link removed. Questions, answers and ThoughtFlow notes stay in place.')
    },
    [currentSession, setGroupChapter, toast],
  )

  const ensureGroupChapterNode = useCallback(async (
    groupId: string,
    options?: { existingNodeId?: string | number; newChapter?: boolean },
  ): Promise<{ ok: boolean; nodeId?: string | number; error?: string }> => {
    const current = currentSession()
    if (!current) return { ok: false, error: 'no-session' }
    const group = (current.groups ?? []).find((item) => item.id === groupId)
    if (!group) return { ok: false, error: 'group-not-found' }
    const members = current.questions.filter((q) => q.groupId === groupId)
    if (!members.length) return { ok: false, error: 'empty-group' }
    const base: GroupChapter = group.chapter ?? {
      enabled: true,
      number: nextChapterNumber(current.groups ?? []),
      mode: 'single',
    }
    const chapter: GroupChapter = {
      ...base,
      enabled: true,
      ...(options?.existingNodeId !== undefined ? { nodeId: options.existingNodeId } : {}),
      ...(options?.newChapter ? { nodeId: undefined, key: undefined } : {}),
    }
    const patched = { ...group, chapter }
    const previewSession: Session = {
      ...current,
      groups: (current.groups ?? []).map((item) => (item.id === groupId ? patched : item)),
    }
    const representative = previewSession.questions.find((q) => q.groupId === groupId)!
    const payload = buildEnsureChapterPayload(previewSession, representative)
    const ack = await ensureChapterNote(payload)
    if (!ack.ok) {
      return { ok: false, error: ack.reason || ack.error || 'chapter-not-created' }
    }
    const nodeId = ack.nodeId ?? chapter.nodeId
    const latest = currentSession()
    if (!latest) return { ok: false, error: 'session-changed' }
    const finalChapter: GroupChapter = {
      ...chapter,
      ...(nodeId !== undefined && nodeId !== null ? { nodeId } : {}),
      key: chapter.key || payload.chapterKey,
    }
    patchSession({
      groups: (latest.groups ?? []).map((item) =>
        item.id === groupId ? { ...item, chapter: finalChapter } : item,
      ),
    }, current.id)
    return { ok: true, nodeId }
  }, [currentSession, patchSession])

  const createThoughtFlowChapter = useCallback(
    async (groupId: string) => {
      const result = await ensureGroupChapterNode(groupId, { newChapter: true })
      if (!result.ok) {
        toast('error', result.error === 'no-thoughtflow-tab'
          ? 'Open ThoughtFlow in a tab with a board to create the chapter.'
          : `Chapter was not created (${result.error || 'unavailable'}).`)
        return result
      }
      toast('success', 'ThoughtFlow chapter created and linked.')
      return result
    },
    [ensureGroupChapterNode, toast],
  )

  const linkThoughtFlowChapter = useCallback(
    async (groupId: string, node: { id: string | number; title?: string }) => {
      const current = currentSession()
      const group = (current?.groups ?? []).find((item) => item.id === groupId)
      const result = await ensureGroupChapterNode(groupId, { existingNodeId: node.id })
      if (!result.ok) {
        toast('error', result.error === 'no-thoughtflow-tab'
          ? 'Open ThoughtFlow in a tab with a board to link the chapter.'
          : `Chapter was not linked (${result.error || 'unavailable'}).`)
        return result
      }
      if (group && node.title && !group.chapter?.name) {
        setGroupChapter(groupId, { name: node.title })
      }
      toast('success', 'ThoughtFlow chapter linked.')
      return result
    },
    [currentSession, ensureGroupChapterNode, setGroupChapter, toast],
  )

  const listThoughtFlowChapterNodes = useCallback(async () => listThoughtFlowChapters(), [])

  const setPromptFor = useCallback(
    (ids: string[], prompt: string) => {
      const current = currentSession()
      if (!current) return
      for (const id of ids) {
        dispatch({
          type: 'question:patch',
          sessionId: current.id,
          id,
          patch: { prompt: prompt.trim() || undefined },
        })
      }
    },
    [currentSession, dispatch],
  )

  const setFormatFor = useCallback(
    (ids: string[], format?: AnswerFormat) => {
      const current = currentSession()
      if (!current) return
      for (const id of ids) {
        dispatch({ type: 'question:patch', sessionId: current.id, id, patch: { format } })
      }
    },
    [currentSession, dispatch],
  )

  const setReviewFor = useCallback(
    (ids: string[], needsReview: boolean) => {
      const current = currentSession()
      if (!current) return
      for (const id of ids) {
        const question = current.questions.find((q) => q.id === id)
        dispatch({
          type: 'question:patch',
          sessionId: current.id,
          id,
          patch: {
            needsReview,
            reviewReason: needsReview
              ? question?.reviewReason ?? 'Marked for review. Check the wording before sending.'
              : undefined,
          },
        })
      }
    },
    [currentSession, dispatch],
  )

  const isRunning = useCallback(() => Boolean(currentSession()?.running), [currentSession])

  const refreshExtension = useCallback(async () => {
    const info = await fetchExtensionStatus()
    dispatch({ type: 'extension', info })
  }, [dispatch])

  // A reloaded extension invalidates the page bridge. Report it at once instead
  // of waiting for a request timeout and blaming the current question.
  useEffect(() => onExtensionLost(() => {
    dispatch({
      type: 'extension',
      info: { connection: 'missing', chatGptOpen: false, chatGptReady: false, detail: 'extension-reloaded' },
    })
  }), [dispatch])

  useEffect(() => {
    if (!state.ready) return
    let alive = true
    const check = async () => {
      const info = await fetchExtensionStatus()
      if (alive) dispatch({ type: 'extension', info })
    }
    void check()
    const timer = window.setInterval(check, 5000)
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return
      if (event.data?.source === 'questionflow:ready' || event.data?.source === 'companion-status') void check()
    }
    window.addEventListener('message', onMessage)
    window.addEventListener('focus', check)
    return () => {
      alive = false
      window.clearInterval(timer)
      window.removeEventListener('message', onMessage)
      window.removeEventListener('focus', check)
    }
  }, [state.ready, dispatch])

  // Shares the current queue position with the extension popup.
  useEffect(() => {
    if (!state.ready) return
    postSiteState({
      running: Boolean(session?.running),
      index: activeQuestion ? queue.findIndex((q) => q.id === activeQuestion.id) + 1 : 0,
      total: queue.length,
      completed: progress.completed,
      question: activeQuestion?.text ?? '',
      questionId: activeQuestion?.id ?? null,
    })
  }, [state.ready, session?.running, activeQuestion, queue, progress.completed])

  // Controls in the extension popup drive the same queue actions.
  const commandsRef = useRef<(command: string) => void>(() => undefined)
  commandsRef.current = (command: string) => {
    if (command === 'start' || command === 'resume') startQueue()
    else if (command === 'next') completeAndNext()
    else if (command === 'pause') pauseQueue()
    else if (command === 'stop') stopQueue()
  }

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return
      const data = event.data as { source?: string; command?: string } | null
      if (data?.source !== 'questionflow:command' || typeof data.command !== 'string') return
      commandsRef.current(data.command)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  const value = useMemo<AppContextValue>(
    () => ({
      state,
      session,
      progress,
      queue,
      activeQuestion,
      setView,
      toast,
      dismissToast,
      updateSettings,
      newSession,
      renameSession,
      duplicateSession,
      deleteSession,
      selectSession,
      importDocument,
      importText,
      reExtract,
      updateQuestion,
      addQuestion,
      deleteQuestion,
      deleteSelected,
      undoDelete,
      toggleSelect,
      selectAll,
      setSelected,
      reorderQuestions,
      splitQuestion,
      mergeWithNext,
      detectDuplicates,
      removeDuplicates,
      setInstructions,
      setActiveQuestion,
      setAnswer,
      markCompleted,
      completeAndNext,
      fillCurrent,
      refreshExtension,
      startQueue,
      startAutoQueue,
      pauseQueue,
      stopQueue,
      skipQuestion,
      retryQuestion,
      restartQueue,
      nextQuestion,
      previousQuestion,
      resetStatuses,
      resetInterruptedQuestions,
      resolveQuestion: resolveInterrupted,
      clearReview,
      groups,
      promptBlocks,
      addPromptBlock,
      updatePromptBlock,
      deletePromptBlock,
      movePromptBlock,
      createGroup,
      createGroupWithQuestion,
      addQuestionToGroup,
      updateGroup,
      deleteGroup,
      removeFromGroup,
      setPromptFor,
      setFormatFor,
      setReviewFor,
      isRunning,
      previewInstructions,
      applyInstructions,
      undoGrouping,
      setGroupChapter,
      removeChapterLink,
      createThoughtFlowChapter,
      linkThoughtFlowChapter,
      listThoughtFlowChapters: listThoughtFlowChapterNodes,
      startAllChapters,
      startChapterAutomation,
      retryChapter,
    }),
    [
      state,
      session,
      progress,
      queue,
      activeQuestion,
      setView,
      toast,
      dismissToast,
      updateSettings,
      newSession,
      renameSession,
      duplicateSession,
      deleteSession,
      selectSession,
      importDocument,
      importText,
      reExtract,
      updateQuestion,
      addQuestion,
      deleteQuestion,
      deleteSelected,
      undoDelete,
      toggleSelect,
      selectAll,
      setSelected,
      reorderQuestions,
      splitQuestion,
      mergeWithNext,
      detectDuplicates,
      removeDuplicates,
      setInstructions,
      setActiveQuestion,
      setAnswer,
      markCompleted,
      completeAndNext,
      fillCurrent,
      refreshExtension,
      startQueue,
      startAutoQueue,
      pauseQueue,
      stopQueue,
      skipQuestion,
      retryQuestion,
      restartQueue,
      nextQuestion,
      previousQuestion,
      resetStatuses,
      resetInterruptedQuestions,
      resolveInterrupted,
      clearReview,
      groups,
      promptBlocks,
      addPromptBlock,
      updatePromptBlock,
      deletePromptBlock,
      movePromptBlock,
      createGroup,
      createGroupWithQuestion,
      addQuestionToGroup,
      updateGroup,
      deleteGroup,
      removeFromGroup,
      setPromptFor,
      setFormatFor,
      setReviewFor,
      isRunning,
      previewInstructions,
      applyInstructions,
      undoGrouping,
      setGroupChapter,
      removeChapterLink,
      createThoughtFlowChapter,
      linkThoughtFlowChapter,
      listThoughtFlowChapterNodes,
      startAllChapters,
      startChapterAutomation,
      retryChapter,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp must be used inside AppProvider')
  return value
}
