// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProvider, useApp, type AppContextValue } from './AppStore'
import { DEFAULT_INSTRUCTIONS, type Question, type Session } from '../types'
import { loadSessions } from '../lib/db'
import { selectedIdsInView, visibleIds } from '../lib/questionSelection'

vi.mock('../lib/db', () => ({
  loadSessions: vi.fn(),
  saveSessions: vi.fn(async () => undefined),
  saveFile: vi.fn(async () => undefined),
  deleteSession: vi.fn(async () => undefined),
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

function fixture(): Session {
  const questions: Question[] = Array.from({ length: 78 }, (_, i) => ({
    id: `q${i + 1}`,
    text: `Question ${i + 1}`,
    status: i % 4 === 0 ? 'completed' : 'pending',
    selected: true,
    answer: i % 4 === 0 ? `Answer ${i + 1}` : '',
    confidence: 1,
    ...(i < 8 ? { needsReview: true } : {}),
    ...(i >= 20 && i < 24 ? { duplicateOf: 'q1' } : {}),
  }))
  return {
    id: 'session-test', name: 'Test', createdAt: '', updatedAt: '',
    running: false, activeQuestionId: 'q1', instructions: DEFAULT_INSTRUCTIONS,
    groups: [{ id: 'g1', name: 'Group 1', answerMode: 'separate' }],
    promptBlocks: [{ id: 'b1', text: 'Keep this', afterId: 'q10' }],
    questions: questions.map((q, i) => (i >= 8 && i < 11 ? { ...q, groupId: 'g1' } : q)),
  }
}

async function mount(session: Session) {
  vi.mocked(loadSessions).mockResolvedValue([session])
  await act(async () => {
    root.render(createElement(AppProvider, { children: createElement(Probe) }))
    await flush()
  })
  await act(async () => { app.selectSession(session.id) })
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

describe('filtered bulk delete through the store', () => {
  it('deletes only the 8 Review questions and undo restores all 78', async () => {
    const session = fixture()
    await mount(session)
    const reviewIds = selectedIdsInView(app.session!.questions, 'review')
    expect(reviewIds).toHaveLength(8)

    await act(async () => { app.deleteSelected(reviewIds); await flush() })
    expect(app.session!.questions).toHaveLength(70)
    expect(app.session!.questions.some((q) => reviewIds.includes(q.id))).toBe(false)
    expect(app.session!.questions.map((q) => q.id)).toEqual(
      session.questions.filter((q) => !reviewIds.includes(q.id)).map((q) => q.id),
    )
    expect(app.session!.groups).toEqual(session.groups)
    expect(app.session!.promptBlocks).toEqual(session.promptBlocks)
    expect(app.state.toasts.at(-1)?.action).toEqual({ id: 'undo-delete', label: 'Undo' })

    await act(async () => { app.undoDelete(); await flush() })
    expect(app.session!.questions).toEqual(session.questions)
  })

  it('scopes Select All and Deselect All to the active filter IDs', async () => {
    const session = fixture()
    await mount(session)
    const reviewIds = visibleIds(session.questions, 'review')

    await act(async () => { app.selectAll(false, reviewIds); await flush() })
    expect(app.session!.questions.filter((q) => q.selected)).toHaveLength(70)
    expect(app.session!.questions.filter((q) => q.needsReview).every((q) => !q.selected)).toBe(true)

    await act(async () => { app.selectAll(true, reviewIds); await flush() })
    expect(app.session!.questions.every((q) => q.selected)).toBe(true)
  })

  it('deletes only partially selected questions in the current filter and keeps groups valid', async () => {
    const session = fixture()
    await mount(session)
    await act(async () => { app.toggleSelect('q1'); await flush() })
    const reviewIds = selectedIdsInView(app.session!.questions, 'review')
    expect(reviewIds).toHaveLength(7)

    await act(async () => { app.deleteSelected(reviewIds); await flush() })
    expect(app.session!.questions).toHaveLength(71)
    expect(app.session!.questions.find((q) => q.id === 'q1')?.selected).toBe(false)
    expect(app.session!.questions.filter((q) => q.groupId === 'g1').map((q) => q.id)).toEqual([
      'q9',
      'q10',
      'q11',
    ])
    expect(app.session!.groups).toEqual(session.groups)
  })
})
