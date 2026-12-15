import { describe, expect, it } from 'vitest'
import { matchesQuery, searchQuestions, tokenizeQuery } from './search'

const questions = [
  { id: 'a', text: 'Explain the NIST cloud computing model.' },
  { id: 'b', text: 'Define virtualization in cloud computing.' },
  { id: 'c', text: 'List the cloud service models.' },
  { id: 'd', text: 'What is a hypervisor?' },
]

describe('search query tokens', () => {
  it('ignores case, extra spaces and duplicate words', () => {
    expect(tokenizeQuery('  Cloud   CLOUD  model ')).toEqual(['cloud', 'model'])
  })

  it('returns no tokens for a blank query', () => {
    expect(tokenizeQuery('   ')).toEqual([])
  })
})

describe('search matching', () => {
  it('matches case-insensitive partial words', () => {
    expect(matchesQuery('Explain the NIST cloud model', tokenizeQuery('nist'))).toBe(true)
    expect(matchesQuery('Explain the NIST cloud model', tokenizeQuery('CLO'))).toBe(true)
    expect(matchesQuery('Explain the NIST cloud model', tokenizeQuery('hyper'))).toBe(false)
  })

  it('requires every word in a multi-word query', () => {
    const tokens = tokenizeQuery('cloud computing')
    expect(matchesQuery('Explain the NIST cloud computing model.', tokens)).toBe(true)
    expect(matchesQuery('List the cloud service models.', tokens)).toBe(false)
  })

  it('never matches an empty query', () => {
    expect(matchesQuery('Explain the NIST cloud computing model.', [])).toBe(false)
  })
})

describe('search questions', () => {
  it('returns matches in the original order with stable ids', () => {
    expect(searchQuestions(questions, 'cloud').map((q) => q.id)).toEqual(['a', 'b', 'c'])
  })

  it('supports multiple words in any order', () => {
    expect(searchQuestions(questions, 'computing cloud').map((q) => q.id)).toEqual(['a', 'b'])
  })

  it('supports partial words', () => {
    expect(searchQuestions(questions, 'virt').map((q) => q.id)).toEqual(['b'])
  })

  it('returns an empty list for a blank query', () => {
    expect(searchQuestions(questions, '  ')).toEqual([])
  })

  it('does not change the source list', () => {
    const copy = questions.map((q) => ({ ...q }))
    searchQuestions(questions, 'cloud')
    expect(questions).toEqual(copy)
  })
})
