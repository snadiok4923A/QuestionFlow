import { describe, expect, it } from 'vitest'
import type { PageText } from '../../types'
import { extractWithDocModel } from './extract'

function page(lines: Array<[string, number]>): PageText {
  return {
    page: 1,
    text: lines.map(([text]) => text).join('\n'),
    lines: lines.map(([text, y]) => ({ text, x0: 0.1, x1: 0.9, y0: y, y1: y + 0.02 })),
  }
}

describe('document model extraction', () => {
  it('keeps a question with its options and drops the answer line', () => {
    const questions = extractWithDocModel([
      page([
        ['MODULE 1', 0.05],
        ['1. What is Cloud Foundry?', 0.2],
        ['a) a factory that produces cloud components', 0.23],
        ['b) VMware-led open source PaaS', 0.26],
        ['Answer: (b)', 0.3],
        ['2. Define cloud computing.', 0.4],
        ['3. Explain virtualization.', 0.5],
      ]),
    ])
    expect(questions.length).toBeGreaterThanOrEqual(2)
    expect(questions[0].text).toContain('Cloud Foundry')
    expect(questions.some((question) => /answer\s*:/i.test(question.text))).toBe(false)
  })

  it('returns nothing for a page without line boxes', () => {
    expect(extractWithDocModel([{ page: 1, text: '1. What is X?' }])).toEqual([])
  })
})
