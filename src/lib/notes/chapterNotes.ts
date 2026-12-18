/**
 * QuestionFlow -> ThoughtFlow chapter-note payload builder.
 *
 * One chapter group is one ThoughtFlow note. Every question-answer pair in the
 * chapter is appended inside that note in the original question order. A group
 * from QuestionFlow is used as a chapter; otherwise the session document name
 * is the chapter title. A question can also carry an explicit `chapter` name.
 */
import type { Question, Session } from '../../types'

export const NOTES_PROTOCOL = 1

export interface ChapterIdentity {
  chapterKey: string
  chapterTitle: string
  chapterOrder: number
}

export interface ChapterDeliveryPayload {
  protocol: 1
  sessionId: string
  sessionTitle: string
  chapterKey: string
  chapterTitle: string
  chapterOrder: number
  questionId: string
  questionNumber: string
  questionText: string
  marks?: number
  order: number
  answer: string
  answerHtml?: string
  mode: 'auto' | 'manual'
}

export interface ChapterEnsurePayload {
  protocol: 1
  sessionId: string
  sessionTitle: string
  chapterKey: string
  chapterTitle: string
  chapterOrder: number
}

function clean(value: unknown, max: number): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Stable chapter identity for one question. */
export function chapterFor(session: Session, question: Question): ChapterIdentity {
  const orderOf = (anchor: Question) => {
    const index = session.questions.findIndex((q) => q.id === anchor.id)
    return index < 0 ? 0 : index
  }
  const explicit = clean(question.chapter, 200)
  if (explicit) {
    return {
      chapterKey: `${session.id}:chapter:${explicit.toLowerCase()}`,
      chapterTitle: explicit,
      chapterOrder: 0,
    }
  }
  if (question.groupId) {
    const group = session.groups?.find((g) => g.id === question.groupId)
    const anchor = session.questions.find((q) => q.groupId === question.groupId) ?? question
    const title = clean(group?.name, 200) || 'Chapter'
    return {
      chapterKey: `${session.id}:group:${question.groupId}`,
      chapterTitle: title,
      chapterOrder: orderOf(anchor),
    }
  }
  const fallback = clean(session.doc?.name, 200) || clean(session.name, 200) || 'Chapter'
  return {
    chapterKey: `${session.id}:main`,
    chapterTitle: fallback,
    chapterOrder: 0,
  }
}

/** Question number as display text (keeps "Q1" style numbers intact). */
function numberText(question: Question): string {
  if (question.number === undefined || question.number === null) return ''
  return String(question.number).slice(0, 40)
}

export function buildEnsureChapterPayload(session: Session, question: Question): ChapterEnsurePayload {
  const chapter = chapterFor(session, question)
  return {
    protocol: NOTES_PROTOCOL,
    sessionId: session.id,
    sessionTitle: clean(session.name || session.doc?.name, 300),
    chapterKey: chapter.chapterKey,
    chapterTitle: chapter.chapterTitle,
    chapterOrder: chapter.chapterOrder,
  }
}

export function buildChapterDeliveryPayload(args: {
  session: Session
  question: Question
  answerText: string
  answerHtml?: string
  mode?: 'auto' | 'manual'
}): ChapterDeliveryPayload {
  const { session, question, answerText, answerHtml } = args
  const chapter = chapterFor(session, question)
  const order = Math.max(0, session.questions.findIndex((q) => q.id === question.id))
  return {
    protocol: NOTES_PROTOCOL,
    sessionId: session.id,
    sessionTitle: clean(session.name || session.doc?.name, 300),
    chapterKey: chapter.chapterKey,
    chapterTitle: chapter.chapterTitle,
    chapterOrder: chapter.chapterOrder,
    questionId: question.id,
    questionNumber: numberText(question),
    questionText: question.text.slice(0, 20000),
    ...(Number.isFinite(question.marks) ? { marks: question.marks } : {}),
    order,
    answer: answerText.slice(0, 200000),
    ...(answerHtml ? { answerHtml: answerHtml.slice(0, 500000) } : {}),
    mode: args.mode ?? 'auto',
  }
}
