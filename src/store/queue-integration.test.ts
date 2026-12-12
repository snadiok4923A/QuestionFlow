// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProvider, useApp, type AppContextValue } from './AppStore'
import { DEFAULT_INSTRUCTIONS, type Session, type QuestionStatus } from '../types'
import { fillWithExtension, submitAutomaticTurn, readAutomaticTurn, releaseAutomaticTurn } from '../lib/extension/bridge'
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
  releaseAutomaticTurn: vi.fn(async () => ({ ok: true })),
  onExtensionLost: vi.fn(() => () => undefined),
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
