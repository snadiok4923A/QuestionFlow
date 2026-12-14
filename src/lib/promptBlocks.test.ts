import { describe, expect, it } from 'vitest'
import { activePromptBlock, orderPromptBlocks, promptBlockText } from './promptBlocks'
import { DEFAULT_INSTRUCTIONS, emptyQuestion, type PromptBlock } from '../types'
import { buildGroupPrompt, buildQuestionPrompt } from './prompt'

const questions = [
  emptyQuestion('Question one', { id: 'q1' }),
  emptyQuestion('Question two', { id: 'q2' }),
  emptyQuestion('Question three', { id: 'q3' }),
  emptyQuestion('Question four', { id: 'q4' }),
]

function block(id: string, afterId: string | null, text: string): PromptBlock {
  return { id, afterId, text }
}

describe('prompt blocks', () => {
  it('runs in list order and before the first question', () => {
    const blocks = [block('b', 'q3', 'ten'), block('a', null, 'start')]
    expect(orderPromptBlocks(questions, blocks).map((item) => item.block.id)).toEqual(['a', 'b'])
  })

  it('moves a block with the question it follows', () => {
    const blocks = [block('a', 'q2', 'five marks')]
    const moved = [questions[3], questions[0], questions[1], questions[2]]
    expect(orderPromptBlocks(moved, blocks)[0].anchor).toBe(2)
    // The block now sits after q2, which is third in the new order.
    expect(activePromptBlock(moved, blocks, 'q1')).toBeUndefined()
    expect(activePromptBlock(moved, blocks, 'q3')?.id).toBe('a')
  })

  it('gives each question its nearest block above', () => {
    const blocks = [
      block('five', 'q2', 'Answer in 5 marks.'),
      block('ten', 'q3', 'Answer in 10 marks.'),
    ]
    // A block placed between two questions applies to the ones below it.
    expect(activePromptBlock(questions, blocks, 'q1')).toBeUndefined()
    expect(activePromptBlock(questions, blocks, 'q2')).toBeUndefined()
    expect(promptBlockText(activePromptBlock(questions, blocks, 'q3'))).toBe('Answer in 5 marks.')
    expect(promptBlockText(activePromptBlock(questions, blocks, 'q4'))).toBe('Answer in 10 marks.')
  })

  it('treats an empty block as no instruction', () => {
    expect(promptBlockText(block('a', null, '   '))).toBeUndefined()
  })
})

describe('sequential instruction in prompts', () => {
  it('adds the active block to the single question prompt', () => {
    const prompt = buildQuestionPrompt(
      questions[2],
      DEFAULT_INSTRUCTIONS,
      undefined,
      'Answer in 5 marks.',
    )
    expect(prompt).toContain('Sequence instruction for this question: Answer in 5 marks.')
    expect(prompt.indexOf('Sequence instruction')).toBeLessThan(prompt.indexOf('Question:'))
  })

  it('keeps the session instructions when no block applies', () => {
    const prompt = buildQuestionPrompt(questions[0], DEFAULT_INSTRUCTIONS)
    expect(prompt).toContain('Answer in English.')
    expect(prompt).not.toContain('Sequence instruction')
  })

  it('shares one block across the whole group when every member has it', () => {
    const group = { id: 'g', name: 'Set', answerMode: 'separate' as const }
    const prompt = buildGroupPrompt(group, [questions[0], questions[1]], DEFAULT_INSTRUCTIONS, () =>
      'Answer in 5 marks.',
    )
    expect(prompt).toContain('Sequence instruction for the whole group: Answer in 5 marks.')
    expect(prompt).not.toContain('for this question: Answer in 5 marks.')
  })

  it('states each instruction separately when a group crosses blocks', () => {
    const group = { id: 'g', name: 'Set', answerMode: 'separate' as const }
    const map: Record<string, string> = { q1: 'Answer in 5 marks.', q2: 'Answer in 10 marks.' }
    const prompt = buildGroupPrompt(group, [questions[0], questions[1]], DEFAULT_INSTRUCTIONS, (q) =>
      map[q.id],
    )
    expect(prompt).toContain('Question 1: Question one')
    expect(prompt).toContain('Sequence instruction for this question: Answer in 5 marks.')
    expect(prompt).toContain('Question 2: Question two')
    expect(prompt).toContain('Sequence instruction for this question: Answer in 10 marks.')
  })
})
