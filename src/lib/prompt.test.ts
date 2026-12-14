import { describe, expect, it } from 'vitest'
import { buildGroupPrompt, buildQuestionPrompt } from './prompt'
import { DEFAULT_INSTRUCTIONS, emptyQuestion, type QuestionGroup } from '../types'

describe('prompt builder', () => {
  it('includes the instructions and the question wording', () => {
    const question = emptyQuestion('Define cloud computing.', { marks: 5 })
    const prompt = buildQuestionPrompt(question, DEFAULT_INSTRUCTIONS)
    expect(prompt).toContain('Answer in English.')
    expect(prompt).toContain('This question carries 5 marks.')
    expect(prompt).toContain('Question:\nDefine cloud computing.')
  })

  it('asks for one consolidated answer and no choice between versions', () => {
    const prompt = buildQuestionPrompt(emptyQuestion('Define cloud computing.'), DEFAULT_INSTRUCTIONS)
    expect(prompt).toContain(
      'Provide exactly one final, consolidated answer. Do not provide alternative versions or ask the user to choose between answers.',
    )
  })

  it('appends per-question instructions', () => {
    const question = emptyQuestion('Explain IaaS.', { instructions: 'Use a table.' })
    const prompt = buildQuestionPrompt(question, DEFAULT_INSTRUCTIONS)
    expect(prompt).toContain('Use a table.')
  })

  it('respects a custom language and custom instructions', () => {
    const prompt = buildQuestionPrompt(emptyQuestion('প্রশ্ন'), {
      ...DEFAULT_INSTRUCTIONS,
      language: 'Bengali',
      custom: 'Keep it short.',
    })
    expect(prompt).toContain('Answer in Bengali.')
    expect(prompt).toContain('Additional instructions: Keep it short.')
  })

  it('uses the question prompt before the group prompt', () => {
    const group: QuestionGroup = {
      id: 'g1',
      name: 'Short answers',
      prompt: 'Keep all answers short.',
      answerMode: 'separate',
    }
    const own = emptyQuestion('Explain SaaS.', { groupId: 'g1', prompt: 'Answer in 10 marks.' })
    expect(buildQuestionPrompt(own, DEFAULT_INSTRUCTIONS, group)).toContain('Answer in 10 marks.')
    expect(buildQuestionPrompt(own, DEFAULT_INSTRUCTIONS, group)).not.toContain(
      'Keep all answers short.',
    )

    const inherited = emptyQuestion('Explain PaaS.', { groupId: 'g1' })
    expect(buildQuestionPrompt(inherited, DEFAULT_INSTRUCTIONS, group)).toContain(
      'Keep all answers short.',
    )
  })

  it('builds one prompt for a whole group with every question', () => {
    const group: QuestionGroup = {
      id: 'g1',
      name: 'Exam set',
      prompt: 'Use simple English.',
      answerMode: 'combined',
      format: 'short-note',
    }
    const prompt = buildGroupPrompt(
      group,
      [emptyQuestion('Define IaaS.', { marks: 2 }), emptyQuestion('Define SaaS.')],
      DEFAULT_INSTRUCTIONS,
    )
    expect(prompt).toContain('one combined note')
    expect(prompt).toContain('Group instructions: Use simple English.')
    expect(prompt).toContain('Write a short note')
    expect(prompt).toContain('Question 1 (2 marks): Define IaaS.')
    expect(prompt).toContain('Question 2: Define SaaS.')
  })
})
