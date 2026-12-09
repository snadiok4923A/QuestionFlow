// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProvider, useApp, type AppContextValue } from './AppStore'
import { DEFAULT_INSTRUCTIONS, type Session, type QuestionStatus } from '../types'
import { fillWithExtension } from '../lib/extension/bridge'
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
async function mount(statuses: QuestionStatus[]) {
  vi.mocked(loadSessions).mockResolvedValue([fixture(statuses)])
  await act(async () => {
    root.render(createElement(AppProvider, { children: createElement(Probe) }))
    await flush()
  })
  expect(app.state.ready).toBe(true)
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
