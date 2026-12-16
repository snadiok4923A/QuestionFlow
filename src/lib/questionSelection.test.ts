import { describe, expect, it } from 'vitest'
import type { Question, QuestionGroup, Session } from '../types'
import { DEFAULT_INSTRUCTIONS } from '../types'
import {
  filterQuestions,
  removeQuestionsFromSession,
  restoreDeletedQuestions,
  selectedIdsInView,
  selectedInView,
  visibleIds,
} from './questionSelection'

function makeQuestions(count: number): Question[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `q${i + 1}`,
    text: `Question ${i + 1}`,
    status: i % 6 === 0 ? 'completed' : 'pending',
    selected: true,
    answer: i % 6 === 0 ? `Answer ${i + 1}` : '',
    confidence: 1,
    ...(i < 8 ? { needsReview: true } : {}),
    ...(i >= 9 && i < 12 ? { duplicateOf: 'q1' } : {}),
  }))
}

function makeSession(questions: Question[], extra: Partial<Session> = {}): Session {
  return {
    id: 'session-test',
    name: 'Test',
    createdAt: '',
    updatedAt: '',
    questions,
    instructions: DEFAULT_INSTRUCTIONS,
    running: false,
    ...extra,
  }
}

describe('filtered selection and deletion', () => {
  it('removes only the 8 Review questions out of 78 and leaves 70 intact', () => {
    const questions = makeQuestions(78)
    const ids = selectedIdsInView(questions, 'review')
    expect(ids).toHaveLength(8)

    const { session, undo } = removeQuestionsFromSession(makeSession(questions), ids)
    expect(session.questions).toHaveLength(70)
    expect(session.questions.some((q) => ids.includes(q.id))).toBe(false)
    expect(session.questions.map((q) => q.id)).toEqual(
      questions.filter((q) => !ids.includes(q.id)).map((q) => q.id),
    )
    expect(session.questions.some((q) => q.needsReview)).toBe(false)
    expect(undo?.removed).toHaveLength(8)

    const restored = restoreDeletedQuestions(session, undo!)
    expect(restored.questions).toEqual(questions)
  })

  it('respects every filter and never includes hidden questions', () => {
    const questions = makeQuestions(78)
    questions[3].selected = false // hidden from Selected and review selection
    questions[20].selected = false // duplicate and unanswered, but deselected

    const selectedIds = selectedIdsInView(questions, 'selected')
    expect(selectedIds).toHaveLength(76)
    expect(selectedIds).not.toContain('q4')
    expect(selectedIds).not.toContain('q21')

    const duplicateIds = selectedIdsInView(questions, 'duplicates')
    expect(duplicateIds).toEqual(['q10', 'q11', 'q12'])

    const unansweredIds = selectedIdsInView(questions, 'unanswered')
    expect(unansweredIds).not.toContain('q21')
    expect(unansweredIds.every((id) => !questions.find((q) => q.id === id)?.answer)).toBe(true)

    for (const filter of ['selected', 'review', 'duplicates', 'unanswered'] as const) {
      const ids = selectedIdsInView(questions, filter)
      const { session } = removeQuestionsFromSession(makeSession(questions), ids)
      expect(session.questions).toHaveLength(78 - ids.length)
      expect(session.questions.some((q) => ids.includes(q.id))).toBe(false)
      const remaining = session.questions.map((q) => q.id)
      expect(remaining).toEqual(questions.filter((q) => !ids.includes(q.id)).map((q) => q.id))
    }
  })

  it('deletes only selected questions in the current view when selection is partial', () => {
    const questions = makeQuestions(78)
    questions[0].selected = false
    questions[1].selected = false
    const ids = selectedIdsInView(questions, 'review')
    expect(ids).toHaveLength(6)
    expect(selectedInView(questions, 'review')).toHaveLength(6)

    const { session, undo } = removeQuestionsFromSession(makeSession(questions), ids)
    expect(session.questions).toHaveLength(72)
    expect(session.questions.map((q) => q.id)).toContain('q1')
    expect(session.questions.map((q) => q.id)).toContain('q2')
    expect(session.questions.filter((q) => q.needsReview).map((q) => q.id)).toEqual(['q1', 'q2'])
    expect(restoreDeletedQuestions(session, undo!).questions).toEqual(questions)
  })

  it('scopes Select All and Deselect All IDs to the active filter', () => {
    const questions = makeQuestions(78)
    questions[0].selected = false
    expect(visibleIds(questions, 'review')).toEqual(questions.slice(0, 8).map((q) => q.id))
    expect(visibleIds(questions, 'duplicates')).toEqual(['q10', 'q11', 'q12'])
    expect(filterQuestions(questions, 'all')).toHaveLength(78)
  })

  it('updates group membership and removes a group only when its last member goes', () => {
    const questions = makeQuestions(5)
    const group: QuestionGroup = { id: 'g1', name: 'Group 1', answerMode: 'separate' }
    questions[0].groupId = 'g1'
    questions[1].groupId = 'g1'
    questions[2].groupId = 'g1'
    const session = makeSession(questions, { groups: [group] })

    const first = removeQuestionsFromSession(session, ['q2'])
    expect(first.session.groups).toEqual([group])
    expect(first.session.questions.filter((q) => q.groupId === 'g1').map((q) => q.id)).toEqual([
      'q1',
      'q3',
    ])

    const second = removeQuestionsFromSession(first.session, ['q1', 'q3'])
    expect(second.session.groups).toEqual([])
    expect(second.session.questions.some((q) => q.groupId === 'g1')).toBe(false)

    const undone = restoreDeletedQuestions(second.session, second.undo!)
    expect(undone.groups).toEqual([group])
    expect(undone.questions.filter((q) => q.groupId === 'g1').map((q) => q.id)).toEqual([
      'q1',
      'q3',
    ])
    expect(undone.questions.map((q) => q.id)).toEqual(['q1', 'q3', 'q4', 'q5'])

    // Removing every group member at once drops the group; Undo restores it all.
    const whole = removeQuestionsFromSession(session, ['q1', 'q2', 'q3'])
    expect(whole.session.groups).toEqual([])
    const wholeUndone = restoreDeletedQuestions(whole.session, whole.undo!)
    expect(wholeUndone.groups).toEqual([group])
    expect(wholeUndone.questions.map((q) => q.id)).toEqual(['q1', 'q2', 'q3', 'q4', 'q5'])
  })

  it('remaps prompt blocks and pointers on delete, then restores them on Undo', () => {
    const questions = makeQuestions(4)
    const session = makeSession(questions, {
      promptBlocks: [
        { id: 'b1', text: 'Before Q2', afterId: 'q2' },
        { id: 'b2', text: 'Before Q4', afterId: 'q4' },
      ],
      activeQuestionId: 'q2',
      filledQuestionId: 'q2',
      autoPendingId: 'q2',
    })

    const { session: after, undo } = removeQuestionsFromSession(session, ['q2'])
    expect(after.questions.map((q) => q.id)).toEqual(['q1', 'q3', 'q4'])
    expect(after.promptBlocks).toEqual([
      { id: 'b1', text: 'Before Q2', afterId: 'q1' },
      { id: 'b2', text: 'Before Q4', afterId: 'q4' },
    ])
    expect(after.activeQuestionId).toBe('q1')
    expect(after.filledQuestionId).toBeUndefined()
    expect(after.autoPendingId).toBeUndefined()

    const restored = restoreDeletedQuestions(after, undo!)
    expect(restored.questions).toEqual(questions)
    expect(restored.promptBlocks).toEqual(session.promptBlocks)
    expect(restored.activeQuestionId).toBe('q2')
    expect(restored.filledQuestionId).toBe('q2')
    expect(restored.autoPendingId).toBe('q2')
  })

  it('uses stable IDs and ignores missing or repeated IDs safely', () => {
    const questions = makeQuestions(3)
    const { session, undo } = removeQuestionsFromSession(makeSession(questions), [
      'q2',
      'q2',
      'missing',
    ])
    expect(session.questions.map((q) => q.id)).toEqual(['q1', 'q3'])
    expect(undo?.removed.map((entry) => entry.question.id)).toEqual(['q2'])
    expect(restoreDeletedQuestions(session, undo!).questions).toEqual(questions)
  })
})
