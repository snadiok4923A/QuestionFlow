import { describe, expect, it } from 'vitest'
import parity from './parity.json'
import { FEATURE_NAMES, featureMatrix, prepareDocument, type DocLine } from './features'
import { postprocessRoles, predictRoles } from './predict'

function toLines(): DocLine[] {
  return parity.lines.map((line) => ({
    text: line.text,
    page: line.page,
    line: line.line,
    bbox: line.bbox ? { x0: line.bbox[0], y0: line.bbox[1], x1: line.bbox[2], y1: line.bbox[3] } : undefined,
    confidence: line.confidence,
  }))
}

describe('document model parity with Python', () => {
  it('uses the same feature order', () => {
    expect(parity.expected[0]).toHaveLength(FEATURE_NAMES.length)
  })

  it('computes the same feature values', () => {
    const lines = prepareDocument(toLines())
    const matrix = featureMatrix(lines)
    expect(matrix).toHaveLength(parity.expected.length)
    matrix.forEach((row, rowIndex) => {
      row.forEach((value, columnIndex) => {
        expect(value, `${parity.lines[rowIndex].text.slice(0, 40)} / ${FEATURE_NAMES[columnIndex]}`).toBeCloseTo(
          parity.expected[rowIndex][columnIndex],
          6,
        )
      })
    })
  })

  it('predicts the same roles', () => {
    const lines = prepareDocument(toLines())
    expect(predictRoles(lines)).toEqual(parity.roles)
  })

  it('applies the same clean-up rules', () => {
    const lines = prepareDocument(toLines())
    expect(postprocessRoles(lines, predictRoles(lines))).toEqual(parity.post)
  })
})
