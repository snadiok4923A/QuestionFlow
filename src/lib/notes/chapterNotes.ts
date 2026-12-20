/**
 * QuestionFlow -> ThoughtFlow chapter-note payload builder.
 *
 * A chapter group is either:
 *  - single: one ThoughtFlow note with every question-answer pair appended in order;
 *  - linked: one parent chapter node with one connected child note per question.
 * A group without chapter metadata keeps the earlier behaviour: group name is
 * the chapter title. A question can also carry an explicit legacy `chapter` name.
 */
import type { Question, Session } from '../../types'
import { chapterKeyFor, chapterTitleFor } from '../chapters'

export const NOTES_PROTOCOL = 1

export interface ChapterIdentity {
  chapterKey: string
  chapterTitle: string
  chapterOrder: number
  structure: 'single' | 'linked'
  nodeId?: string | number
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
  structure?: 'single' | 'linked'
  existingNodeId?: string | number
}

export interface ChapterEnsurePayload {
  protocol: 1
  sessionId: string
  sessionTitle: string
  chapterKey: string
  chapterTitle: string
  chapterOrder: number
  structure?: 'single' | 'linked'
  existingNodeId?: string | number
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
      structure: 'single',
    }
  }
  if (question.groupId) {
    const group = session.groups?.find((g) => g.id === question.groupId)
    const anchor = session.questions.find((q) => q.groupId === question.groupId) ?? question
    if (group?.chapter?.enabled) {
      const nodeId = group.chapter.nodeId
      return {
        chapterKey: chapterKeyFor(session.id, group),
        chapterTitle: chapterTitleFor(group),
        chapterOrder: group.chapter.number ?? orderOf(anchor),
        structure: group.chapter.mode === 'linked' ? 'linked' : 'single',
        ...(nodeId !== undefined && nodeId !== null ? { nodeId } : {}),
      }
    }
    const title = clean(group?.name, 200) || 'Chapter'
    return {
      chapterKey: `${session.id}:group:${question.groupId}`,
      chapterTitle: title,
      chapterOrder: orderOf(anchor),
      structure: 'single',
    }
  }
  const fallback = clean(session.doc?.name, 200) || clean(session.name, 200) || 'Chapter'
  return {
    chapterKey: `${session.id}:main`,
    chapterTitle: fallback,
    chapterOrder: 0,
    structure: 'single',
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
    structure: chapter.structure,
    ...(chapter.nodeId !== undefined ? { existingNodeId: chapter.nodeId } : {}),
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
    structure: chapter.structure,
    ...(chapter.nodeId !== undefined ? { existingNodeId: chapter.nodeId } : {}),
  }
}
