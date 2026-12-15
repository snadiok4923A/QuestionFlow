import { describe, expect, it } from 'vitest'
import { formatQuickSelection, parseQuickSelection } from './quickSelect'

const ids = Array.from({ length: 78 }, (_, index) => `question-${index + 1}`)
const positions = (picked: Set<string>) =>
  [...picked].map((id) => Number(id.replace('question-', ''))).sort((a, b) => a - b)

describe('quick group selection', () => {
  it('selects an inclusive range', () => {
    expect(positions(parseQuickSelection('1-10', ids))).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ])
  })

  it('selects individual numbers', () => {
    expect(positions(parseQuickSelection('2,4,10,12', ids))).toEqual([2, 4, 10, 12])
  })

  it('combines ranges and single numbers', () => {
    expect(positions(parseQuickSelection('1-5,8,12-15', ids))).toEqual([
      1, 2, 3, 4, 5, 8, 12, 13, 14, 15,
    ])
  })

  it('selects the whole range', () => {
    expect(parseQuickSelection('1-77', ids).size).toBe(77)
    expect(positions(parseQuickSelection('1-77', ids))).not.toContain(78)
  })

  it('ignores duplicate numbers and overlapping ranges', () => {
    const picked = parseQuickSelection('1-3, 2, 3-5, 5, 5', ids)
    expect(positions(picked)).toEqual([1, 2, 3, 4, 5])
  })

  it('ignores invalid numbers and ranges but keeps valid parts', () => {
    const picked = parseQuickSelection('0, abc, 2, 4-6, 12-9, 99, 1-100', ids)
    expect(positions(picked)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
      25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46,
      47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68,
      69, 70, 71, 72, 73, 74, 75, 76, 77, 78,
    ])
  })

  it('handles an incomplete range while typing', () => {
    expect(positions(parseQuickSelection('3-', ids))).toEqual([3])
    expect(positions(parseQuickSelection('1 - 5', ids))).toEqual([1, 2, 3, 4, 5])
  })

  it('uses list positions, not question numbers', () => {
    const repeatedNumbers = ['same-1', 'same-7', 'same-7', 'same-2']
    const picked = parseQuickSelection('2, 4', repeatedNumbers)
    expect([...picked]).toEqual(['same-7', 'same-2'])
  })

  it('skips positions that are already grouped', () => {
    const targets = ['a', null, 'c', 'd']
    const picked = parseQuickSelection('1-4', targets)
    expect([...picked]).toEqual(['a', 'c', 'd'])
  })
})

describe('quick group selection text', () => {
  it('formats a selection into compact ranges in list order', () => {
    const picked = new Set(['question-9', 'question-1', 'question-2', 'question-3', 'question-5', 'question-7', 'question-8'])
    expect(formatQuickSelection(ids, picked)).toBe('1-3, 5, 7-9')
  })

  it('round-trips with the parser', () => {
    const text = '1-5, 8, 12-15'
    const picked = parseQuickSelection(text, ids)
    expect(formatQuickSelection(ids, picked)).toBe(text)
  })

  it('gives empty text for an empty selection', () => {
    expect(formatQuickSelection(ids, new Set())).toBe('')
  })
})
