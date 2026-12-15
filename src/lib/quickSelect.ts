/**
 * Quick group selection by sequential list position (1-based).
 *
 * Positions map to stable question IDs, so repeated PDF question numbers never
 * collide. An empty placeholder in `ids` marks a position that cannot be
 * selected, such as a question that is already in a group.
 */
export function parseQuickSelection(
  input: string,
  ids: readonly (string | null | undefined)[],
): Set<string> {
  const picked = new Set<string>()
  const count = ids.length
  if (count === 0) return picked

  const normalized = input.replace(/[–—]/g, '-').replace(/\s*-\s*/g, '-')
  for (const token of normalized.split(/[\s,;，、]+/)) {
    if (!token) continue

    const range = /^(\d+)-(\d+)$/.exec(token)
    if (range) {
      const start = Number(range[1])
      const end = Number(range[2])
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) continue
      if (start < 1 || start > count || end < 1) continue
      // A range that runs past the end selects what exists. A reversed range is ignored.
      const last = Math.min(end, count)
      if (start > last) continue
      for (let position = start; position <= last; position += 1) {
        const id = ids[position - 1]
        if (id) picked.add(id)
      }
      continue
    }

    // While typing "3-10", the open range "3-" keeps question 3 selected.
    const single = /^(\d+)-?$/.exec(token)
    if (!single) continue
    const position = Number(single[1])
    if (!Number.isSafeInteger(position) || position < 1 || position > count) continue
    const id = ids[position - 1]
    if (id) picked.add(id)
  }

  return picked
}

/** Compact text for the selected IDs, using list positions in order. */
export function formatQuickSelection(
  ids: readonly string[],
  selected: ReadonlySet<string>,
): string {
  const positions: number[] = []
  ids.forEach((id, index) => {
    if (selected.has(id)) positions.push(index + 1)
  })
  if (positions.length === 0) return ''

  const parts: string[] = []
  let start = positions[0]
  let previous = start
  const pushRun = () => {
    parts.push(start === previous ? String(start) : `${start}-${previous}`)
  }
  for (let i = 1; i < positions.length; i += 1) {
    const position = positions[i]
    if (position === previous + 1) {
      previous = position
    } else {
      pushRun()
      start = position
      previous = position
    }
  }
  pushRun()
  return parts.join(', ')
}
