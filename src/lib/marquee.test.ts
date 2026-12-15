import { describe, expect, it } from 'vitest'
import {
  accumulateSelection,
  edgeScrollSpeed,
  intersects,
  rectFromPoints,
  selectInRect,
} from './marquee'

describe('marquee rectangle', () => {
  it('builds a positive rectangle in every drag direction', () => {
    const down = rectFromPoints(100, 200, 40, 20)
    const up = rectFromPoints(40, 20, 100, 200)
    expect(down).toEqual({ left: 40, top: 20, width: 60, height: 180 })
    expect(up).toEqual(down)
  })

  it('counts a card that only touches the box', () => {
    const box = { left: 10, top: 10, width: 100, height: 50 }
    expect(intersects({ left: 110, top: 10, width: 20, height: 20 }, box)).toBe(true)
    expect(intersects({ left: 111, top: 10, width: 20, height: 20 }, box)).toBe(false)
  })

  it('selects every card that the box overlaps', () => {
    const boxes = [
      { id: 'a', rect: { left: 0, top: 0, width: 200, height: 40 } },
      { id: 'b', rect: { left: 0, top: 60, width: 200, height: 40 } },
      { id: 'c', rect: { left: 0, top: 140, width: 200, height: 40 } },
    ]
    expect(selectInRect(boxes, rectFromPoints(50, 35, 60, 70))).toEqual(['a', 'b'])
    expect(selectInRect(boxes, rectFromPoints(0, 0, 0, 300))).toEqual(['a', 'b', 'c'])
  })

  it('keeps every card a drag touched, even after it scrolls away', () => {
    const touched = new Set<string>()
    const step1 = accumulateSelection(['base'], touched, ['a', 'b', 'c'])
    expect([...step1].sort()).toEqual(['a', 'b', 'base', 'c'])
    // The box moved on and no card intersects now: nothing is dropped.
    const step2 = accumulateSelection(['base'], touched, [])
    expect([...step2].sort()).toEqual(['a', 'b', 'base', 'c'])
  })

  it('adds to the selection a previous drag left behind', () => {
    const touched = new Set<string>()
    const before = accumulateSelection([], touched, ['a', 'b'])
    const after = accumulateSelection(before, new Set<string>(), ['c'])
    expect([...after].sort()).toEqual(['a', 'b', 'c'])
  })

  it('keeps the pointer inside the middle of the viewport still', () => {
    expect(edgeScrollSpeed(400, 0, 800)).toBe(0)
  })

  it('scrolls faster nearer the edge, in the right direction', () => {
    expect(edgeScrollSpeed(10, 0, 800)).toBeLessThan(0)
    expect(edgeScrollSpeed(790, 0, 800)).toBeGreaterThan(0)
    expect(edgeScrollSpeed(2, 0, 800)).toBeLessThan(edgeScrollSpeed(60, 0, 800))
  })
})
