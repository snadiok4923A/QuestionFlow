// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProvider, useApp, type AppContextValue } from './AppStore'
import { DEFAULT_INSTRUCTIONS, type Session, type QuestionStatus } from '../types'
import { fillWithExtension, submitAutomaticTurn, readAutomaticTurn, releaseAutomaticTurn, openNewChat } from '../lib/extension/bridge'
import { loadSessions } from '../lib/db'

vi.mock('../lib/document/parse', () => ({ parseFile: vi.fn(), textToPages: vi.fn() }))
vi.mock('../lib/db', () => ({
  loadSessions: vi.fn(), saveSessions: vi.fn(async () => undefined),
  saveFile: vi.fn(async () => undefined), deleteSession: vi.fn(async () => undefined),
}))
vi.mock('../lib/extension/bridge', () => ({
  fillWithExtension: vi.fn(),
  fetchExtensionStatus: vi.fn(async () => ({
    connection: 'connected', chatGptOpen: true, chatGptReady: true,
  })),
  postSiteState: vi.fn(),
  submitAutomaticTurn: vi.fn(),
  readAutomaticTurn: vi.fn(),
  openNewChat: vi.fn(),
  releaseAutomaticTurn: vi.fn(async () => ({ ok: true })),
  onExtensionLost: vi.fn(() => () => undefined),
  readTurnAnswer: vi.fn(async () => ({ ok: false, error: 'answer-unavailable' })),
  fetchNotesStatus: vi.fn(async () => ({ ok: false, ready: false, error: 'no-thoughtflow-tab' })),
  ensureChapterNote: vi.fn(async () => ({ ok: false, error: 'no-thoughtflow-tab' })),
  deliverChapterEntry: vi.fn(async () => ({ ok: false, error: 'no-thoughtflow-tab' })),
  listThoughtFlowChapters: vi.fn(async () => ({ ok: false, nodes: [] })),
}))

let app: AppContextValue
let root: Root
let host: HTMLDivElement
function Probe() { app = useApp(); return null }
const flush = async () => { await Promise.resolve(); await Promise.resolve() }
function fixture(statuses: QuestionStatus[]): Session {
  return {
    id: 'session-test', name: 'Test', createdAt: '', updatedAt: '',
    running: false, activeQuestionId: 'q1', instructions: DEFAULT_INSTRUCTIONS,
    questions: statuses.map((status, index) => ({
      id: 'q' + (index + 1), text: 'Question ' + (index + 1),
      status, selected: true, answer: '', confidence: 1,
    })),
  }
}
async function mountSaved(sessions: Session[]) {
  vi.mocked(loadSessions).mockResolvedValue(sessions)
  await act(async () => {
    root.render(createElement(AppProvider, { children: createElement(Probe) }))
    await flush()
  })
  expect(app.state.ready).toBe(true)
}

