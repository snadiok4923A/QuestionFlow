// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProvider, useApp, type AppContextValue } from './AppStore'
import { DEFAULT_INSTRUCTIONS, type Session } from '../types'
import {
  submitAutomaticTurn,
  readAutomaticTurn,
  readTurnAnswer,
  fetchNotesStatus,
  ensureChapterNote,
  deliverChapterEntry,
} from '../lib/extension/bridge'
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
  readTurnAnswer: vi.fn(async () => ({ ok: true, text: 'Answer text', html: '<p>Answer text</p>' })),
  fetchNotesStatus: vi.fn(async () => ({ ok: true, ready: true, hasBoard: true, boardTitle: 'Cloud' })),
  ensureChapterNote: vi.fn(async (payload: { chapterKey: string }) => ({
    ok: true, action: 'chapter-created', chapterKey: payload.chapterKey, nodeId: `node-${payload.chapterKey}`, entryCount: 0,
  })),
  deliverChapterEntry: vi.fn(async (payload: { chapterKey: string; questionId: string }) => ({
    ok: true, action: 'appended', chapterKey: payload.chapterKey, nodeId: `node-${payload.chapterKey}`,
    entryCount: 1, childNodeId: `child-${payload.questionId}`,
  })),
  listThoughtFlowChapters: vi.fn(async () => ({ ok: true, nodes: [] })),
}))

let app: AppContextValue
let root: Root
let host: HTMLDivElement
function Probe() { app = useApp(); return null }
const flush = async () => { await Promise.resolve(); await Promise.resolve() }

function chapterFixture(): Session {
  const chapterDefs = [
    { number: 1, name: 'Introduction', counts: 3, mode: 'linked' as const },
    { number: 2, name: 'Virtualization', counts: 2, mode: 'single' as const },
    { number: 3, name: 'Cloud Security', counts: 4, mode: 'linked' as const },
    { number: 4, name: 'Cloud Storage', counts: 2, mode: 'single' as const },
  ]
  const groups = chapterDefs.map((def, index) => ({
    id: `g${def.number}`,
    name: `Chapter ${def.number}`,
    answerMode: 'separate' as const,
    chapter: {
      enabled: true,
      number: def.number,
      name: def.name,
      mode: def.mode,
      key: `session-chapters:group:g${def.number}`,
    },
    _count: def.counts,
    _index: index,
  }))
  let q = 0
  const questions: Session['questions'] = []
  for (const group of groups) {
    for (let i = 0; i < group._count; i += 1) {
      q += 1
      questions.push({
        id: `q${q}`,
        text: `Question ${q}`,
        number: String(q),
        status: 'pending',
        selected: true,
        answer: '',
        confidence: 1,
        groupId: group.id,
      })
    }
  }
  return {
    id: 'session-chapters',
    name: 'Cloud',
    createdAt: '',
    updatedAt: '',
    running: false,
    activeQuestionId: 'q1',
    instructions: DEFAULT_INSTRUCTIONS,
    questions,
    groups: groups.map(({ _count, _index, ...group }) => group),
  }
}

async function mount() {
  vi.mocked(loadSessions).mockResolvedValue([chapterFixture()])
  await act(async () => {
    root.render(createElement(AppProvider, { children: createElement(Probe) }))
    await flush()
  })
  await act(async () => { app.selectSession('session-chapters') })
  expect(app.state.ready).toBe(true)
  for (let i = 0; i < 60 && app.state.extension.connection !== 'connected'; i += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
  }
  await act(async () => { app.updateSettings({ notesToThoughtFlow: true }) })
}

async function waitFor(check: () => boolean, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (check()) return
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)) })
  }
  throw new Error('timed out waiting for chapter run')
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  vi.mocked(submitAutomaticTurn).mockImplementation(async (payload) => ({
    ok: true, state: 'waiting', token: payload.token, tabId: 1,
  }))
  vi.mocked(readAutomaticTurn).mockImplementation(async (payload) => ({
    ok: true, state: 'completed', token: payload.token, tabId: 1,
  }))
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

