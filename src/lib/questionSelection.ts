import type { PromptBlock, Question, QuestionGroup, Session } from '../types'
import { pruneSessionPointers } from './queue/machine'

export type Filter = 'all' | 'selected' | 'review' | 'duplicates' | 'unanswered'

export const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'selected', label: 'Selected' },
  { id: 'review', label: 'Review' },
  { id: 'duplicates', label: 'Duplicates' },
]

/** True when a question belongs to the active list filter. */
export function matchesFilter(question: Question, filter: Filter): boolean {
  switch (filter) {
    case 'selected':
      return question.selected
    case 'review':
      return Boolean(question.needsReview)
    case 'duplicates':
      return Boolean(question.duplicateOf)
    case 'unanswered':
      return !question.answer
    default:
      return true
  }
}

export function filterQuestions(questions: Question[], filter: Filter): Question[] {
  if (filter === 'all') return questions
  return questions.filter((question) => matchesFilter(question, filter))
}

/** Selected questions that are visible in the active filter, in list order. */
export function selectedInView(questions: Question[], filter: Filter): Question[] {
  return filterQuestions(questions, filter).filter((question) => question.selected)
}

/** Stable IDs of the selected questions visible in the active filter. */
export function selectedIdsInView(questions: Question[], filter: Filter): string[] {
  return selectedInView(questions, filter).map((question) => question.id)
}

/** All visible IDs in the active filter, for scoped Select All / Deselect All. */
export function visibleIds(questions: Question[], filter: Filter): string[] {
  return filterQuestions(questions, filter).map((question) => question.id)
}

/** Everything needed to restore a deleted set of questions and their session links. */
export interface DeleteUndo {
  sessionId: string
  removed: Array<{ question: Question; index: number }>
  /** Anchor changes on surviving prompt blocks, so Undo can put them back. */
  blockAnchors: Array<{ id: string; afterId: string | null }>
  /** Groups that became empty because every member was deleted. */
  removedGroups: QuestionGroup[]
  /** Previous session pointers, restored only when deletion changed them. */
  pointers: {
    changed: boolean
    activeQuestionId?: string
    filledQuestionId?: string
    autoPendingId?: string
  }
}

function findAnchorIndex(questions: Question[], afterId: string, removed: Set<string>): number {
  let index = questions.findIndex((question) => question.id === afterId)
  while (index >= 0) {
    const candidate = questions[index]
    if (candidate && !removed.has(candidate.id)) return index
    index -= 1
  }
  return -1
}

/**
 * Removes questions by stable ID and keeps groups, prompt blocks, pointers and
 * unaffected questions consistent. Returns the undo record for this deletion.
 */
export function removeQuestionsFromSession(
  session: Session,
  ids: string[],
): { session: Session; undo: DeleteUndo | null } {
  const removedIds = new Set(ids)
  const removed = session.questions
    .map((question, index) => ({ question, index }))
    .filter((entry) => removedIds.has(entry.question.id))
  if (!removed.length) return { session, undo: null }

  const questions = session.questions.filter((question) => !removedIds.has(question.id))

  // A block anchored to a deleted question keeps its scope: it moves to the
  // nearest question above the one that went away.
  const blockAnchors: DeleteUndo['blockAnchors'] = []
  const promptBlocks: PromptBlock[] | undefined = session.promptBlocks?.map((block) => {
    if (!block.afterId || !removedIds.has(block.afterId)) return block
    const anchor = findAnchorIndex(session.questions, block.afterId, removedIds)
    const afterId = anchor >= 0 ? session.questions[anchor].id : null
    if (afterId !== block.afterId) blockAnchors.push({ id: block.id, afterId: block.afterId })
    return { ...block, afterId }
  })

  // Membership lives on question.groupId. Drop a group only when it has no
  // members left, so partially deleted groups keep their remaining members.
  const removedGroups = (session.groups ?? []).filter((group) => {
    const hadMembers = session.questions.some((question) => question.groupId === group.id)
    const hasMembers = questions.some((question) => question.groupId === group.id)
    return hadMembers && !hasMembers
  })
  const removedGroupIds = new Set(removedGroups.map((group) => group.id))
  const groups = session.groups?.filter((group) => !removedGroupIds.has(group.id))

  const next = pruneSessionPointers({
    ...session,
    questions,
    ...(session.groups ? { groups: groups ?? [] } : {}),
    promptBlocks,
  })
  const pointersChanged =
    next.activeQuestionId !== session.activeQuestionId ||
    next.filledQuestionId !== session.filledQuestionId ||
    next.autoPendingId !== session.autoPendingId

  return {
    session: next,
    undo: {
      sessionId: session.id,
      removed,
      blockAnchors,
      removedGroups,
      pointers: {
        changed: pointersChanged,
        activeQuestionId: session.activeQuestionId,
        filledQuestionId: session.filledQuestionId,
        autoPendingId: session.autoPendingId,
      },
    },
  }
}

/** Puts deleted questions back at their original positions and repairs links. */
export function restoreDeletedQuestions(session: Session, undo: DeleteUndo): Session {
  if (undo.sessionId !== session.id) return session
  const existing = new Set(session.questions.map((question) => question.id))
  const restored = [...session.questions]
  const entries = undo.removed
    .filter((entry) => !existing.has(entry.question.id))
    .sort((a, b) => a.index - b.index)
  for (const entry of entries) {
    const at = Math.max(0, Math.min(entry.index, restored.length))
    restored.splice(at, 0, entry.question)
  }

  const groups = session.groups ? [...session.groups] : []
  const groupIds = new Set(groups.map((group) => group.id))
  for (const group of undo.removedGroups) {
    if (!groupIds.has(group.id)) groups.push(group)
  }

  const anchors = new Map(undo.blockAnchors.map((item) => [item.id, item.afterId]))
  const promptBlocks = session.promptBlocks?.map((block) =>
    anchors.has(block.id) ? { ...block, afterId: anchors.get(block.id) ?? null } : block,
  )

  return {
    ...session,
    questions: restored,
    ...(session.groups ? { groups } : {}),
    promptBlocks,
    ...(undo.pointers.changed
      ? {
          activeQuestionId: undo.pointers.activeQuestionId,
          filledQuestionId: undo.pointers.filledQuestionId,
          autoPendingId: undo.pointers.autoPendingId,
        }
      : {}),
  }
}