async function mount(statuses: QuestionStatus[]) {
  await mountSaved([fixture(statuses)])
  await act(async () => { app.selectSession('session-test') })
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  vi.mocked(fillWithExtension).mockResolvedValue({ ok: true })
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

describe('user-confirmed composer queue', () => {
  it('does not fill twice or advance before the first fill is acknowledged', async () => {
    await mount(['pending', 'pending'])
    let finish!: (value: {ok: boolean}) => void
    vi.mocked(fillWithExtension).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await act(async () => { app.startQueue(); app.fillCurrent(); app.completeAndNext() })
    expect(fillWithExtension).toHaveBeenCalledTimes(1)
    expect(app.session?.questions[0].status).toBe('pending')
    await act(async () => { finish({ok: true}); await flush() })
    expect(app.session?.questions[0].status).toBe('processing')
    await act(async () => { app.completeAndNext(); await flush() })
    expect(vi.mocked(fillWithExtension).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q1', 'q2'])
    expect(app.session?.questions[0].status).toBe('completed')
  })

  it('ignores a late fill acknowledgement after pause', async () => {
    await mount(['pending', 'pending'])
    let finish!: (value: {ok: boolean}) => void
    vi.mocked(fillWithExtension).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await act(async () => { app.startQueue() })
    await act(async () => { app.pauseQueue(); finish({ok: true}); await flush() })
    expect(app.session?.running).toBe(false)
    expect(app.session?.questions[0].status).toBe('paused')
    expect(fillWithExtension).toHaveBeenCalledTimes(1)
  })

  it('marks failed fills without advancing, and retries only on user action', async () => {
    await mount(['pending', 'pending'])
    vi.mocked(fillWithExtension).mockResolvedValueOnce({ok: false, error: 'test-error'})
    await act(async () => { app.startQueue(); await flush() })
    expect(app.session?.running).toBe(false)
    expect(app.session?.questions.map(q => q.status)).toEqual(['failed', 'pending'])
    await act(async () => { app.retryQuestion('q1'); await flush() })
    expect(vi.mocked(fillWithExtension).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q1', 'q1'])
  })

  it('skips terminal items and never restarts a completed queue implicitly', async () => {
    await mount(['pending', 'completed', 'skipped', 'pending'])
    await act(async () => { app.startQueue(); await flush() })
    await act(async () => { app.completeAndNext(); await flush() })
    await act(async () => { app.completeAndNext(); await flush() })
    await act(async () => { app.startQueue(); await flush() })
    expect(vi.mocked(fillWithExtension).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q1', 'q4'])
    expect(app.session?.running).toBe(false)
  })
})

describe('blank startup workspace', () => {
  it('opens a blank workspace while preserving the saved PDF and questions in history', async () => {
    const saved = {
      ...fixture(['completed', 'pending']),
      doc: { name: 'old-paper.pdf', kind: 'pdf' as const, size: 100, addedAt: '' },
    }
    await mountSaved([saved])
    expect(app.state.view).toBe('upload')
    expect(app.session?.id).not.toBe(saved.id)
    expect(app.session?.doc).toBeUndefined()
    expect(app.session?.questions).toEqual([])
    expect(app.queue).toEqual([])
    expect(app.activeQuestion).toBeNull()
    expect(app.state.sessions.find(s => s.id === saved.id)?.doc?.name).toBe('old-paper.pdf')
    await act(async () => { app.selectSession(saved.id) })
    expect(app.session?.doc?.name).toBe('old-paper.pdf')
    expect(app.session?.questions.map(q => q.status)).toEqual(['completed', 'pending'])
  })

  it('reuses an untouched blank default session instead of creating duplicates', async () => {
    const blank: Session = {
      ...fixture([]), id: 'empty-startup', name: 'New session', activeQuestionId: undefined,
    }
    await mountSaved([fixture(['pending']), blank])
    expect(app.session?.id).toBe(blank.id)
    expect(app.state.sessions).toHaveLength(2)
    expect(app.queue).toEqual([])
  })

  it('starts with one empty session on a fresh install', async () => {
    await mountSaved([])
    expect(app.state.sessions).toHaveLength(1)
    expect(app.session?.doc).toBeUndefined()
    expect(app.session?.questions).toEqual([])
  })

  it('drops tracking pointers that name a deleted question on reload', async () => {
    const saved = {
      ...fixture(['completed', 'pending']),
      activeQuestionId: 'gone',
      filledQuestionId: 'gone',
    }
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    expect(app.session?.activeQuestionId).toBe('q1')
    expect(app.session?.filledQuestionId).toBeUndefined()
  })
})

describe('automatic queue with a mocked extension', () => {
  async function connected() {
    for (let i = 0; i < 40 && app.state.extension.connection !== 'connected'; i++) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
    }
    expect(app.state.extension.connection).toBe('connected')
  }
  async function waitFor(check: () => boolean, timeoutMs = 9000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (check()) return
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
    }
    throw new Error('timed out waiting for the automatic queue')
  }
  function acceptAndComplete() {
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'completed', token: payload.token, tabId: 1,
    }))
  }

  it('advances only after each completion and never resends a question', async () => {
    await mount(['pending', 'pending'])
    await connected()
    acceptAndComplete()
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')))
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q1', 'q2'])
    expect(app.session?.running).toBe(false)
    expect(app.session?.autoMode).toBe(false)
  })

  it('stops on an uncertain completion without trying the next question', async () => {
    await mount(['pending', 'pending'])
    await connected()
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => ({
      ok: false, state: 'failed', error: 'conversation-changed', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions[0].status === 'failed' && !app.session?.running))
    expect(app.session?.questions.map((q) => q.status)).toEqual(['failed', 'pending'])
    expect(vi.mocked(submitAutomaticTurn)).toHaveBeenCalledTimes(1)
  })

  it('runs three questions in a row with no manual step', async () => {
    await mount(['pending', 'pending', 'pending'])
    await connected()
    acceptAndComplete()
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')), 15000)
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q1', 'q2', 'q3'])
    expect(app.session?.running).toBe(false)
  })

  it('runs five questions in order and sends each status read with its own ids', async () => {
    await mount(['pending', 'pending', 'pending', 'pending', 'pending'])
    await connected()
    let reads = 0
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    // Each answer needs several polls, so the queue must keep using the same token.
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: ++reads % 2 === 0 ? 'completed' : 'generating', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')), 25000)
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId))
      .toEqual(['q1', 'q2', 'q3', 'q4', 'q5'])
    expect(vi.mocked(readAutomaticTurn).mock.calls.every(([payload]) =>
      payload.sessionId === 'session-test' && Boolean(payload.questionId))).toBe(true)
    expect(app.session?.running).toBe(false)
  }, 30000)

  it('does not resend a question whose recorded attempt never left the page', async () => {
    const saved = fixture(['failed', 'pending'])
    saved.questions[0].auto = { runId: 'run-old', token: 'token-old', tabId: 1, submittedAt: '' }
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    // Only the reload reconcile sees the unsent record; later polls complete.
    vi.mocked(readAutomaticTurn).mockResolvedValueOnce({
      ok: false, state: 'failed', error: 'turn-not-submitted-check-chat', submitted: false,
    })
    acceptAndComplete()
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')))
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q1', 'q2'])
  })

  it('marks a previously submitted question completed instead of resending it', async () => {
    const saved = fixture(['failed', 'pending'])
    saved.questions[0].auto = { runId: 'run-old', token: 'token-old', tabId: 1, submittedAt: '' }
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'completed', token: payload.token, tabId: 1,
    }))
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')))
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q2'])
  })

  it('keeps an unknown submitted turn paused without resending it and still runs pending questions', async () => {
    const saved = fixture(['failed', 'pending'])
    saved.questions[0].auto = { runId: 'run-old', token: 'token-old', tabId: 1, submittedAt: '' }
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => payload.questionId === 'q1'
      ? { ok: false, state: 'failed', error: 'turn-not-found-check-chat' }
      : { ok: true, state: 'completed', token: payload.token, tabId: 1 })
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions[1].status === 'completed' && !app.session?.running))
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q2'])
    expect(app.session?.questions[0].status).toBe('paused')
    expect(app.session?.questions[0].auto?.token).toBe('token-old')
    expect(app.session?.questions[0].error).toContain('Outcome unknown')
  })

  it('releases the extension guard on an explicit reset so the queue can run again', async () => {
    const saved = fixture(['failed', 'pending'])
    saved.questions[0].auto = { runId: 'run-old', token: 'token-old', tabId: 1, submittedAt: '' }
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await act(async () => { await app.resetInterruptedQuestions() })
    expect(vi.mocked(releaseAutomaticTurn)).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'token-old', questionId: 'q1' }),
    )
    expect(app.session?.questions[0].status).toBe('pending')
    expect(app.session?.questions[0].auto).toBeUndefined()
  })

  it('pauses after the current answer and resumes on Auto Start', async () => {
    await mount(['pending', 'pending'])
    await connected()
    let reads = 0
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: ++reads === 1 ? 'generating' : 'completed', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => vi.mocked(submitAutomaticTurn).mock.calls.length === 1)
    await act(async () => { app.pauseQueue() })
    await waitFor(() => Boolean(app.session?.questions[0].status === 'completed' && !app.session?.running))
    expect(vi.mocked(submitAutomaticTurn)).toHaveBeenCalledTimes(1)
    expect(app.session?.questions[1].status).toBe('pending')
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions[1].status === 'completed'))
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q1', 'q2'])
  }, 20000)
})

