import { describe, expect, it } from 'vitest'
import {
  applyStatus,
  canStart,
  clearAnswers,
  firstActionableId,
  nextActionableId,
  nextSelectedId,
  previousSelectedId,
  queueProgress,
  resetQueue,
  selectedQuestions,
} from './machine'
import type { Question, QuestionStatus } from '../../types'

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
})
