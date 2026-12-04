import { describe, expect, it } from 'vitest'
import { buildQuestionPrompt } from './prompt'
import { DEFAULT_INSTRUCTIONS, emptyQuestion } from '../types'

describe('prompt builder', () => {
  it('includes the instructions and the question wording', () => {
    const question = emptyQuestion('Define cloud computing.', { marks: 5 })
    const prompt = buildQuestionPrompt(question, DEFAULT_INSTRUCTIONS)
    expect(prompt).toContain('Answer in English.')
    expect(prompt).toContain('This question carries 5 marks.')
    expect(prompt).toContain('Question:\nDefine cloud computing.')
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
})