describe('interrupted question recovery', () => {
  it('resets only selected interrupted items, preserving notes and terminal items without sending', async () => {
    const saved = fixture(['completed', 'failed', 'paused', 'skipped', 'failed', 'pending'])
    saved.questions[0].answer = 'Existing completed note'
    saved.questions[1].answer = 'Existing draft note'
    saved.questions[4].selected = false
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id); app.resetInterruptedQuestions() })
    expect(app.session?.questions.map(q => q.status)).toEqual(['completed', 'pending', 'pending', 'skipped', 'failed', 'pending'])
    expect(app.session?.questions[0].answer).toBe('Existing completed note')
    expect(app.session?.questions[1].answer).toBe('Existing draft note')
    expect(app.session?.activeQuestionId).toBe('q2')
    expect(fillWithExtension).not.toHaveBeenCalled()
  })
})

describe('deleted and interrupted questions', () => {
  async function connected() {
    for (let i = 0; i < 40 && app.state.extension.connection !== 'connected'; i++) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
    }
    expect(app.state.extension.connection).toBe('connected')
  }
  async function waitFor(check: () => boolean, timeoutMs = 9000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (check()) return
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
    }
    throw new Error('timed out waiting for the automatic queue')
  }
  function submitted(statuses: QuestionStatus[], autoFor = 'q1') {
    const saved = fixture(statuses)
    const target = saved.questions.find((q) => q.id === autoFor)
    if (target) target.auto = { runId: 'run-old', token: 'token-old', tabId: 1, submittedAt: '' }
    return saved
  }
  /** Reconcile reports an unknown turn for q1; every other question settles. */
  async function runWithUnknownFirstTurn() {
    await connected()
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => payload.questionId === 'q1'
      ? { ok: false, state: 'failed', error: 'turn-not-found-check-chat' }
      : { ok: true, state: 'completed', token: payload.token, tabId: 1 })
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions[1]?.status === 'completed' && !app.session?.running))
  }

  it('deletes an interrupted question without stale tracking and releases its guard', async () => {
    const saved = submitted(['failed', 'pending', 'completed'])
    saved.autoPendingId = 'q1'
    saved.filledQuestionId = 'q1'
    saved.questions[2].answer = 'Kept note'
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await act(async () => { app.deleteQuestion('q1'); await flush() })
    expect(app.session?.questions.map((q) => q.id)).toEqual(['q2', 'q3'])
    expect(app.session?.activeQuestionId).toBe('q2')
    expect(app.session?.filledQuestionId).toBeUndefined()
    expect(app.session?.autoPendingId).toBeUndefined()
    expect(app.session?.questions[1].answer).toBe('Kept note')
    expect(app.session?.questions[1].status).toBe('completed')
    expect(vi.mocked(releaseAutomaticTurn)).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'token-old', questionId: 'q1' }),
    )
    expect(vi.mocked(submitAutomaticTurn)).not.toHaveBeenCalled()
    expect(vi.mocked(fillWithExtension)).not.toHaveBeenCalled()
  })

  it('resolves an unknown turn as answered without resending it', async () => {
    const saved = submitted(['failed', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await runWithUnknownFirstTurn()
    expect(app.session?.questions[0].status).toBe('paused')
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q2'])
    await act(async () => { app.resolveQuestion('q1', 'answered'); await flush() })
    expect(app.session?.questions[0].status).toBe('completed')
    expect(app.session?.questions[0].auto).toBeUndefined()
    expect(app.session?.questions[1].status).toBe('completed')
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q2'])
  })

  it('retries an unknown question only after the user confirms it was not sent', async () => {
    const saved = submitted(['failed', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await runWithUnknownFirstTurn()
    const confirm = vi.spyOn(window, 'confirm')
    confirm.mockReturnValue(false)
    await act(async () => { app.resolveQuestion('q1', 'retry'); await flush() })
    expect(app.session?.questions[0].status).toBe('paused')
    expect(vi.mocked(releaseAutomaticTurn)).not.toHaveBeenCalled()
    expect(vi.mocked(fillWithExtension)).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    await act(async () => { app.resolveQuestion('q1', 'retry'); await flush() })
    expect(vi.mocked(releaseAutomaticTurn)).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'token-old', questionId: 'q1' }),
    )
    expect(vi.mocked(fillWithExtension).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q1'])
    expect(app.session?.questions[0].status).toBe('processing')
    expect(app.session?.questions[0].auto).toBeUndefined()
    expect(app.session?.questions[1].status).toBe('completed')
    confirm.mockRestore()
  })
})

