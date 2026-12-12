import type { Question, QuestionStatus, Session } from '../../types'

export type ResolutionAction = 'answered' | 'skip' | 'retry'

export function selectedQuestions(questions: Question[]): Question[] {
  return questions.filter((q) => q.selected)
}

export function queueProgress(questions: Question[]) {
  const queue = selectedQuestions(questions)
  const total = queue.length
  const count = (status: QuestionStatus) => queue.filter((q) => q.status === status).length
  const completed = count('completed')
  const skipped = count('skipped')
  const failed = count('failed')
  const paused = count('paused')
  const processing = count('processing')
  return {
    total,
    completed,
    skipped,
    failed,
    paused,
    processing,
    pending: count('pending'),
    done: completed + skipped,
    percent: total === 0 ? 0 : Math.round((completed / total) * 100),
  }
}

export function indexOfActive(questions: Question[], activeId?: string): number {
  const queue = selectedQuestions(questions)
  return activeId ? queue.findIndex((q) => q.id === activeId) : -1
}

/** The next question that still needs work, starting after `afterId`. */
export function nextActionableId(questions: Question[], afterId?: string): string | undefined {
  const queue = selectedQuestions(questions)
  const start = afterId ? queue.findIndex((q) => q.id === afterId) + 1 : 0
  for (let i = Math.max(0, start); i < queue.length; i++) {
    const status = queue[i].status
    if (status === 'pending' || status === 'paused' || status === 'failed') return queue[i].id
  }
  return undefined
}

export function firstActionableId(questions: Question[]): string | undefined {
  return selectedQuestions(questions).find((q) =>
    ['pending', 'paused', 'failed'].includes(q.status),
  )?.id
}

export function nextSelectedId(questions: Question[], currentId?: string): string | undefined {
  const queue = selectedQuestions(questions)
  const index = currentId ? queue.findIndex((q) => q.id === currentId) : -1
  return queue[Math.min(index + 1, queue.length - 1)]?.id
}

export function previousSelectedId(questions: Question[], currentId?: string): string | undefined {
  const queue = selectedQuestions(questions)
  const index = currentId ? queue.findIndex((q) => q.id === currentId) : 0
  return queue[Math.max(index - 1, 0)]?.id
}

export function applyStatus(
  questions: Question[],
  id: string,
  status: QuestionStatus,
  patch: Partial<Question> = {},
): Question[] {
  return questions.map((q) =>
    q.id === id ? { ...q, ...patch, status, updatedAt: new Date().toISOString() } : q,
  )
}

export function resetQueue(questions: Question[]): Question[] {
  return questions.map((q) => ({
    ...q,
    status: 'pending' as QuestionStatus,
    error: undefined,
    updatedAt: new Date().toISOString(),
  }))
}

export function clearAnswers(questions: Question[]): Question[] {
  return questions.map((q) => ({
    ...q,
    answer: '',
    status: 'pending' as QuestionStatus,
    error: undefined,
    answeredAt: undefined,
  }))
}

export function canStart(questions: Question[]): boolean {
  return Boolean(firstActionableId(questions))
}

/** True when a question still carries a recorded submission that was not settled. */
export function openTurn(question: Question): boolean {
  return Boolean(question.auto?.token) && !['completed', 'skipped'].includes(question.status)
}

/**
 * Drops session pointers that name a question which is no longer in the list.
 * A deleted question must never stay active, filled or pending for tracking.
 */
export function pruneSessionPointers(session: Session): Session {
  const ids = new Set(session.questions.map((q) => q.id))
  const activeStale = session.activeQuestionId !== undefined && !ids.has(session.activeQuestionId)
  const filledStale = session.filledQuestionId !== undefined && !ids.has(session.filledQuestionId)
  const pendingStale = session.autoPendingId !== undefined && !ids.has(session.autoPendingId)
  if (!activeStale && !filledStale && !pendingStale) return session
  return {
    ...session,
    activeQuestionId: activeStale ? session.questions[0]?.id : session.activeQuestionId,
    filledQuestionId: filledStale ? undefined : session.filledQuestionId,
    autoPendingId: pendingStale ? undefined : session.autoPendingId,
  }
}

/** Applies an explicit user decision to one interrupted question. */
export function resolveQuestion(
  questions: Question[],
  id: string,
  action: ResolutionAction,
): Question[] {
  const at = new Date().toISOString()
  return questions.map((q) => {
    if (q.id !== id) return q
    if (action === 'answered') {
      return { ...q, status: 'completed' as QuestionStatus, answeredAt: at, error: undefined, auto: undefined, updatedAt: at }
    }
    if (action === 'skip') {
      return { ...q, status: 'skipped' as QuestionStatus, error: undefined, auto: undefined, updatedAt: at }
    }
    return { ...q, status: 'pending' as QuestionStatus, error: undefined, auto: undefined, updatedAt: at }
  })
}
