import { isPageNumberLine } from './patterns'

const LIGATURES: Array<[RegExp, string]> = [
  [/ﬁ/g, 'fi'],
  [/ﬂ/g, 'fl'],
  [/ﬀ/g, 'ff'],
  [/ﬃ/g, 'ffi'],
  [/ﬄ/g, 'ffl'],
]

/** Normalize unicode quirks without altering the words themselves. */
export function normalizeText(input: string): string {
  let text = input.replace(/\r\n?/g, '\n')
  text = text.normalize('NFKC')
  for (const [re, replacement] of LIGATURES) text = text.replace(re, replacement)
  text = text.replace(/[\u200B-\u200D\uFEFF]/g, '')
  text = text.replace(/\u00a0/g, ' ')
  text = text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
  text = text.replace(/[ \t]+/g, ' ')
  return text
}

export function toLines(text: string): string[] {
  return normalizeText(text)
    .split('\n')
    .map((line) => line.trim())
    .filter((line, index, arr) => line.length > 0 || (index > 0 && arr[index - 1].length > 0))
}

function fingerprint(line: string): string {
  return line
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/[^\p{L}\p{N}#]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Remove running headers/footers: short lines repeated near the top or bottom of
 * most pages (institution names, chapter titles, page furniture).
 */
export function removeRepeatedMargins(pages: string[][]): string[][] {
  if (pages.length < 2) return pages.map((lines) => lines.filter((l) => !isPageNumberLine(l)))

  const pageHits = new Map<string, Set<number>>()

  pages.forEach((lines, pageIndex) => {
    const seen = new Set<string>()
    lines.forEach((line, lineIndex) => {
      const nearEdge = lineIndex < 3 || lineIndex >= lines.length - 3
      if (!nearEdge) return
      const key = fingerprint(line)
      if (!key || key.length > 90 || seen.has(key)) return
      seen.add(key)
      const set = pageHits.get(key) ?? new Set<number>()
      set.add(pageIndex)
      pageHits.set(key, set)
    })
  })

  const threshold = Math.max(2, Math.ceil(pages.length * 0.5))
  const repeated = new Set(
    [...pageHits.entries()].filter(([, pagesSeen]) => pagesSeen.size >= threshold).map(([key]) => key),
  )

  return pages.map((lines) =>
    lines.filter((line) => {
      if (isPageNumberLine(line)) return false
      return !repeated.has(fingerprint(line))
    }),
  )
}

/**
 * Split paragraphs that contain several numbered questions on one line, e.g.
 * "1. What is X? 2. Define Y." into separate lines.
 */
export function splitInlineQuestions(line: string): string[] {
  const marker = /\s(?=(?:\(?\d{1,3}\)?[.)]|(?:q(?:uestion)?)\s*\d{1,3}\s*[.):])\s+\S)/gi
  const indexes: number[] = []
  let match: RegExpExecArray | null
  while ((match = marker.exec(line)) !== null) indexes.push(match.index)
  const valid = indexes.filter((index) => {
    const before = line.slice(0, index).trimEnd()
    return /[?.!:;।]\s*$/.test(before) || /^\s*$/.test(before)
  })
  if (valid.length === 0) return [line]

  const parts: string[] = []
  let start = 0
  for (const index of valid) {
    parts.push(line.slice(start, index).trim())
    start = index
  }
  parts.push(line.slice(start).trim())
  return parts.filter(Boolean)
}

export function cleanForDuplicateKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