describe('run authorization, delayed reconciliation and tracking cleanup', () => {
  async function connected() {
    for (let i = 0; i < 40 && app.state.extension.connection !== 'connected'; i++) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
    }
    expect(app.state.extension.connection).toBe('connected')
  }
  async function waitFor(check: () => boolean, timeoutMs = 9000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (check()) return
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
    }
    throw new Error('timed out waiting for the automatic queue')
  }
  function submitted(statuses: QuestionStatus[]) {
    const saved = fixture(statuses)
    saved.questions[0].auto = { runId: 'run-old', token: 'token-old', tabId: 1, submittedAt: '' }
    return saved
  }

  it('uses one approved run id for reconcile and every later submit', async () => {
    const saved = submitted(['failed', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    const statusRuns: string[] = []
    const submitRuns: string[] = []
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => {
      statusRuns.push(payload.runId)
      return { ok: true, state: 'completed', token: payload.token, tabId: 1 }
    })
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => {
      submitRuns.push(payload.runId)
      return { ok: true, state: 'waiting', token: payload.token, tabId: 1 }
    })
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions[1].status === 'completed' && !app.session?.running))
    expect(submitRuns).toHaveLength(1)
    expect(new Set([...statusRuns, ...submitRuns]).size).toBe(1)
    expect(statusRuns[0]).not.toBe('run-old')
  })

  it('waits for a delayed earlier answer instead of failing the queue', async () => {
    const saved = submitted(['failed', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    let reads = 0
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => {
      if (payload.questionId === 'q1') {
        reads++
        return reads === 1
          ? { ok: true, state: 'generating', token: payload.token, tabId: 1 }
          : { ok: true, state: 'completed', token: payload.token, tabId: 1 }
      }
      return { ok: true, state: 'completed', token: payload.token, tabId: 1 }
    })
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')), 15000)
    expect(reads).toBe(2)
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q2'])
  }, 25000)

  it('keeps completed answers and progress when an interrupted queue runs again', async () => {
    const saved = fixture(['completed', 'failed', 'pending'])
    saved.questions[0].answer = 'Finished note'
    saved.questions[1].auto = { runId: 'run-old', token: 'token-old', tabId: 1, submittedAt: '' }
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => {
      if (payload.questionId === 'q2') {
        return { ok: false, state: 'failed', error: 'turn-not-found-check-chat' }
      }
      return { ok: true, state: 'completed', token: payload.token, tabId: 1 }
    })
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions[2].status === 'completed' && !app.session?.running))
    expect(app.session?.questions[0].status).toBe('completed')
    expect(app.session?.questions[0].answer).toBe('Finished note')
    expect(app.session?.questions[1].status).toBe('paused')
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q3'])
  }, 20000)

  it('starts only one run when Auto Start is pressed again during the run', async () => {
    await mount(['pending', 'pending', 'pending'])
    await connected()
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'completed', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue(); app.startAutoQueue(); app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')))
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId))
      .toEqual(['q1', 'q2', 'q3'])
  }, 20000)

  it('clears the tracking of a skipped interrupted question and releases its guard', async () => {
    const saved = submitted(['failed', 'pending'])
    saved.filledQuestionId = 'q1'
    saved.autoPendingId = 'q1'
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await act(async () => { app.resolveQuestion('q1', 'skip'); await flush() })
    expect(app.session?.questions[0].status).toBe('skipped')
    expect(app.session?.questions[0].auto).toBeUndefined()
    expect(app.session?.filledQuestionId).toBeUndefined()
    expect(app.session?.autoPendingId).toBeUndefined()
    expect(vi.mocked(releaseAutomaticTurn)).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'token-old', questionId: 'q1' }),
    )
  })

  it('pauses an edited submitted question and keeps its token', async () => {
    const saved = submitted(['failed'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await act(async () => { app.updateQuestion('q1', { text: 'New wording' }); await flush() })
    expect(app.session?.questions[0].text).toBe('New wording')
    expect(app.session?.questions[0].status).toBe('paused')
    expect(app.session?.questions[0].auto?.token).toBe('token-old')
    expect(app.session?.questions[0].error).toContain('changed after it was submitted')
  })

  it('continues in a new chat after a conversation length limit', async () => {
    const saved = fixture(['completed', 'pending', 'pending'])
    saved.questions[0].answer = 'Kept note'
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    let q2Reads = 0
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => {
      if (payload.questionId !== 'q2') return { ok: true, state: 'completed', token: payload.token, tabId: 1 }
      q2Reads++
      return q2Reads === 1
        ? { ok: false, error: 'turn-not-recorded' }
        : { ok: true, state: 'completed', token: payload.token, tabId: 1 }
    })
    vi.mocked(submitAutomaticTurn)
      .mockResolvedValueOnce({ ok: false, error: 'conversation-context-limit' })
      .mockImplementation(async (payload) => ({ ok: true, state: 'waiting', token: payload.token, tabId: 1 }))
    vi.mocked(openNewChat).mockResolvedValue({ ok: true, ready: true, conversation: '/c/new' })
    await act(async () => { app.updateSettings({ autoRollover: true }); await flush() })
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')))
    expect(vi.mocked(openNewChat)).toHaveBeenCalledTimes(1)
    const ids = vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)
    expect(ids.filter((id) => id === 'q2')).toHaveLength(2)
    expect(app.session?.questions[0].answer).toBe('Kept note')
  }, 20000)

  it('supports two conversation rollovers in one run without repeating questions', async () => {
    const saved = fixture(['pending', 'pending', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    const submits: Record<string, number> = {}
    const limitedTokens = new Set<string>()
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => {
      submits[payload.questionId] = (submits[payload.questionId] || 0) + 1
      if ((payload.questionId === 'q1' || payload.questionId === 'q2') && submits[payload.questionId] === 1) {
        limitedTokens.add(payload.token)
        return { ok: false, error: 'conversation-context-limit' }
      }
      return { ok: true, state: 'waiting', token: payload.token, tabId: 1 }
    })
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => {
      if (limitedTokens.has(payload.token)) return { ok: false, error: 'turn-not-recorded' }
      return { ok: true, state: 'completed', token: payload.token, tabId: 1 }
    })
    vi.mocked(openNewChat).mockResolvedValue({ ok: true, ready: true, conversation: '/c/new' })
    await act(async () => { app.updateSettings({ autoRollover: true }); await flush() })
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')))
    expect(vi.mocked(openNewChat)).toHaveBeenCalledTimes(2)
    expect(submits).toEqual({ q1: 2, q2: 2, q3: 1 })
  }, 30000)

  it('holds a full-conversation question as pending when automatic New Chat is off', async () => {
    const saved = fixture(['completed', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    vi.mocked(submitAutomaticTurn).mockResolvedValue({ ok: false, error: 'conversation-context-limit' })
    vi.mocked(readAutomaticTurn).mockResolvedValue({ ok: false, error: 'turn-not-recorded' })
    await act(async () => { app.updateSettings({ autoRollover: false }); await flush() })
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(!app.session?.running))
    expect(vi.mocked(openNewChat)).not.toHaveBeenCalled()
    expect(app.session?.questions[1].status).toBe('pending')
    expect(app.session?.questions[1].error).toContain('length limit')
    expect(app.session?.questions[1].auto).toBeUndefined()
  }, 20000)

  it('sends the unsent question once after a manual New Chat, without a retry step', async () => {
    const saved = fixture(['pending', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    vi.mocked(submitAutomaticTurn).mockResolvedValueOnce({ ok: false, error: 'conversation-context-limit' })
    vi.mocked(readAutomaticTurn).mockResolvedValue({ ok: false, error: 'turn-not-recorded' })
    await act(async () => { app.updateSettings({ autoRollover: false }); await flush() })
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(!app.session?.running))
    expect(app.session?.questions[0].status).toBe('pending')
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q1'])
    // The user opens a new ChatGPT chat by hand, then presses Auto Start again.
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'completed', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')))
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q1', 'q1', 'q2'])
    expect(vi.mocked(openNewChat)).not.toHaveBeenCalled()
  }, 20000)

  it('pauses on a service usage limit and never opens a new chat', async () => {
    const saved = fixture(['completed', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    vi.mocked(submitAutomaticTurn).mockResolvedValue({ ok: false, error: 'service-restriction: usage limit reached' })
    vi.mocked(readAutomaticTurn).mockResolvedValue({ ok: false, error: 'turn-not-recorded' })
    await act(async () => { app.updateSettings({ autoRollover: true }); app.startAutoQueue() })
    await waitFor(() => Boolean(!app.session?.running))
    expect(vi.mocked(openNewChat)).not.toHaveBeenCalled()
    expect(app.session?.questions[1].status).toBe('paused')
  }, 20000)

  it('asks for confirmation when the last prompt may already be in the conversation', async () => {
    const saved = fixture(['completed', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    vi.mocked(submitAutomaticTurn).mockResolvedValue({ ok: false, error: 'conversation-context-limit' })
    vi.mocked(readAutomaticTurn).mockResolvedValue({ ok: true, state: 'generating', token: 'token-q2', tabId: 1 })
    await act(async () => { app.updateSettings({ autoRollover: true }); await flush() })
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(!app.session?.running))
    expect(vi.mocked(openNewChat)).not.toHaveBeenCalled()
    expect(app.session?.questions[1].status).toBe('paused')
    expect(app.session?.questions[1].error).toContain('may already be in the conversation')
    expect(vi.mocked(submitAutomaticTurn).mock.calls.filter(([payload]) => payload.questionId === 'q2')).toHaveLength(1)
  }, 20000)

  it('keeps a prompt from another conversation paused instead of resending it', async () => {
    const saved = submitted(['failed', 'pending', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => (
      payload.questionId === 'q1'
        ? { ok: true, state: 'failed', error: 'turn-elsewhere', token: payload.token, tabId: 1 }
        : { ok: true, state: 'completed', token: payload.token, tabId: 1 }
    ))
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'waiting', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions[2].status === 'completed' && !app.session?.running))
    expect(app.session?.questions[0].status).toBe('paused')
    expect(app.session?.questions[0].error).toContain('different ChatGPT conversation')
    expect(app.session?.questions[0].auto?.token).toBe('token-old')
    expect(vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)).toEqual(['q2', 'q3'])
  }, 20000)

  it('releases old guards when the queue statuses are reset', async () => {
    const saved = submitted(['failed', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await act(async () => { app.resetStatuses(false); await flush() })
    expect(app.session?.questions.map((q) => q.status)).toEqual(['pending', 'pending'])
    expect(app.session?.questions.every((q) => q.auto === undefined)).toBe(true)
    expect(vi.mocked(releaseAutomaticTurn)).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'token-old', questionId: 'q1' }),
    )
  })
})

