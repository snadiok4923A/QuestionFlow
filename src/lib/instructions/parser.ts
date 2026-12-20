/**
 * Local instruction parser for question organization.
 *
 * Turns simple English, Bengali and Banglish commands into a preview plan.
 * Only the session's own groups and question ids are touched; question order
 * never changes. The parser needs no AI service and no ThoughtFlow connection.
 */
import type { QuestionGroup, Session } from '../../types'
import { chapterTitleFor, nextChapterNumber } from '../chapters'

export interface InstructionPreviewItem {
  kind: 'group' | 'chapter' | 'assign' | 'rename' | 'noop'
  text: string
}

export interface InstructionPlanResult {
  groups: QuestionGroup[]
  questionGroupIds: Record<string, string | undefined>
}

export interface InstructionPlan {
  text: string
  hasChanges: boolean
  preview: InstructionPreviewItem[]
  warnings: string[]
  errors: string[]
  opCount: number
  result: InstructionPlanResult | null
}

interface ChapterRef {
  number?: number
  name?: string
}

interface ParsedCommand {
  raw: string
  kind: 'group' | 'chapter' | 'assign' | 'rename'
  numbers: number[]
  rangeWarnings: string[]
  rangeError?: string
  chapterRef?: ChapterRef
  groupName?: string
  newName?: string
  selected?: boolean
}

const BENGALI_DIGITS = '০১২৩৪৫৬৭৮৯'