describe('chapter-wise automation', () => {
  it('processes four chapters in order, saves each answer to its chapter and continues to the end', async () => {
    await mount()
    await act(async () => { app.startAllChapters() })
    await waitFor(() => app.session?.chapterRun?.status === 'completed' && !app.session?.running)

    const order = vi.mocked(submitAutomaticTurn).mock.calls.map(([payload]) => payload.questionId)
    expect(order).toEqual(['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10', 'q11'])

    const ensuredKeys = vi.mocked(ensureChapterNote).mock.calls.map(([payload]) => (payload as { chapterKey: string }).chapterKey)
    expect(Array.from(new Set(ensuredKeys))).toEqual([
      'session-chapters:group:g1',
      'session-chapters:group:g2',
      'session-chapters:group:g3',
      'session-chapters:group:g4',
    ])
    const deliveries = vi.mocked(deliverChapterEntry).mock.calls.map(([payload]) => payload as {
      questionId: string; chapterKey: string; structure?: string; chapterTitle: string; order: number
    })
    expect(deliveries).toHaveLength(11)
    expect(deliveries.slice(0, 3).map((item) => item.chapterKey)).toEqual([
      'session-chapters:group:g1',
      'session-chapters:group:g1',
      'session-chapters:group:g1',
    ])
    expect(deliveries.find((item) => item.questionId === 'q1')?.structure).toBe('linked')
    expect(deliveries.find((item) => item.questionId === 'q4')?.structure).toBe('single')
    expect(deliveries.find((item) => item.questionId === 'q4')?.chapterTitle).toBe('Chapter 2 — Virtualization')

    const run = app.session?.chapterRun
    expect(run?.chapters.map((chapter) => chapter.title)).toEqual([
      'Chapter 1 — Introduction',
      'Chapter 2 — Virtualization',
      'Chapter 3 — Cloud Security',
      'Chapter 4 — Cloud Storage',
    ])
    expect(run?.chapters.map((chapter) => chapter.status)).toEqual([
      'completed', 'completed', 'completed', 'completed',
    ])
    expect(run?.chapters.map((chapter) => chapter.saved)).toEqual([3, 2, 4, 2])
    expect(app.session?.questions.every((q) => q.status === 'completed')).toBe(true)
    expect(vi.mocked(readTurnAnswer)).toHaveBeenCalledTimes(11)
    expect(vi.mocked(fetchNotesStatus)).toHaveBeenCalled()
  }, 30000)

  it('creates selected chapters and keeps order when questions are grouped', async () => {
    await mount()
    await act(async () => {
      app.applyInstructions('Make questions 1-3 Chapter 5: Basics\nGroup questions 4 and 5')
    })
    const basics = app.session?.groups?.find((group) => group.chapter?.number === 5)
    expect(basics?.chapter?.name).toBe('Basics')
    const plain = app.session?.groups?.find((group) => group.name.startsWith('Group '))
    expect(plain).toBeTruthy()
    expect(app.session?.questions.slice(0, 3).map((q) => q.groupId)).toEqual([basics?.id, basics?.id, basics?.id])
    expect(app.session?.questions.slice(3, 5).map((q) => q.groupId)).toEqual([plain?.id, plain?.id])
    expect(app.session?.questions.map((q) => q.id)).toEqual(['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10', 'q11'])
    // Undo restores the grouping snapshot.
    await act(async () => { app.undoGrouping() })
    expect(app.session?.groups?.some((group) => group.chapter?.number === 5)).toBe(false)
    expect(app.session?.questions.slice(0, 3).map((q) => q.groupId)).toEqual(['g1', 'g1', 'g1'])
    expect(app.session?.questions.slice(3, 5).map((q) => q.groupId)).toEqual(['g2', 'g2'])
  })
})