describe('seventy-seven question simulated paper', () => {
  async function connected() {
    for (let i = 0; i < 40 && app.state.extension.connection !== 'connected'; i++) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
    }
    expect(app.state.extension.connection).toBe('connected')
  }
  async function waitFor(check: () => boolean, timeoutMs = 90000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (check()) return
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
    }
    throw new Error('timed out waiting for the long automatic run')
  }

  it('completes 77 questions through rollovers, a preference pause, a connection loss and an interrupted turn', async () => {
    const saved: Session = {
      ...fixture(Array(77).fill('pending') as QuestionStatus[]),
      id: 'session-long', activeQuestionId: 'q1',
    }
    // Three extraction flags: they must never be sent automatically.
    for (const id of ['q10', 'q40', 'q70']) {
      const question = saved.questions.find((q) => q.id === id)!
      question.needsReview = true
      question.reviewReason = 'Standalone link — not a question.'
    }
    // A question left unverifiable by an earlier page reload.
    const interrupted = saved.questions.find((q) => q.id === 'q60')!
    interrupted.status = 'paused'
    interrupted.auto = { runId: 'run-before-reload', token: 'token-interrupted', tabId: 1, submittedAt: '' }

    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()

    const attempts = new Map<string, number>()
    const submits: string[] = []
    const reads = new Map<string, number>()
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => {
      const count = (attempts.get(payload.questionId) ?? 0) + 1
      attempts.set(payload.questionId, count)
      submits.push(payload.questionId)
      if ((payload.questionId === 'q20' || payload.questionId === 'q55') && count === 1) {
        return { ok: false, error: 'conversation-context-limit' }
      }
      // One temporary bridge failure. The prompt did land in ChatGPT.
      if (payload.questionId === 'q45' && count === 1) {
        return { ok: false, error: 'extension-unreachable' }
      }
      return { ok: true, state: 'waiting', token: payload.token, tabId: 1 }
    })
    const readCount = (id: string) => {
      const count = (reads.get(id) ?? 0) + 1
      reads.set(id, count)
      return count
    }
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => {
      const count = readCount(payload.questionId)
      if (payload.questionId === 'q60') {
        return { ok: false, state: 'failed', error: 'turn-not-found-check-chat' }
      }
      if (payload.questionId === 'q30' && count === 1) {
        return { ok: true, state: 'failed', error: 'preference-choice-required', token: payload.token, tabId: 1 }
      }
      if ((payload.questionId === 'q20' || payload.questionId === 'q55') && count === 1) {
        return { ok: false, state: 'failed', error: 'turn-not-found-check-chat' }
      }
      return { ok: true, state: 'completed', token: payload.token, tabId: 1 }
    })
    vi.mocked(openNewChat).mockResolvedValue({ ok: true, ready: true, conversation: '/c/new' })
    await act(async () => { app.updateSettings({ autoRollover: true }); await flush() })

    // Phase 1: the run stops at the response preference screen.
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(!app.session?.running))
    expect(app.session?.questions.find((q) => q.id === 'q30')?.status).toBe('paused')
    expect(app.session?.questions.find((q) => q.id === 'q30')?.error).toContain('choose between responses')
    expect(app.session?.questions.filter((q) => q.status === 'completed').length).toBeGreaterThan(20)
    expect(vi.mocked(openNewChat)).toHaveBeenCalledTimes(1)

    // The user settles the preference question in ChatGPT and keeps the progress.
    await act(async () => { app.resolveQuestion('q30', 'answered'); await flush() })

    // Phase 2: the next run stops on the temporary connection failure.
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(!app.session?.running))
    expect(app.session?.questions.find((q) => q.id === 'q45')?.status).toBe('failed')
    expect(app.session?.questions.find((q) => q.id === 'q45')?.auto?.token).toBeTruthy()

    // Phase 3: reconcile finds the landed answer, then the rest of the paper runs.
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(!app.session?.running), 90000)

    const questions = app.session!.questions
    const byId = (id: string) => questions.find((q) => q.id === id)!
    expect(vi.mocked(openNewChat)).toHaveBeenCalledTimes(2)
    expect(byId('q45').status).toBe('completed')
    expect(byId('q60').status).toBe('paused')
    expect(byId('q60').auto?.token).toBe('token-interrupted')
    for (const id of ['q10', 'q40', 'q70']) {
      expect(submits).not.toContain(id)
      expect(byId(id).needsReview).toBe(true)
      expect(byId(id).status).toBe('pending')
    }
    expect(questions.filter((q) => q.status === 'completed')).toHaveLength(73)
    expect(questions.filter((q) => q.status === 'pending')).toHaveLength(3)
    expect(questions.filter((q) => q.status === 'paused')).toHaveLength(1)
    // 73 sendable questions, plus one extra attempt for each of the two rollovers.
    expect(submits).toHaveLength(75)
    expect(submits.filter((id) => id === 'q20')).toHaveLength(2)
    expect(submits.filter((id) => id === 'q55')).toHaveLength(2)
    expect(submits.filter((id) => id === 'q45')).toHaveLength(1)
    expect(new Set(submits).size).toBe(73)
    expect(app.session?.running).toBe(false)
  }, 240000)
})