function normalizeText(value: string): string {
  return value
    .replace(/[০-৯]/g, (char) => String(BENGALI_DIGITS.indexOf(char)))
    .replace(/[“”"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function stripTrailingVerbs(value: string): string {
  return value
    .replace(/\s+(?:koro|kore|kro|den|dao|din|banao|kor|please|করো|করে|দিন|দাও|বানাও|পরিবর্তন\s+করে|বদলে)\s*$/i, '')
    .replace(/[.।!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function stripQuotes(value: string): string {
  return value.replace(/^[\s:—–=-]+|[\s:—–=-]+$/g, '').replace(/\s+/g, ' ').trim()
}

/** Splits one text area into separate commands. */
export function splitInstructions(text: string): string[] {
  // New lines must survive until here, so split the raw text first.
  const rawParts = String(text ?? '')
    .split(/\r?\n|[;।]/)
    .map((part) => normalizeText(part))
    .filter(Boolean)
  const parts = rawParts
    .flatMap((part) => part.split(/\s+(?:then|and\s+then|তারপর|এরপর)\s+/i))
    // "Group 1-9 and make it Chapter 1" style joins.
    .flatMap((part) =>
      part.split(/\s+(?:and|এবং)\s+(?=(?:make|create|group|rename|assign|set|link|chapter|প্রশ্ন|চ্যাপ্টার|অধ্যায়)\b)/i),
    )
    .map((part) => part.trim())
    .filter(Boolean)
  return parts
}

/** Converts ranges such as "1 to 9", "1-9", "1 theke 9" into numbers. */
function expandNumbers(segment: string, total: number): {
  numbers: number[]
  warnings: string[]
  error?: string
} {
  const warnings: string[] = []
  const numbers: number[] = []
  const text = normalizeText(segment)
  let error: string | undefined
  const rangeRe = /(\d+)\s*(?:to|theke|thru|through|till|until|থেকে|[-–—])\s*(\d+)/gi
  let lastIndex = 0
  let match: RegExpExecArray | null
  const addRange = (start: number, end: number) => {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return
    if (start > end) {
      error = `range ${start}–${end} is reversed and was skipped.`
      return
    }
    let from = start
    let to = end
    if (to - from > 500) {
      error = `range ${start}–${end} is too large and was skipped.`
      return
    }
    if (from < 1) {
      warnings.push(`Question number ${from} is invalid and was skipped.`)
      from = 1
    }
    if (total > 0 && from > total) {
      warnings.push(`Question range ${start}–${end} is outside the list (1–${total}) and was skipped.`)
      return
    }
    if (total > 0 && to > total) {
      warnings.push(`Question range ${start}–${end} goes past the list; using ${start}–${total}.`)
      to = total
    }
    for (let n = from; n <= to; n += 1) numbers.push(n)
  }
  while ((match = rangeRe.exec(text)) !== null) {
    const before = text.slice(lastIndex, match.index)
    for (const single of before.match(/\d+/g) ?? []) addRange(Number(single), Number(single))
    addRange(Number(match[1]), Number(match[2]))
    lastIndex = match.index + match[0].length
    if (error) break
  }
  if (!error) {
    const tail = text.slice(lastIndex)
    for (const single of tail.match(/\d+/g) ?? []) addRange(Number(single), Number(single))
  }
  if (error) return { numbers: [], warnings, error }
  // Duplicate question numbers are removed without changing their order.
  const seen = new Set<number>()
  const unique: number[] = []
  for (const n of numbers) {
    if (seen.has(n)) continue
    seen.add(n)
    unique.push(n)
  }
  return { numbers: unique, warnings }
}

function parseChapterRef(text: string): ChapterRef | undefined {
  const n = normalizeText(text)
  const match = /(?:chapter|chap|ch|অধ্যায়|চ্যাপ্টার|cheptar)\s*(\d+)(?:\s*(?:[:=—–-]|named|called|নামে|নাম)\s*(.+))?/i.exec(n)
  if (!match) {
    if (/(?:chapter|chap|ch|অধ্যায়|চ্যাপ্টার|cheptar)\b/i.test(n)) return {}
    return undefined
  }
  const ref: ChapterRef = { number: Number(match[1]) }
  if (match[2]) {
    const name = stripTrailingVerbs(stripQuotes(match[2]))
    if (name) ref.name = name
  }
  return ref
}

/** Removes the chapter clause so chapter numbers are not read as question numbers. */
function stripChapterClause(text: string): string {
  return normalizeText(text)
    .replace(/(?:assign|add|put|move|make|set|join)\s+(?:the\s+)?/i, '')
    .replace(/(?:into|to|in|e|এ|তে|->|→)\s*(?:the\s+)?(?:chapter|chap|ch|অধ্যায়|চ্যাপ্টার|cheptar)\b.*$/i, '')
    .replace(/(?:chapter|chap|ch|অধ্যায়|চ্যাপ্টার|cheptar)\s*\d*.*$/i, '')
    .replace(/\b(?:questions?|qs?|প্রশ্ন(?:গুলো|গুলি)?|selected|the|from|of|using|for|these|numbers?|no\.?|নির্বাচিত)\b/gi, ' ')
    .replace(/[:,]/g, ' ')
}

function parseGroupName(text: string): string | undefined {
  const match = /(?:named|called|name|নাম|নামে)\s+([^,]+)$/i.exec(normalizeText(text))
  if (!match) return undefined
  const name = stripTrailingVerbs(stripQuotes(match[1]))
  return name || undefined
}

function parseRenameCommand(normalized: string): ParsedCommand | null {
  const n = normalized
  const patterns = [
    /^(?:rename|change|set|পুনঃনামকরণ)\s+(?:the\s+)?(?:chapter|chap|ch|অধ্যায়|চ্যাপ্টার)\s*(\d+)\s*(?:to|as|into|->|→|:|=|—|-|এর\s+নাম|নাম)\s*(.+)$/i,
    /^(?:chapter|chap|ch|অধ্যায়|চ্যাপ্টার)\s*(\d+)\s*(?:er\s+naam|er\s+nam|এর\s+নাম|নাম|rename|naam)\s*(?:change\s+kore|bodle|পরিবর্তন\s+করে|বদলে|to|as|→|->)?\s*(.+)$/i,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(n)
    if (!match) continue
    const newName = stripTrailingVerbs(stripQuotes(match[2]))
    if (!newName) continue
    return {
      raw: n,
      kind: 'rename',
      numbers: [],
      rangeWarnings: [],
      chapterRef: { number: Number(match[1]) },
      newName,
    }
  }
  return null
}

function parseOneCommand(raw: string, total: number): ParsedCommand | { error: string; raw: string } | null {
  const n = normalizeText(raw)
  if (!n) return null
  if (n.length < 3) return { error: `Instruction is too short: "${raw}".`, raw }

  const rename = parseRenameCommand(n)
  if (rename) return rename

  // Bengali words are not ASCII word characters, so use whitespace boundaries.
  const hasGroupWord = /(?:^|\s)(?:group|grup|গ্রুপ|একত্র|ekotro)(?=\s|$)/i.test(n)
  const hasChapterWord = /(?:^|\s)(?:chapter|chap|chapters|অধ্যায়|চ্যাপ্টার|cheptar)(?=\s|$)/i.test(n)
  const hasSelected = /(?:^|\s)(?:selected|নির্বাচিত|barchito|bachito)(?=\s|$)/i.test(n)
  const hasAssignWord = /(?:^|\s)(?:assign|add|put|move|join)[a-z]*(?=\s|$)|যোগ|দিন|dao|de/i.test(n)
  const hasCreateWord = /(?:^|\s)(?:create|make|new|নতুন|তৈরি|banao|banaw|koro|koro?)(?=\s|$)|তৈরি|বানাও/i.test(n)

  if (!hasGroupWord && !hasChapterWord && !hasAssignWord) {
    return { error: `Could not understand: "${raw}". Try "Make questions 1-9 Chapter 1".`, raw }
  }

  const chapterRef = hasChapterWord ? parseChapterRef(n) : undefined

  if (hasSelected) {
    if (hasChapterWord || hasAssignWord || hasGroupWord) {
      if (!hasChapterWord && hasGroupWord && !hasCreateWord) {
        return { error: `Could not understand: "${raw}".`, raw }
      }
      const ref = chapterRef && (chapterRef.number !== undefined || chapterRef.name)
        ? chapterRef
        : chapterRef ?? {}
      return {
        raw: n,
        kind: 'chapter',
        selected: true,
        numbers: [],
        rangeWarnings: [],
        chapterRef: ref,
      }
    }
  }

  const numbersPart = stripChapterClause(n)
  const expanded = expandNumbers(numbersPart, total)
  if (expanded.error) {
    return { raw: n, kind: 'chapter', numbers: [], rangeWarnings: expanded.warnings, rangeError: expanded.error }
  }
  const numbers = expanded.numbers

  if (hasChapterWord) {
    if (!numbers.length && !hasCreateWord) {
      return { raw: n, kind: 'chapter', numbers: [], rangeWarnings: expanded.warnings }
    }
    return {
      raw: n,
      kind: 'chapter',
      numbers,
      rangeWarnings: expanded.warnings,
      chapterRef,
    }
  }

  if (hasGroupWord) {
    const groupName = parseGroupName(n)
    return {
      raw: n,
      kind: 'group',
      numbers,
      rangeWarnings: expanded.warnings,
      groupName,
    }
  }

  return { error: `Could not understand: "${raw}".`, raw }
}

function numberRanges(numbers: number[]): string {
  if (!numbers.length) return ''
  const sorted = [...numbers].sort((a, b) => a - b)
  const parts: string[] = []
  let start = sorted[0]
  let prev = sorted[0]
  for (let i = 1; i <= sorted.length; i += 1) {
    const value = sorted[i]
    if (value === prev + 1) {
      prev = value
      continue
    }
    parts.push(start === prev ? String(start) : `${start}–${prev}`)
    start = value
    prev = value
  }
  return parts.join(', ')
}

function findChapterGroup(groups: QuestionGroup[], ref: ChapterRef): QuestionGroup | undefined {
  const name = ref.name?.trim().toLowerCase()
  return groups.find((group) => {
    if (!group.chapter?.enabled) return false
    if (ref.number !== undefined && group.chapter.number === ref.number) return true
    const title = chapterTitleFor(group).toLowerCase()
    if (ref.number !== undefined && new RegExp(`\\bchapter\\s*${ref.number}\\b`, 'i').test(title)) return true
    if (name) {
      if ((group.chapter.name ?? '').trim().toLowerCase() === name) return true
      if (title === name || title === `chapter ${ref.number} — ${name}`) return true
      if (group.name.trim().toLowerCase() === name) return true
    }
    return false
  })
}

/**
 * Builds a preview plan without changing the session. The result holds the
 * final groups and question-to-group map when the user presses Apply.
 */
export function planInstructions(
  session: Session,
  text: string,
  selectedIds: string[] = [],
): InstructionPlan {
  const warnings: string[] = []
  const errors: string[] = []
  const preview: InstructionPreviewItem[] = []
  const commands = splitInstructions(text)
  if (!commands.length) {
    return {
      text,
      hasChanges: false,
      preview: [{ kind: 'noop', text: 'Type an instruction first.' }],
      warnings,
      errors,
      opCount: 0,
      result: null,
    }
  }

  const groups: QuestionGroup[] = (session.groups ?? []).map((group) => ({
    ...group,
    ...(group.chapter ? { chapter: { ...group.chapter } } : {}),
  }))
  const groupOf = new Map<string, string | undefined>()
  for (const question of session.questions) groupOf.set(question.id, question.groupId)
  const position = new Map(session.questions.map((question, index) => [question.id, index + 1]))
  const questionById = new Map(session.questions.map((question) => [question.id, question]))
  const selectedExisting = selectedIds.filter((id) => questionById.has(id))
  let opCount = 0
  let hasChanges = false

  const questionLabel = (ids: string[]) =>
    numberRanges(ids.map((id) => position.get(id) ?? 0).filter((n) => n > 0))

  const resolveNumbers = (numbers: number[], numbersFromSelected = false): string[] => {
    if (numbersFromSelected) return selectedExisting
    const ids: string[] = []
    const seen = new Set<number>()
    for (const n of numbers) {
      if (seen.has(n)) continue
      seen.add(n)
      if (n < 1 || n > session.questions.length) {
        warnings.push(`Question number ${n} is outside the list (1–${session.questions.length}) and was skipped.`)
        continue
      }
      ids.push(session.questions[n - 1].id)
    }
    // Keep the original question order inside every group.
    return session.questions.filter((question) => ids.includes(question.id)).map((question) => question.id)
  }

  const describeGroup = (group: QuestionGroup) =>
    group.chapter?.enabled ? `"${chapterTitleFor(group)}"` : `"${group.name}"`

  const makeChapterGroup = (ref: ChapterRef, forcedNumber?: number): QuestionGroup => {
    const number = ref.number ?? forcedNumber ?? nextChapterNumber(groups)
    const name = ref.name?.trim() || undefined
    const title = `Chapter ${number}${name ? ` — ${name}` : ''}`
    const group: QuestionGroup = {
      id: crypto.randomUUID(),
      name: title,
      answerMode: 'separate',
      chapter: { enabled: true, number, ...(name ? { name } : {}), mode: 'single' },
    }
    groups.push(group)
    return group
  }

  const nextGroupNumber = () => {
    const used = new Set(groups.map((group) => Number(/^Group (\d+)$/.exec(group.name)?.[1] ?? 0)))
    let next = 1
    while (used.has(next)) next += 1
    return next
  }

  const assignQuestions = (target: QuestionGroup, ids: string[], label: string) => {
    const moved: string[] = []
    let changed = 0
    for (const id of ids) {
      const previous = groupOf.get(id)
      if (previous && previous !== target.id) {
        const old = groups.find((group) => group.id === previous)
        if (old) moved.push(`Question ${position.get(id)} moved from ${describeGroup(old)} to ${describeGroup(target)}.`)
      }
      if (previous !== target.id) changed += 1
      groupOf.set(id, target.id)
    }
    for (const line of moved) if (!warnings.includes(line)) warnings.push(line)
    if (changed > 0) {
      hasChanges = true
      opCount += 1
      preview.push({
        kind: target.chapter?.enabled ? 'chapter' : 'group',
        text: `${label} ${describeGroup(target)}: questions ${questionLabel(ids)} (${ids.length} ${ids.length === 1 ? 'question' : 'questions'})`,
      })
    } else {
      preview.push({ kind: 'noop', text: `No change: questions ${questionLabel(ids)} are already in ${describeGroup(target)}.` })
    }
  }

  for (const raw of commands) {
    const parsed = parseOneCommand(raw, session.questions.length)
    if (!parsed) continue
    if ('error' in parsed) {
      errors.push(parsed.error)
      continue
    }
    if (parsed.rangeError) {
      errors.push(`${parsed.raw}: ${parsed.rangeError}`)
      continue
    }
    for (const item of parsed.rangeWarnings) if (!warnings.includes(item)) warnings.push(item)

    if (parsed.kind === 'rename') {
      const ref = parsed.chapterRef ?? {}
      const target = findChapterGroup(groups, ref)
      if (!target) {
        warnings.push(`Chapter ${ref.number ?? ref.name ?? ''} was not found.`.replace(/\s+/g, ' '))
        preview.push({ kind: 'noop', text: `No change: chapter ${ref.number ?? ''} is not assigned to any group.` })
        continue
      }
      const before = chapterTitleFor(target)
      if (!target.chapter) target.chapter = { enabled: true }
      target.chapter.name = parsed.newName
      const after = chapterTitleFor(target)
      if (before === after) {
        preview.push({ kind: 'noop', text: `No change: chapter is already named "${after}".` })
        continue
      }
      hasChanges = true
      opCount += 1
      preview.push({ kind: 'rename', text: `Rename "${before}" to "${after}"` })
      continue
    }

    if (parsed.kind === 'group') {
      const ids = resolveNumbers(parsed.numbers)
      if (ids.length < 2) {
        warnings.push(`"${parsed.raw}": a group needs at least two questions.`)
        continue
      }
      const existing = groups.find((group) => {
        if (group.chapter?.enabled) return false
        const members = session.questions.filter((q) => groupOf.get(q.id) === group.id).map((q) => q.id)
        return members.length === ids.length && members.every((id) => ids.includes(id))
      })
      if (existing) {
        preview.push({ kind: 'noop', text: `No change: questions ${questionLabel(ids)} are already in "${existing.name}".` })
        continue
      }
      const name = parsed.groupName || `Group ${nextGroupNumber()}`
      const group: QuestionGroup = {
        id: crypto.randomUUID(),
        name,
        answerMode: 'separate',
      }
      groups.push(group)
      assignQuestions(group, ids, `Create group "${name}" and add`)
      continue
    }

    if (parsed.kind === 'chapter') {
      const ids = parsed.selected ? resolveNumbers([], true) : resolveNumbers(parsed.numbers)
      const ref = parsed.chapterRef ?? {}
      const existing = ref.number !== undefined || ref.name ? findChapterGroup(groups, ref) : undefined
      if (!ids.length) {
        if (parsed.selected) warnings.push(`"${parsed.raw}": select at least one question first.`)
        else warnings.push(`"${parsed.raw}": no valid question numbers were found.`)
        continue
      }
      let target = existing
      let created = false
      if (!target) {
        target = makeChapterGroup(ref)
        created = true
        hasChanges = true
        opCount += 1
        preview.push({
          kind: 'chapter',
          text: `Create ${describeGroup(target)} with questions ${questionLabel(ids)} (${ids.length} ${ids.length === 1 ? 'question' : 'questions'})`,
        })
        for (const id of ids) {
          const previous = groupOf.get(id)
          if (previous && previous !== target.id) {
            const old = groups.find((group) => group.id === previous)
            if (old) {
              const line = `Question ${position.get(id)} moved from ${describeGroup(old)} to ${describeGroup(target)}.`
              if (!warnings.includes(line)) warnings.push(line)
            }
          }
          if (previous !== target.id) groupOf.set(id, target.id)
        }
      } else {
        if (ref.name && target.chapter?.enabled && target.chapter.name !== ref.name) {
          // A named chapter refers to the same number; keep the existing name unless it is empty.
          if (!target.chapter.name) {
            target.chapter.name = ref.name
            hasChanges = true
          }
        }
        assignQuestions(target, ids, 'Assign questions')
      }
      continue
    }
  }

  if (!hasChanges && !preview.length && !errors.length && !warnings.length) {
    preview.push({ kind: 'noop', text: 'No changes to apply.' })
  }

  const questionGroupIds: Record<string, string | undefined> = {}
  for (const question of session.questions) questionGroupIds[question.id] = groupOf.get(question.id)

  return {
    text,
    hasChanges,
    preview,
    warnings,
    errors,
    opCount,
    result: hasChanges ? { groups, questionGroupIds } : null,
  }
}

/** Applies a preview plan to the session without changing the question order. */
export function applyInstructionPlan(session: Session, plan: InstructionPlan): Session {
  if (!plan.hasChanges || !plan.result) return session
  const { groups, questionGroupIds } = plan.result
  const questions = session.questions.map((question) => {
    const nextGroupId = questionGroupIds[question.id]
    if (nextGroupId === question.groupId) return question
    return { ...question, groupId: nextGroupId }
  })
  return { ...session, groups, questions }
}
