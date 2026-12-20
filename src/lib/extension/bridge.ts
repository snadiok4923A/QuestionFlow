/**
 * QuestionFlow website ↔ browser extension bridge.
 *
 * The shared StudyFlow extension runs `content/site-bridge.js` on this origin.
 * Communication is plain `window.postMessage` in both directions:
 *
 *   page → extension   { source: 'questionflow:v2:request', id, action, payload }
 *   extension → page   { source: 'questionflow:v2:response', id, data }
 *   extension → page   { source: 'questionflow:ready', version }
 *   page → extension   { source: 'questionflow:v2:state', state }
 *
 * No server, no injected scripts and no ChatGPT page data passes through here:
 * the extension only receives the prompt text to place in the composer.
 */

export type ExtensionConnection = 'checking' | 'missing' | 'connected'

export interface ExtensionInfo {
  connection: ExtensionConnection
  version?: string
  chatGptOpen: boolean
  chatGptReady: boolean
  chatGptTitle?: string
  detail?: string
}

export interface FillRequest {
  questionId: string
  questionText: string
  prompt: string
  index: number
  total: number
  force?: boolean
}

export interface FillResult {
  ok: boolean
  duplicate?: boolean
  error?: string
  missing?: boolean
}

export interface SiteState {
  running: boolean
  index: number
  total: number
  completed: number
  question: string
  questionId: string | null
}

const REQUEST = 'questionflow:v2:request'
const RESPONSE = 'questionflow:v2:response'
const READY = 'questionflow:ready'
const STATE = 'questionflow:v2:state'

const STATUS_TIMEOUT_MS = 2500
const FILL_TIMEOUT_MS = 8000

let sequence = 0
const pending = new Map<string, (value: unknown) => void>()
let installed = false
let listening = false

function bindListener() {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return
    const data = event.data as { source?: string; id?: string; data?: unknown; protocol?: number; bridgeId?: string } | null
    if (!data || typeof data.source !== 'string' || data.protocol !== 2) return
    if (!data.bridgeId || data.bridgeId !== document.documentElement.dataset.questionflowBridgeId) return

    if (data.source === READY || data.source === 'companion-status') {
      installed = true
      return
    }
    if (data.source !== RESPONSE || typeof data.id !== 'string') return
    const settle = pending.get(data.id)
    if (!settle) return
    pending.delete(data.id)
    settle(data.data ?? null)
  })
  if (document.documentElement.dataset.questionflowExtension === 'ready' && document.documentElement.dataset.questionflowProtocol === '2') installed = true
  // Unified StudyFlow extension markers (shared by both websites).
  if (document.documentElement.dataset.companionExtension === 'ready' && document.documentElement.dataset.companionProtocol === '1') installed = true
}

/**
 * Called once when the content script loses its extension context, for example
 * after an extension reload. The page must reload before it can send again.
 */
export function onExtensionLost(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const handler = (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return
    const data = event.data as { source?: string } | null
    if (data?.source !== 'questionflow:extension-lost') return
    listener()
  }
  window.addEventListener('message', handler)
  return () => window.removeEventListener('message', handler)
}

bindListener()

function request<T>(action: string, payload?: unknown, timeoutMs = STATUS_TIMEOUT_MS): Promise<T | null> {
  if (typeof window === 'undefined') return Promise.resolve(null)
  const id = `qf-${Date.now()}-${++sequence}`
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pending.delete(id)
      resolve(null)
    }, timeoutMs)
    pending.set(id, (value) => {
      window.clearTimeout(timer)
      resolve(value as T)
    })
    try {
      window.postMessage(
        { source: REQUEST, protocol: 2, bridgeId: document.documentElement.dataset.questionflowBridgeId || '', id, action, payload },
        window.location.origin,
      )
    } catch {
      pending.delete(id)
      window.clearTimeout(timer)
      resolve(null)
    }
  })
}

/** True when the content script has announced itself on this page. */
export function extensionInstalled(): boolean {
  if (typeof document === 'undefined') return false
  const root = document.documentElement
  if (root.dataset.questionflowExtension === 'ready' && root.dataset.questionflowProtocol === '2') return true
  if (root.dataset.companionExtension === 'ready' && root.dataset.companionProtocol === '1') return true
  return installed && root.dataset.questionflowProtocol === '2'
}

export async function fetchExtensionStatus(): Promise<ExtensionInfo> {
  // Probe even before READY arrives; a repaired content script can answer.
  const result = await request<{
    ok?: boolean
    version?: string
    chatGptOpen?: boolean
    ready?: boolean
    chatGptTitle?: string
    detail?: string
  }>('status')
  if (!result?.ok) {
    installed = false
    return { connection: 'missing', chatGptOpen: false, chatGptReady: false }
  }
  installed = true
  return {
    connection: 'connected',
    version: result.version,
    chatGptOpen: Boolean(result.chatGptOpen),
    chatGptReady: Boolean(result.ready),
    chatGptTitle: result.chatGptTitle,
    detail: result.detail,
  }
}

export async function fillWithExtension(payload: FillRequest): Promise<FillResult> {
  if (!extensionInstalled()) return { ok: false, missing: true, error: 'extension-missing' }
  const result = await request<FillResult>('fill', payload, FILL_TIMEOUT_MS)
  if (!result) return { ok: false, missing: true, error: 'extension-unreachable' }
  return result
}

export async function focusChatGpt(): Promise<boolean> {
  if (!extensionInstalled()) return false
  const result = await request<{ ok?: boolean }>('focus')
  return Boolean(result?.ok)
}

