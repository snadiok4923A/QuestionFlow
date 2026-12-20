import { describe, expect, it } from 'vitest'
import type { Session } from '../../types'
import { DEFAULT_INSTRUCTIONS } from '../../types'
import { applyInstructionPlan, planInstructions, splitInstructions } from './parser'
import { chapterTitleFor } from '../chapters'

function makeSession(count = 20): Session {
  return {
    id: 's1',
    name: 'Cloud',
    createdAt: '',
    updatedAt: '',
    running: false,
    instructions: DEFAULT_INSTRUCTIONS,
    questions: Array.from({ length: count }, (_, index) => ({
      id: `q${index + 1}`,
      text: `Question ${index + 1}`,
      number: String(index + 1),
      status: 'pending' as const,
      selected: index < 4,
      answer: '',
      confidence: 1,
    })),
  }
}

function groups(session: Session) {
  return session.groups ?? []
}

describe('instruction parser', () => {
  it('groups a range and a comma list without changing question order', () => {
    const session = makeSession()
    const plan = planInstructions(session, 'Group questions 1 to 9.\nGroup questions 1, 4, 7 and 12.')
    expect(plan.errors).toEqual([])
    expect(plan.hasChanges).toBe(true)
    const next = applyInstructionPlan(session, plan)
    expect(next.questions.map((q) => q.id)).toEqual(session.questions.map((q) => q.id))
    const first = groups(next).find((g) => g.name === 'Group 1')!
    const second = groups(next).find((g) => g.name === 'Group 2')!
    // Questions 1, 4 and 7 moved out of Group 1; the rest stay in original order.
    expect(next.questions.filter((q) => q.groupId === first.id).map((q) => q.id)).toEqual([
      'q2', 'q3', 'q5', 'q6', 'q8', 'q9',
    ])
    expect(next.questions.filter((q) => q.groupId === second.id).map((q) => q.id)).toEqual([
      'q1', 'q4', 'q7', 'q12',
    ])
    expect(plan.warnings.some((line) => /moved from "Group 1"/.test(line))).toBe(true)
  })

  it('creates chapters by range and renames one chapter', () => {
    const session = makeSession()
    const plan = planInstructions(
      session,
      ['Make questions 1-9 Chapter 1.', 'Make questions 10-18 Chapter 2.', 'Rename Chapter 1 to Introduction.'].join('\n'),
    )
    expect(plan.errors).toEqual([])
    const next = applyInstructionPlan(session, plan)
    const chapters = groups(next).filter((g) => g.chapter?.enabled)
    expect(chapters.map((g) => chapterTitleFor(g))).toEqual(['Chapter 1 — Introduction', 'Chapter 2'])
    expect(next.questions.filter((q) => q.groupId === chapters[0].id)).toHaveLength(9)
    expect(next.questions.filter((q) => q.groupId === chapters[1].id)).toHaveLength(9)
    expect(next.questions[0].groupId).toBe(chapters[0].id)
    expect(next.questions[9].groupId).toBe(chapters[1].id)
  })

  it('supports selected questions and a new chapter from them', () => {
    const session = makeSession()
    const selected = ['q2', 'q5', 'q9']
    const plan = planInstructions(session, 'Create a chapter from selected questions.', selected)
    expect(plan.errors).toEqual([])
    const next = applyInstructionPlan(session, plan)
    const chapter = groups(next).find((g) => g.chapter?.enabled)!
    expect(chapterTitleFor(chapter)).toBe('Chapter 1')
    expect(next.questions.filter((q) => q.groupId === chapter.id).map((q) => q.id)).toEqual(selected)
  })

  it('assigns selected questions to an existing chapter', () => {
    const session = makeSession()
    const first = planInstructions(session, 'Make questions 1-3 Chapter 3.')
    const withChapter = applyInstructionPlan(session, first)
    const nextPlan = planInstructions(withChapter, 'Assign the selected questions to Chapter 3.', ['q5', 'q6'])
    expect(nextPlan.errors).toEqual([])
    const next = applyInstructionPlan(withChapter, nextPlan)
    const chapter = groups(next).find((g) => g.chapter?.number === 3)!
    expect(next.questions.filter((q) => q.groupId === chapter.id).map((q) => q.id)).toEqual([
      'q1', 'q2', 'q3', 'q5', 'q6',
    ])
  })

  it('understands Bengali and Banglish commands', () => {
    const session = makeSession()
    const plan = planInstructions(
      session,
      [
        'প্রশ্ন ১ থেকে ৯ চ্যাপ্টার ১ করো',
        'Question 10 theke 18 group koro',
        'চ্যাপ্টার ১ এর নাম Introduction করো',
        'Question 1-9 ke Chapter 2 banao',
      ].join('\n'),
    )
    expect(plan.errors).toEqual([])
    expect(plan.hasChanges).toBe(true)
    const next = applyInstructionPlan(session, plan)
    const chapters = groups(next).filter((g) => g.chapter?.enabled)
    // Chapter 1 was renamed, then questions 1-9 were moved to Chapter 2.
    expect(chapters.some((g) => chapterTitleFor(g) === 'Chapter 1 — Introduction')).toBe(true)
    expect(chapters.some((g) => chapterTitleFor(g) === 'Chapter 2')).toBe(true)
    const group = groups(next).find((g) => g.name === 'Group 1')!
    expect(group).toBeTruthy()
    expect(next.questions.filter((q) => q.groupId === group.id)).toHaveLength(9)
  })

  it('reports invalid ranges, duplicates and ambiguity without breaking the plan', () => {
    const session = makeSession(10)
    const plan = planInstructions(
      session,
      [
        'Group questions 9 to 3.',
        'Make questions 1-30 Chapter 1.',
        'Group questions 1, 1, 2 and 2.',
        'Group questions 99 and 100.',
        'Hello there',
      ].join('\n'),
    )
    expect(plan.errors.some((line) => /reversed/.test(line))).toBe(true)
    expect(plan.errors.some((line) => /Could not understand/.test(line))).toBe(true)
    expect(plan.warnings.some((line) => /goes past the list/.test(line))).toBe(true)
    expect(plan.warnings.some((line) => /outside the list/.test(line))).toBe(true)
    // The valid instructions still apply: range clamped to 1-10, duplicate numbers removed.
    const next = applyInstructionPlan(session, plan)
    expect(next.questions.slice(0, 10).every((q) => q.groupId)).toBe(true)
  })

  it('splits multiple commands on lines, semicolons and Bengali full stops', () => {
    expect(splitInstructions('Group questions 1 to 3; Make questions 4-6 Chapter 1। Rename Chapter 1 to Basics'))
      .toEqual(['Group questions 1 to 3', 'Make questions 4-6 Chapter 1', 'Rename Chapter 1 to Basics'])
  })

  it('leaves the original session untouched in the preview', () => {
    const session = makeSession()
    const before = JSON.stringify(session)
    const plan = planInstructions(session, 'Group questions 1 to 4.')
    expect(plan.hasChanges).toBe(true)
    expect(JSON.stringify(session)).toBe(before)
  })
})
