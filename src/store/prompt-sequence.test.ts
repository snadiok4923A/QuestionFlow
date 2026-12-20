// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

vi.mock('../lib/db', () => ({
  loadSessions: vi.fn(async () => []),
  saveSessions: vi.fn(async () => undefined),
  saveFile: vi.fn(async () => undefined),
  deleteSession: vi.fn(async () => undefined),
}))
vi.mock('../lib/extension/bridge', () => ({
  fillWithExtension: vi.fn(),
  fetchExtensionStatus: vi.fn(async () => ({ connection: 'missing', chatGptOpen: false, chatGptReady: false })),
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

const { promptForQuestion } = await import('./AppStore')
const { DEFAULT_INSTRUCTIONS, emptyQuestion } = await import('../types')
type Session = import('../types').Session

function session(): Session {
  return {
    id: 's1',
    name: 'Test',
    createdAt: '',
    updatedAt: '',
    running: false,
    instructions: DEFAULT_INSTRUCTIONS,
    questions: [
      emptyQuestion('One', { id: 'q1' }),
      emptyQuestion('Two', { id: 'q2' }),
      emptyQuestion('Three', { id: 'q3' }),
      emptyQuestion('Four', { id: 'q4' }),
    ],
    promptBlocks: [
      { id: 'b1', text: 'Answer in 5-mark format.', afterId: 'q1' },
      { id: 'b2', text: 'Answer in 10-mark format.', afterId: 'q2' },
    ],
  }
}

describe('sequence instructions in the outgoing prompt', () => {
  it('uses the default instructions above the first block', () => {
    const prompt = promptForQuestion(session(), session().questions[0])
    expect(prompt).not.toContain('Answer in 5-mark format.')
    expect(prompt).toContain('Answer in English.')
  })

  it('keeps the most recent block for each question below it', () => {
    const value = session()
    expect(promptForQuestion(value, value.questions[1])).toContain(
      'Sequence instruction for this question: Answer in 5-mark format.',
    )
    expect(promptForQuestion(value, value.questions[3])).toContain(
      'Sequence instruction for this question: Answer in 10-mark format.',
    )
  })

  it('gives every member of a group its own block across the boundary', () => {
    const value = session()
    value.groups = [{ id: 'g1', name: 'Group 1', answerMode: 'separate' }]
    value.questions = value.questions.map((question, index) =>
      index > 0 && index < 3 ? { ...question, groupId: 'g1' } : question,
    )
    const prompt = promptForQuestion(value, value.questions[1])
    expect(prompt).toContain('Question 1: Two')
    expect(prompt).toContain('Sequence instruction for this question: Answer in 5-mark format.')
    expect(prompt).toContain('Question 2: Three')
    expect(prompt).toContain('Sequence instruction for this question: Answer in 10-mark format.')
  })
})
