import { cleanForDuplicateKey } from './normalize'

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let previous = new Array<number>(b.length + 1)
  for (let j = 0; j <= b.length; j++) previous[j] = j
  for (let i = 1; i <= a.length; i++) {
    const current = new Array<number>(b.length + 1)
    current[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost)
    }
    previous = current
  }
  return previous[b.length]
}

export function similarity(a: string, b: string): number {
  if (!a && !b) return 1
  const max = Math.max(a.length, b.length)
  if (!max) return 1
  return 1 - levenshtein(a, b) / max
}

export interface DuplicateGroup {
  indexes: number[]
  canonicalIndex: number
  similarity: number
}

/**
 * True when two keys are close AND every word lines up closely, so that
 * "What is IaaS?" and "What is PaaS?" are not treated as duplicates.
 */
function isNearDuplicate(a: string, b: string, threshold: number): { match: boolean; score: number } {
  if (a === b) return { match: true, score: 1 }
  const score = similarity(a, b)
  if (score < threshold) return { match: false, score }
  const tokensA = a.split(' ')
  const tokensB = b.split(' ')
  if (tokensA.length !== tokensB.length) return { match: false, score }
  for (let i = 0; i < tokensA.length; i++) {
    if (similarity(tokensA[i], tokensB[i]) < 0.85) return { match: false, score }
  }
  return { match: true, score }
}

/**
 * Group near-identical questions. Comparison is punctuation/case/whitespace
 * insensitive; near duplicates score >= 0.9.
 */
export function findDuplicateGroups(texts: string[], threshold = 0.9): DuplicateGroup[] {
  const keys = texts.map((t) => cleanForDuplicateKey(t))
  const groups: DuplicateGroup[] = []
  const assigned = new Set<number>()

  for (let i = 0; i < keys.length; i++) {
    if (assigned.has(i) || !keys[i]) continue
    const group: number[] = [i]
    let worstScore = 1
    for (let j = i + 1; j < keys.length; j++) {
      if (assigned.has(j) || !keys[j]) continue
      const { match, score } = isNearDuplicate(keys[i], keys[j], threshold)
      if (match) {
        group.push(j)
        assigned.add(j)
        worstScore = Math.min(worstScore, score)
      }
    }
    if (group.length > 1) {
      assigned.add(i)
      groups.push({ indexes: group, canonicalIndex: i, similarity: worstScore })
    }
  }

  return groups
}
