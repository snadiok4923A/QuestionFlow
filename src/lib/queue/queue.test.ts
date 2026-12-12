import { describe, expect, it } from 'vitest'
import {
  applyStatus,
  canStart,
  clearAnswers,
  firstActionableId,
  nextActionableId,
  nextSelectedId,
  openTurn,
  previousSelectedId,
  pruneSessionPointers,
  queueProgress,
  resetQueue,
  resolveQuestion,
  selectedQuestions,
} from './machine'
import { DEFAULT_INSTRUCTIONS, type Question, type QuestionStatus, type Session } from '../../types'

function makeQuestions(count: number): Question[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `q${i + 1}`,
    text: `Question ${i + 1}?`,
    status: 'pending' as QuestionStatus,
    selected: true,
    answer: '',
    confidence: 1,
  }))
}

describe('queue machine', () => {
  it('only counts selected questions', () => {
    const questions = makeQuestions(3)
    questions[1].selected = false
    expect(selectedQuestions(questions).map((q) => q.id)).toEqual(['q1', 'q3'])
  })

  it('reports progress for selected questions only', () => {
    const questions = makeQuestions(4)
    questions[1].selected = false
    questions[0].status = 'completed'
    questions[2].status = 'skipped'
    const progress = queueProgress(questions)
    expect(progress.total).toBe(3)
    expect(progress.completed).toBe(1)
    expect(progress.skipped).toBe(1)
    expect(progress.pending).toBe(1)
    expect(progress.done).toBe(2)
    expect(progress.percent).toBe(33)
  })

  it('finds the next pending question after the current one', () => {
    const questions = makeQuestions(4)
    questions[1].status = 'completed'
    expect(nextActionableId(questions, 'q1')).toBe('q3')
    expect(nextActionableId(questions)).toBe('q1')
  })

  it('treats paused and failed questions as actionable', () => {
    const questions = makeQuestions(3)
    questions[0].status = 'completed'
    questions[1].status = 'paused'
    expect(firstActionableId(questions)).toBe('q2')
    questions[1].status = 'failed'
    expect(nextActionableId(questions, 'q1')).toBe('q2')
  })

  it('never advances past the last selected question', () => {
    const questions = makeQuestions(2)
    questions[1].selected = false
    expect(nextSelectedId(questions, 'q1')).toBe('q1')
    expect(previousSelectedId(questions, 'q2')).toBe('q1')
  })

  it('keeps the active question when the next one is already skipped', () => {
    const questions = makeQuestions(3)
    questions[1].status = 'skipped'
    expect(nextSelectedId(questions, 'q1')).toBe('q2')
  })

  it('applies a status without touching other questions', () => {
    const questions = makeQuestions(2)
    const next = applyStatus(questions, 'q2', 'completed', { answer: 'done' })
    expect(next[1].status).toBe('completed')
    expect(next[1].answer).toBe('done')
    expect(next[0]).toEqual(questions[0])
  })

  it('resets statuses but keeps answers', () => {
    const questions = applyStatus(makeQuestions(2), 'q1', 'completed', { answer: 'keep me' })
    const reset = resetQueue(questions)
    expect(reset.every((q) => q.status === 'pending')).toBe(true)
    expect(reset[0].answer).toBe('keep me')
  })

  it('clears answers and statuses together', () => {
    const questions = applyStatus(makeQuestions(2), 'q1', 'completed', { answer: 'gone' })
    const cleared = clearAnswers(questions)
    expect(cleared[0].answer).toBe('')
    expect(cleared[0].status).toBe('pending')
    expect(cleared[0].answeredAt).toBeUndefined()
  })

  it('can start only when a question still needs work', () => {
    const questions = makeQuestions(2)
    expect(canStart(questions)).toBe(true)
    questions.forEach((q) => (q.status = 'completed'))
    expect(canStart(questions)).toBe(false)
  })

  it('drops session pointers that name a question which no longer exists', () => {
    const session: Session = {
      id: 's', name: 'S', createdAt: '', updatedAt: '',
      instructions: DEFAULT_INSTRUCTIONS, running: false,
      questions: makeQuestions(2),
      activeQuestionId: 'gone', filledQuestionId: 'gone', autoPendingId: 'gone',
    }
    const pruned = pruneSessionPointers(session)
    expect(pruned.activeQuestionId).toBe('q1')
    expect(pruned.filledQuestionId).toBeUndefined()
    expect(pruned.autoPendingId).toBeUndefined()
    expect(pruned.questions).toEqual(session.questions)
  })

  it('keeps a pointer that still names a live question', () => {
    const session: Session = {
      id: 's', name: 'S', createdAt: '', updatedAt: '',
      instructions: DEFAULT_INSTRUCTIONS, running: false,
      questions: makeQuestions(2), activeQuestionId: 'q2',
      filledQuestionId: 'q1', autoPendingId: 'q2',
    }
    expect(pruneSessionPointers(session)).toBe(session)
  })

  it('reports an open turn only before the question settles', () => {
    const [pending] = makeQuestions(1)
    expect(openTurn(pending)).toBe(false)
    pending.auto = { runId: 'r', token: 't', submittedAt: '' }
    expect(openTurn(pending)).toBe(true)
    pending.status = 'completed'
    expect(openTurn(pending)).toBe(false)
  })

  it('resolves an interrupted question without touching the others', () => {
    const questions = applyStatus(makeQuestions(3), 'q3', 'completed', { answer: 'keep' })
    questions[0].status = 'failed'
    questions[0].error = 'turn-not-found'
    questions[0].auto = { runId: 'r', token: 't', submittedAt: '' }
    const answered = resolveQuestion(questions, 'q1', 'answered')
    expect(answered[0].status).toBe('completed')
    expect(answered[0].error).toBeUndefined()
    expect(answered[0].auto).toBeUndefined()
    expect(answered[2].answer).toBe('keep')
    const retried = resolveQuestion(questions, 'q1', 'retry')
    expect(retried[0].status).toBe('pending')
    expect(retried[0].auto).toBeUndefined()
    const skipped = resolveQuestion(questions, 'q1', 'skip')
    expect(skipped[0].status).toBe('skipped')
    expect(skipped[0].auto).toBeUndefined()
  })
})
