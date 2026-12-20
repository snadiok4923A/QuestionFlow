import type { Question, QuestionGroup, Session } from '../types'

/** True when the group is assigned as a ThoughtFlow chapter. */
export function isChapterGroup(group: QuestionGroup): boolean {
  return Boolean(group.chapter?.enabled)
}

/**
 * Display title of a chapter group: "Chapter 1 — Introduction".
 * A plain group keeps its own name.
 */
export function chapterTitleFor(group: QuestionGroup): string {
  const chapter = group.chapter
  if (!chapter?.enabled) return group.name
  const name = (chapter.name ?? '').trim()
  const number = chapter.number
  if (number !== undefined) {
    if (!name) return `Chapter ${number}`
    if (new RegExp(`^chapter\\s*${number}\\b`, 'i').test(name)) return name
    return `Chapter ${number} — ${name}`
  }
  return name || group.name || 'Chapter'
}

/** Ordered chapter groups in a session, by chapter number and first question. */
export function chapterGroups(session: Session): QuestionGroup[] {
  const position = new Map(session.questions.map((question, index) => [question.id, index]))
  const firstIndex = (group: QuestionGroup) => {
    const positions = session.questions
      .filter((question) => question.groupId === group.id)
      .map((question) => position.get(question.id) ?? 0)
    return positions.length ? Math.min(...positions) : Number.MAX_SAFE_INTEGER
  }
  return (session.groups ?? [])
    .filter(isChapterGroup)
    .slice()
    .sort((a, b) => {
      const na = a.chapter?.number ?? Number.MAX_SAFE_INTEGER
      const nb = b.chapter?.number ?? Number.MAX_SAFE_INTEGER
      if (na !== nb) return na - nb
      return firstIndex(a) - firstIndex(b)
    })
}

/** Next free chapter number based on existing chapter groups and group names. */
export function nextChapterNumber(groups: QuestionGroup[]): number {
  let max = 0
  for (const group of groups) {
    if (typeof group.chapter?.number === 'number' && group.chapter.number > max) {
      max = group.chapter.number
    }
    const match = /chapter\s+(\d+)/i.exec(`${group.name} ${group.chapter?.name ?? ''}`)
    if (match) {
      const value = Number(match[1])
      if (Number.isFinite(value) && value > max) max = value
    }
  }
  return max + 1
}

/** Stable chapter key used by the ThoughtFlow notes ledger. */
export function chapterKeyFor(sessionId: string, group: QuestionGroup): string {
  const explicit = group.chapter?.key?.trim()
  if (explicit) return explicit
  return `${sessionId}:group:${group.id}`
}

/** Members of a group in the original question order. */
export function groupMembersInOrder(session: Session, groupId: string): Question[] {
  return session.questions.filter((question) => question.groupId === groupId)
}

/** Questions that still need work in a chapter. */
export function pendingChapterQuestions(session: Session, groupId: string): Question[] {
  return groupMembersInOrder(session, groupId).filter(
    (question) => question.status !== 'completed' && question.status !== 'skipped',
  )
}