describe('chat readiness and status synchronization', () => {
  async function connected() {
    for (let i = 0; i < 40 && app.state.extension.connection !== 'connected'; i++) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
    }
    expect(app.state.extension.connection).toBe('connected')
  }
  async function waitFor(check: () => boolean, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (check()) return
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 25)) })
    }
    throw new Error('timed out waiting for the queue state')
  }

  it('waits for a slow composer instead of stopping the queue', async () => {
    await mount(['pending', 'pending'])
    await connected()
    const attempts: string[] = []
    vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => {
      attempts.push(payload.questionId)
      if (payload.questionId === 'q1' && attempts.filter((id) => id === 'q1').length <= 2) {
        return { ok: false, error: 'composer-not-found' }
      }
      return { ok: true, state: 'waiting', token: payload.token, tabId: 1 }
    })
    vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => ({
      ok: true, state: 'completed', token: payload.token, tabId: 1,
    }))
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')))
    expect(attempts.filter((id) => id === 'q1')).toHaveLength(3)
    expect(attempts.filter((id) => id === 'q2')).toHaveLength(1)
    expect(app.session?.running).toBe(false)
    expect(app.session?.questions.some((q) => q.status === 'processing')).toBe(false)
  }, 25000)

  it('shows an interrupted tracked turn as paused, never as Processing', async () => {
    const saved = fixture(['processing', 'pending'])
    saved.questions[0].auto = { runId: 'run-old', token: 'token-old', tabId: 1, submittedAt: '' }
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    expect(app.session?.running).toBe(false)
    expect(app.session?.questions[0].status).toBe('paused')
    expect(app.session?.questions[0].auto?.token).toBe('token-old')
    expect(app.session?.questions.some((q) => q.status === 'processing')).toBe(false)
  })

  it('follows the tab that answered the new chat', async () => {
    const saved = fixture(['completed', 'pending'])
    await mountSaved([saved])
    await act(async () => { app.selectSession(saved.id) })
    await connected()
    vi.mocked(submitAutomaticTurn)
      .mockResolvedValueOnce({ ok: false, error: 'conversation-context-limit' })
      .mockImplementation(async (payload) => ({ ok: true, state: 'waiting', token: payload.token, tabId: 9 }))
    vi.mocked(readAutomaticTurn)
      .mockResolvedValueOnce({ ok: false, error: 'turn-not-recorded' })
      .mockImplementation(async (payload) => ({ ok: true, state: 'completed', token: payload.token, tabId: 9 }))
    vi.mocked(openNewChat).mockResolvedValue({ ok: true, ready: true, conversation: '/c/new', tabId: 9 })
    await act(async () => { app.updateSettings({ autoRollover: true }); await flush() })
    await act(async () => { app.startAutoQueue() })
    await waitFor(() => Boolean(app.session?.questions.every((q) => q.status === 'completed')))
    const calls = vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload)
    expect(calls.filter((payload) => payload.questionId === 'q2')).toHaveLength(2)
    expect(calls[calls.length - 1].tabId).toBe(9)
    expect(app.session?.running).toBe(false)
  }, 25000)
})