/** Shares the queue position with the extension popup and toolbar badge. */
export function postSiteState(state: SiteState): void {
  if (!extensionInstalled()) return
  try {
    window.postMessage(
      { source: STATE, protocol: 2, bridgeId: document.documentElement.dataset.questionflowBridgeId || '', state },
      window.location.origin,
    )
  } catch {
    // The page is navigating away; the next state push will catch up.
  }
}

/** Only status metadata returns from the ChatGPT tab; no answer content is read. */
export interface AutoTurnResult {
  ok: boolean
  state?: 'waiting' | 'generating' | 'completed' | 'failed'
  error?: string
  /** Which completion condition the extension is still waiting for. */
  detail?: string
  token?: string
  tabId?: number
  extensionVersion?: string
  submitted?: boolean
  /** True when the extension resumed a turn that was already running. */
  reattached?: boolean
  /** True when a stored record was verified against the page after a reload. */
  recovered?: boolean
}
export interface AutoTurnRequest {
  runId: string
  token: string
  sessionId: string
  questionId: string
  prompt: string
  tabId?: number
}
export async function submitAutomaticTurn(payload: AutoTurnRequest): Promise<AutoTurnResult> {
  // The extension may wait for a slow composer or send control before it answers.
  return await request<AutoTurnResult>('auto-submit', payload, 20000) ??
    {ok:false,error:'submission-unconfirmed-check-chat'}
}
export async function readAutomaticTurn(payload: {runId:string;token:string;sessionId:string;questionId:string;tabId?:number}): Promise<AutoTurnResult> {
  return await request<AutoTurnResult>('auto-status', payload, 5000) ??
    {ok:false,error:'completion-unconfirmed-check-chat'}
}

/** Result of an explicit New Chat request in the ChatGPT tab. */
export interface NewChatResult {
  ok: boolean
  /** Address of the ready conversation, or "" while ChatGPT still shows a new chat. */
  conversation?: string
  ready?: boolean
  error?: string
  detail?: string
  /** The ChatGPT tab that answered. It can change when ChatGPT replaces its tab. */
  tabId?: number
}

/**
 * Asks the extension to click ChatGPT's own New Chat control and to clear its
 * tracking of the previous conversation. It runs only inside an approved run and
 * only after an explicit conversation-length notice.
 */
export async function openNewChat(payload: {
  runId: string
  sessionId: string
  questionId: string
  tabId?: number
}): Promise<NewChatResult> {
  // The extension waits up to 20 s for the new conversation to be ready.
  return await request<NewChatResult>('auto-new-chat', payload, 25000) ??
    { ok: false, error: 'new-chat-unconfirmed-check-chat' }
}
/**
 * Clears the extension's own duplicate guard for one question. The website calls
 * this only after an explicit user reset or retry. A live turn is never released.
 */
export async function releaseAutomaticTurn(payload: {
  runId: string
  token: string
  sessionId: string
  questionId: string
  tabId?: number
}): Promise<AutoTurnResult> {
  return await request<AutoTurnResult>('auto-release', payload, 5000) ??
    {ok: false, error: 'release-unconfirmed-check-chat'}
}

/** Answer text of a finished turn. Read only for the StudyFlow notes workflow. */
export interface TurnAnswerResult {
  ok: boolean
  text?: string
  html?: string
  error?: string
}
export async function readTurnAnswer(payload: {
  runId: string
  token: string
  sessionId: string
  questionId: string
  tabId?: number
}): Promise<TurnAnswerResult> {
  return await request<TurnAnswerResult>('auto-answer', payload, 8000) ??
    { ok: false, error: 'answer-unavailable' }
}

/** StudyFlow chapter-note bridge (QuestionFlow -> extension -> ThoughtFlow). */
export interface NotesStatus {
  ok: boolean
  ready?: boolean
  hasBoard?: boolean
  boardTitle?: string
  version?: string
  error?: string
}
export interface NoteAck {
  ok: boolean
  action?: string
  chapterKey?: string
  nodeId?: string | number
  entryCount?: number
  reason?: string
  error?: string
}
export async function fetchNotesStatus(): Promise<NotesStatus> {
  return await request<NotesStatus>('notes-status', undefined, 4000) ??
    { ok: false, ready: false, error: 'notes-unreachable' }
}
export async function ensureChapterNote(payload: unknown): Promise<NoteAck> {
  return await request<NoteAck>('notes-ensure-chapter', payload, 16000) ??
    { ok: false, error: 'notes-unreachable' }
}
export async function deliverChapterEntry(payload: unknown): Promise<NoteAck> {
  return await request<NoteAck>('notes-deliver', payload, 16000) ??
    { ok: false, error: 'notes-unreachable' }
}

export interface ThoughtFlowChapterNode {
  id: string | number
  title: string
  parentId: string | number | null
  hasChildren?: boolean
}
/** Lists existing ThoughtFlow nodes that can be linked as a chapter. */
export async function listThoughtFlowChapters(): Promise<{ ok: boolean; nodes: ThoughtFlowChapterNode[]; error?: string }> {
  const result = await request<{ ok: boolean; nodes?: ThoughtFlowChapterNode[]; error?: string; reason?: string }>('notes-list-chapters', undefined, 6000)
  if (!result) return { ok: false, nodes: [], error: 'notes-unreachable' }
  return { ok: Boolean(result.ok), nodes: Array.isArray(result.nodes) ? result.nodes : [], error: result.error || result.reason }
}
