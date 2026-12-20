import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type Ref,
} from 'react'
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  FileText,
  Filter as FilterIcon,
  Layers,
  List,
  ListChecks,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { cn } from '../lib/utils'
import { Button, Card, Chip, EmptyState, Input, Modal, Textarea } from './ui'
import { QuestionCard } from './questions/QuestionCard'
import { GroupCard } from './questions/GroupCard'
import { PromptBlockCard, PromptSlot } from './questions/PromptBlock'
import { InstructionPanel } from './questions/InstructionPanel'
import { SearchResultsWindow } from './questions/SearchResultsWindow'
import { chapterGroups } from '../lib/chapters'
import { FormatPicker, PromptEditor } from './questions/PromptEditor'
import { DocumentPreview } from './DocumentPreview'
import {
  accumulateSelection,
  edgeScrollSpeed,
  rectFromPoints,
  selectInRect,
  type Rect,
} from '../lib/marquee'
import { orderPromptBlocks } from '../lib/promptBlocks'
import { formatQuickSelection, parseQuickSelection } from '../lib/quickSelect'
import { matchesQuery, tokenizeQuery } from '../lib/search'
import {
  FILTERS,
  filterQuestions,
  selectedInView,
  visibleIds,
  type Filter,
} from '../lib/questionSelection'
import type { AnswerFormat, PromptBlock, Question, QuestionGroup } from '../types'

/** The three exclusive interaction modes of this page. */
type Mode = 'normal' | 'group' | 'prompt'

type PromptTarget =
  | { kind: 'question'; question: Question }
  | { kind: 'group'; group: QuestionGroup }
  | { kind: 'bulk'; ids: string[] }

interface DragState {
  mode: 'group' | 'normal'
  startX: number
  startY: number
  lastX: number
  lastY: number
  base: Set<string>
  applied: Set<string>
  moved: boolean
  startId?: string
  frame: number | null
}

/** The nearest ancestor that really scrolls, so edge scrolling moves the list. */
function findScroller(node: HTMLElement | null): HTMLElement | null {
  let current = node?.parentElement ?? null
  while (current) {
    const style = getComputedStyle(current)
    if (/(auto|scroll)/.test(style.overflowY) && current.scrollHeight > current.clientHeight + 4) {
      return current
    }
    current = current.parentElement
  }
  return null
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const item of a) if (!b.has(item)) return false
  return true
}

function ToolButton({
  icon,
  label,
  onClick,
  active = false,
  disabled = false,
  danger = false,
  title,
  buttonRef,
}: {
  icon: ReactNode
  label: string
  onClick: () => void
  active?: boolean
  disabled?: boolean
  danger?: boolean
  title?: string
  buttonRef?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title ?? label}
      aria-pressed={active}
      className={cn(
        'flex w-full cursor-pointer flex-col items-center gap-1 rounded-lg px-0.5 py-1.5 text-[9px] leading-none transition-colors duration-150',
        'disabled:pointer-events-none disabled:opacity-30',
        active ? 'bg-brand/15 text-brand-soft' : 'text-ink-3 hover:bg-elevated hover:text-ink',
        danger && !active && 'hover:text-brand-soft',
      )}
    >
      {icon}
      <span className="tracking-tight">{label}</span>
    </button>
  )
}

export function QuestionsView() {
  const {
    session,
    groups,
    promptBlocks,
    setView,
    addQuestion,
    deleteSelected,
    selectAll,
    setSelected,
    reorderQuestions,
    splitQuestion,
    mergeWithNext,
    detectDuplicates,
    removeDuplicates,
    setActiveQuestion,
    reExtract,
    createGroup,
    createGroupWithQuestion,
    addQuestionToGroup,
    updateGroup,
    deleteGroup,
    startAllChapters,
    pauseQueue,
    addPromptBlock,
    updatePromptBlock,
    deletePromptBlock,
    movePromptBlock,
    setPromptFor,
    setFormatFor,
    setReviewFor,
    state,
  } = useApp()

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [panel, setPanel] = useState<'search' | 'filter' | 'instruction' | null>(null)
  const [resultsOpen, setResultsOpen] = useState(false)
  const [revealId, setRevealId] = useState<string | null>(null)
  const [pulseId, setPulseId] = useState<string | null>(null)
  const [resultsAnchor, setResultsAnchor] = useState<{ left: number; top: number } | null>(null)
  const searchButtonRef = useRef<HTMLButtonElement | null>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const [splitTarget, setSplitTarget] = useState<Question | null>(null)
  const [splitDraft, setSplitDraft] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null)
  const [newQuestion, setNewQuestion] = useState('')
  const [previewPage, setPreviewPage] = useState<number | undefined>()
  const [previewOpen, setPreviewOpen] = useState(false)
  const [promptTarget, setPromptTarget] = useState<PromptTarget | null>(null)
  const [formatOpen, setFormatOpen] = useState(false)
  const [bulkFormat, setBulkFormat] = useState<AnswerFormat | undefined>()

  const questions = session?.questions ?? []

  const [mode, setMode] = useState<Mode>('normal')
  /* Temporary group selection. It never touches the queue's own selection. */
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [quickText, setQuickText] = useState('')
  const [marquee, setMarquee] = useState<Rect | null>(null)

  const listRef = useRef<HTMLOListElement | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const modeRef = useRef<Mode>('normal')
  const pickedRef = useRef<Set<string>>(new Set())

  /* Search never filters the list; it only marks matching questions. */
  const filtered = useMemo(() => filterQuestions(questions, filter), [questions, filter])

  /** Questions with a Cyan outline, in list order. The results window uses the same set. */
  const searchMatches = useMemo(() => {
    const tokens = tokenizeQuery(query)
    if (!tokens.length) return []
    const positions = new Map(questions.map((question, index) => [question.id, index]))
    return filtered
      .filter((question) => matchesQuery(question.text, tokens))
      .map((question) => ({ question, position: positions.get(question.id) ?? 0 }))
  }, [filtered, questions, query])

  const searchMatchIds = useMemo(
    () => new Set(searchMatches.map((match) => match.question.id)),
    [searchMatches],
  )

  /** Group names and live member counts for the search results menu. */
  const groupSummaries = useMemo(
    () =>
      groups.map((group) => ({
        id: group.id,
        name: group.name,
        count: questions.filter((question) => question.groupId === group.id).length,
      })),
    [groups, questions],
  )

  /** The visible list order is the numbering for the quick selection input. */
  const quickQuestionIds = useMemo(() => filtered.map((q) => q.id), [filtered])
  const quickTargets = useMemo(
    () => filtered.map((q) => (q.groupId ? null : q.id)),
    [filtered],
  )

  const selected = questions.filter((q) => q.selected)
  const selectedIds = selected.map((q) => q.id)
  const visibleSelected = useMemo(() => selectedInView(questions, filter), [questions, filter])
  const visibleSelectedIds = visibleSelected.map((q) => q.id)
  const visibleQuestionIds = useMemo(() => visibleIds(questions, filter), [questions, filter])
  const assignedChapters = useMemo(() => (session ? chapterGroups(session) : []), [session])
  const chapterRun = session?.chapterRun
  const duplicateCount = questions.filter((q) => q.duplicateOf).length
  const reviewCount = selected.filter((q) => q.needsReview).length
  const allFilteredSelected = filtered.length > 0 && filtered.every((q) => q.selected)
  const inGroup = mode === 'group'
  const inPrompt = mode === 'prompt'

  /** Rows in list order. Prompt blocks are instructions, so they are not rows. */
  const blocks = useMemo(() => {
    const position = new Map(filtered.map((question, index) => [question.id, index]))
    const list: Array<
      | { kind: 'group'; group: QuestionGroup; members: Question[]; end: number }
      | { kind: 'single'; question: Question; end: number }
    > = []
    const seen = new Set<string>()
    for (const question of filtered) {
      if (question.groupId && !seen.has(question.groupId)) {
        const group = groups.find((item) => item.id === question.groupId)
        if (group) {
          seen.add(group.id)
          const members = questions.filter((item) => item.groupId === group.id)
          const ends = members
            .map((item) => position.get(item.id))
            .filter((index): index is number => index !== undefined)
          list.push({
            kind: 'group',
            group,
            members,
            end: ends.length ? Math.max(...ends) : position.get(question.id) ?? 0,
          })
          continue
        }
      }
      if (question.groupId && seen.has(question.groupId)) continue
      list.push({
        kind: 'single',
        question,
        end: position.get(question.id) ?? list.length,
      })
    }
    return list
  }, [filtered, questions, groups])

  /** Which visible slot each prompt block belongs to: index in `filtered`, or -1. */
  const blockSlots = useMemo(() => {
    const position = new Map(filtered.map((question, index) => [question.id, index]))
    const slots = new Map<number, PromptBlock[]>()
    for (const { block, anchor } of orderPromptBlocks(questions, promptBlocks)) {
      let at = -1
      for (let i = Math.min(anchor, questions.length - 1); i >= 0; i -= 1) {
        const index = position.get(questions[i].id)
        if (index !== undefined) {
          at = index
          break
        }
      }
      const rows = slots.get(at) ?? []
      rows.push(block)
      slots.set(at, rows)
    }
    return slots
  }, [questions, filtered, promptBlocks])

  /** Updates the group selection. The text mirrors it unless the input is being typed in. */
  const commitPicked = (
    next: Set<string>,
    text = formatQuickSelection(quickQuestionIds, next),
  ) => {
    pickedRef.current = next
    setPicked(next)
    setQuickText(text)
  }

  const clearPicked = () => {
    pickedRef.current = new Set()
    setPicked(new Set())
    setQuickText('')
  }

  const changeQuickSelection = (value: string) => {
    const next = parseQuickSelection(value, quickTargets)
    pickedRef.current = next
    setPicked(next)
    setQuickText(value)
  }

  /** Turns Search off and removes its query, outlines, popup and menus. */
  const deactivateSearch = () => {
    setQuery('')
    setResultsOpen(false)
    setRevealId(null)
    setPulseId(null)
    setPanel(null)
  }

  const exitMode = () => {
    deactivateSearch()
    cancelMarquee()
    clearPicked()
    setMode('normal')
  }

  const startGroupMode = () => {
    deactivateSearch()
    cancelMarquee()
    clearPicked()
    setMode('group')
  }

  const startPromptMode = () => {
    deactivateSearch()
    cancelMarquee()
    clearPicked()
    setMode('prompt')
  }

  const finishGroup = () => {
    const ids = questions.filter((q) => pickedRef.current.has(q.id) && !q.groupId).map((q) => q.id)
    if (ids.length < 2) return
    exitMode()
    createGroup(ids)
  }

  /* --------------------------------------------------------- marquee drag */

  /** Recomputes the box and the cards it touches. Runs at once on every move. */
  const applyMarquee = () => {
    const drag = dragRef.current
    if (!drag) return
    const list = listRef.current
    const rect = rectFromPoints(drag.startX, drag.startY, drag.lastX, drag.lastY)
    if (rect.width > 3 || rect.height > 3) drag.moved = true
    if (!drag.moved) return
    setMarquee(rect)
    const boxes = Array.from(list?.querySelectorAll<HTMLElement>('[data-qf-qid]') ?? [])
      .map((element) => ({ id: element.dataset.qfQid ?? '', rect: element.getBoundingClientRect() }))
      .filter((box) => box.id)
    const ids = selectInRect(boxes, rect)
    if (drag.mode === 'group') {
      // A card the box ever touched stays in the drag's own set, so it is not
      // dropped when the box moves on or the card scrolls away.
      const usable = ids.filter(
        (id) => !questions.find((question) => question.id === id)?.groupId,
      )
      const next = accumulateSelection(drag.base, drag.applied, usable)
      if (!sameSet(pickedRef.current, next)) commitPicked(next)
    } else {
      const fresh = ids.filter((id) => !drag.applied.has(id))
      if (fresh.length) {
        for (const id of fresh) drag.applied.add(id)
        setSelected(fresh, true)
      }
    }
  }
  const applyRef = useRef(applyMarquee)
  applyRef.current = applyMarquee

  /** Keeps scrolling and reselecting while the pointer rests near an edge. */
  const runFrame = () => {
    const drag = dragRef.current
    if (!drag) return
    const scroller = findScroller(listRef.current)
    const bounds = scroller?.getBoundingClientRect()
    const speed = edgeScrollSpeed(drag.lastY, bounds?.top ?? 0, bounds?.bottom ?? window.innerHeight)
    if (speed !== 0) {
      const target: HTMLElement | Window = scroller ?? window
      target.scrollBy({ top: speed, behavior: 'auto' })
    }
    applyRef.current()
    drag.frame = requestAnimationFrame(() => frameRef.current())
  }
  const frameRef = useRef(runFrame)
  frameRef.current = runFrame

  /** Closes the results window, then scrolls to the question's original card. */
  const showSearchResult = (id: string) => {
    setResultsOpen(false)
    setRevealId(id)
  }

  const searchIsActive = panel === 'search' || resultsOpen || query.trim() !== ''

  /** Floating Results pill: only while the Search panel is open with a query. */
  const showFloatingResults = panel === 'search' && mode === 'normal' && query.trim() !== ''

  useLayoutEffect(() => {
    if (!showFloatingResults) return
    const measure = () => {
      const rect = searchButtonRef.current?.getBoundingClientRect()
      if (!rect) return
      const left = rect.left
      const top = rect.top + rect.height / 2
      setResultsAnchor((previous) =>
        previous && previous.left === left && previous.top === top ? previous : { left, top },
      )
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [showFloatingResults])

  useEffect(() => {
    if (!revealId) return
    // The short wait lets a collapsed group open before the card is located.
    const timer = window.setTimeout(() => {
      const card = listRef.current?.querySelector<HTMLElement>(`[data-qf-qid="${revealId}"]`)
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' })
        setPulseId(revealId)
      }
      setRevealId(null)
    }, 30)
    return () => window.clearTimeout(timer)
  }, [revealId])

  /* The target outline pulses for about three seconds, then Cyan returns. */
  useEffect(() => {
    if (!pulseId) return
    const timer = window.setTimeout(() => setPulseId(null), 3000)
    return () => window.clearTimeout(timer)
  }, [pulseId])

  const togglePicked = (id: string) => {
    const next = new Set(pickedRef.current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    commitPicked(next)
  }

  const startMarquee = (event: ReactMouseEvent<HTMLOListElement>) => {
    if (event.button !== 0) return
    const cell = (event.target as HTMLElement).closest('[data-qf-qid]') as HTMLElement | null
    const id = cell?.dataset.qfQid

    if (!event.shiftKey) {
      // In Group Mode a plain click only selects or deselects the card.
      if (!inGroup || !id) return
      event.preventDefault()
      togglePicked(id)
      return
    }

    event.preventDefault()
    if (dragRef.current) cancelMarquee()
    const base =
      mode === 'group'
        ? new Set(pickedRef.current)
        : new Set(questions.filter((question) => question.selected).map((question) => question.id))
    dragRef.current = {
      mode: mode === 'group' ? 'group' : 'normal',
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      base,
      applied: new Set(),
      moved: false,
      startId: id,
      frame: null,
    }
    document.body.style.userSelect = 'none'
    dragRef.current.frame = requestAnimationFrame(() => frameRef.current())
  }

  const endMarquee = () => {
    const drag = dragRef.current
    dragRef.current = null
    setMarquee(null)
    document.body.style.userSelect = ''
    if (!drag) return
    if (drag.frame !== null) cancelAnimationFrame(drag.frame)
    // A shift-click without movement selects or deselects the one card.
    if (drag.moved || !drag.startId) return
    if (drag.mode === 'group') togglePicked(drag.startId)
    else setSelected([drag.startId], !questions.find((q) => q.id === drag.startId)?.selected)
  }

  const cancelMarquee = () => {
    const drag = dragRef.current
    dragRef.current = null
    setMarquee(null)
    document.body.style.userSelect = ''
    if (!drag) return
    if (drag.frame !== null) cancelAnimationFrame(drag.frame)
    if (drag.mode === 'normal') {
      if (drag.applied.size) setSelected([...drag.applied], false)
    } else {
      commitPicked(new Set(drag.base))
    }
  }

  const handlers = useRef({ end: endMarquee, cancel: cancelMarquee, exit: exitMode })
  handlers.current = { end: endMarquee, cancel: cancelMarquee, exit: exitMode }
  modeRef.current = mode

  useEffect(() => {
    const onMove = (event: MouseEvent) => {
      const drag = dragRef.current
      if (!drag) return
      drag.lastX = event.clientX
      drag.lastY = event.clientY
      applyRef.current()
    }
    const onUp = () => handlers.current.end()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (dragRef.current) {
        handlers.current.cancel()
        return
      }
      if (modeRef.current !== 'normal') handlers.current.exit()
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('keydown', onKey)
      document.body.style.userSelect = ''
    }
  }, [])

  /* --------------------------------------------------------------- dialogs */

  const openSplit = (question: Question) => {
    setSplitTarget(question)
    setSplitDraft(question.text)
  }

  const splitParts = splitDraft
    .split(/\n\s*\n/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  const onDrop = (event: DragEvent<HTMLLIElement>, index: number) => {
    event.preventDefault()
    if (dragIndex === null || dragIndex === index) {
      setDragIndex(null)
      setOverIndex(null)
      return
    }
    const from = questions.findIndex((q) => q.id === filtered[dragIndex]?.id)
    const to = questions.findIndex((q) => q.id === filtered[index]?.id)
    if (from >= 0 && to >= 0) reorderQuestions(from, to)
    setDragIndex(null)
    setOverIndex(null)
  }

  if (!session) return null

  const editor = promptTarget
    ? promptTarget.kind === 'question'
      ? {
          title: 'Question prompt',
          description: 'Applies to this question only. It overrides the group prompt.',
          initialPrompt: promptTarget.question.prompt,
          initialFormat: promptTarget.question.format,
          onSave: (prompt: string, format?: AnswerFormat) => {
            setPromptFor([promptTarget.question.id], prompt)
            setFormatFor([promptTarget.question.id], format)
          },
        }
      : promptTarget.kind === 'group'
        ? {
            title: 'Group prompt',
            description: 'Every question in the group uses this prompt and format.',
            initialPrompt: promptTarget.group.prompt,
            initialFormat: promptTarget.group.format,
            onSave: (prompt: string, format?: AnswerFormat) =>
              updateGroup(promptTarget.group.id, {
                prompt: prompt || undefined,
                format,
              }),
          }
        : {
            title: `Prompt for ${promptTarget.ids.length} questions`,
            description: 'Saved on each selected question and overrides its group prompt.',
            initialPrompt: '',
            initialFormat: bulkFormat,
            onSave: (prompt: string, format?: AnswerFormat) => {
              setPromptFor(promptTarget.ids, prompt)
              setFormatFor(promptTarget.ids, format)
            },
          }
    : null

  const blocksFor = (slot: number) => blockSlots.get(slot) ?? []

  const renderPromptCards = (slot: number) =>
    blocksFor(slot).map((block) => (
      <li key={block.id}>
        <PromptBlockCard
          block={block}
          editable={inPrompt}
          onChange={(text) => updatePromptBlock(block.id, text)}
          onDelete={() => deletePromptBlock(block.id)}
          onMove={(direction) => movePromptBlock(block.id, direction)}
        />
      </li>
    ))

  return (
    <div className="mx-auto w-full max-w-5xl space-y-3 p-4 pb-28 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-brand-soft" />
            <h1 className="text-xl font-semibold tracking-tight text-ink">Questions</h1>
            <span className="rounded-full border border-line bg-elevated px-2 py-0.5 font-mono text-[10px] text-ink-3">
              {questions.length}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-ink-3">
            {visibleSelected.length} selected
            {filter !== 'all' ? ` of ${filtered.length} shown` : ''} · {reviewCount} to review
            {promptBlocks.length > 0 ? ` · ${promptBlocks.length} prompts` : ''}
            {assignedChapters.length > 0
              ? ` · ${assignedChapters.length} ${assignedChapters.length === 1 ? 'chapter' : 'chapters'}${
                  chapterRun
                    ? ` (${chapterRun.chapters.filter((chapter) => chapter.status === 'completed').length}/${chapterRun.chapters.length} done${chapterRun.status === 'running' ? ' · running' : chapterRun.status !== 'completed' ? ` · ${chapterRun.status}` : ''})`
                    : ''
                }`
              : ''}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {assignedChapters.length > 0 && (
            <Button
              size="sm"
              variant="soft"
              disabled={Boolean(session.running) || !assignedChapters.length}
              onClick={() => startAllChapters()}
              title="Process every assigned chapter in chapter order"
            >
              <Play className="h-3.5 w-3.5" />
              {chapterRun && chapterRun.status !== 'completed' ? 'Resume All Chapters' : 'Start All Chapters'}
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={() => setView('queue')} disabled={!questions.length}>
            Queue
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {questions.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title={session.doc ? 'No questions detected' : 'No document yet'}
            description={
              session.doc
                ? 'The text did not contain clear questions. Add them by hand or extract again.'
                : 'Upload a paper or paste text to begin.'
            }
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="primary" onClick={() => setView('upload')}>
                  <Upload className="h-3.5 w-3.5" />
                  Upload
                </Button>
                <Button size="sm" onClick={() => setAddOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  Add question
                </Button>
                {session.doc && (
                  <Button size="sm" variant="ghost" onClick={reExtract} loading={state.extracting}>
                    <RefreshCw className="h-3.5 w-3.5" />
                    Re-extract
                  </Button>
                )}
              </div>
            }
          />
        </Card>
      ) : (
        <div className="flex gap-2.5">
          {/* Fixed left controls for the list only, not the app navigation. */}
          <aside className="sticky top-2 z-20 flex-none self-start">
            <div className="flex w-[54px] flex-col gap-0.5 rounded-xl border border-line bg-surface/95 p-1 backdrop-blur-md">
              <ToolButton
                icon={<ListChecks className="h-3.5 w-3.5" />}
                label="Select"
                active={allFilteredSelected}
                disabled={mode !== 'normal'}
                onClick={() => {
                  if (searchIsActive) deactivateSearch()
                  selectAll(!allFilteredSelected, visibleQuestionIds)
                }}
                title={
                  allFilteredSelected
                    ? filter === 'all'
                      ? 'Deselect all questions'
                      : 'Deselect all questions in this filter'
                    : filter === 'all'
                      ? 'Select all questions'
                      : 'Select all questions in this filter'
                }
              />
              <ToolButton
                icon={<Layers className="h-3.5 w-3.5" />}
                label="Group"
                active={inGroup}
                disabled={mode !== 'normal'}
                onClick={startGroupMode}
                title="Select questions to answer in one submission"
              />
              <ToolButton
                icon={<Wand2 className="h-3.5 w-3.5" />}
                label="Prompt"
                active={inPrompt}
                disabled={mode !== 'normal'}
                onClick={startPromptMode}
                title="Add instructions between questions"
              />
              <ToolButton
                buttonRef={searchButtonRef}
                icon={<Search className="h-3.5 w-3.5" />}
                label="Search"
                active={panel === 'search' || Boolean(query.trim())}
                disabled={mode !== 'normal'}
                onClick={() => setPanel(panel === 'search' ? null : 'search')}
              />
              <ToolButton
                icon={<FilterIcon className="h-3.5 w-3.5" />}
                label="Filter"
                active={panel === 'filter' || filter !== 'all'}
                disabled={mode !== 'normal'}
                onClick={() => {
                  const opening = panel !== 'filter'
                  if (searchIsActive) deactivateSearch()
                  setPanel(opening ? 'filter' : null)
                }}
              />
              <ToolButton
                icon={<Pencil className="h-3.5 w-3.5" />}
                label="Instruction"
                active={panel === 'instruction'}
                disabled={mode !== 'normal'}
                onClick={() => {
                  const opening = panel !== 'instruction'
                  if (searchIsActive) deactivateSearch()
                  setPanel(opening ? 'instruction' : null)
                }}
                title="Organize questions into groups and chapters with written instructions"
              />
              <ToolButton
                icon={<Check className="h-3.5 w-3.5" />}
                label="Review"
                disabled={mode !== 'normal' || !selected.length}
                onClick={() => {
                  if (searchIsActive) deactivateSearch()
                  setReviewFor(selectedIds, reviewCount === 0)
                }}
                title={reviewCount > 0 ? 'Clear the review mark' : 'Mark the selection for review'}
              />
              <ToolButton
                icon={<Copy className="h-3.5 w-3.5" />}
                label="Dupe"
                disabled={mode !== 'normal'}
                onClick={() => {
                  if (searchIsActive) deactivateSearch()
                  if (duplicateCount > 0) removeDuplicates()
                  else detectDuplicates()
                }}
                title={
                  duplicateCount > 0
                    ? `Remove ${duplicateCount} duplicate questions`
                    : 'Find near-identical questions'
                }
              />
              <ToolButton
                icon={<Plus className="h-3.5 w-3.5" />}
                label="Add"
                disabled={mode !== 'normal'}
                onClick={() => {
                  if (searchIsActive) deactivateSearch()
                  setAddOpen(true)
                }}
              />
              <ToolButton
                icon={<Eye className="h-3.5 w-3.5" />}
                label="Source"
                onClick={() => {
                  if (searchIsActive) deactivateSearch()
                  setPreviewOpen(true)
                }}
              />
              <ToolButton
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Delete"
                danger
                disabled={mode !== 'normal' || !visibleSelected.length}
                onClick={() => {
                  if (searchIsActive) deactivateSearch()
                  setDeleteIds(visibleSelectedIds)
                }}
                title={
                  filter === 'all'
                    ? `Delete ${visibleSelected.length} selected ${visibleSelected.length === 1 ? 'question' : 'questions'}`
                    : `Delete ${visibleSelected.length} selected ${visibleSelected.length === 1 ? 'question' : 'questions'} in this filter`
                }
              />
            </div>

            {panel === 'instruction' && mode === 'normal' && (
              <InstructionPanel open onClose={() => setPanel(null)} />
            )}

            {panel && panel !== 'instruction' && mode === 'normal' && (
              <div className="absolute left-[60px] top-0 z-30 w-64 space-y-2 rounded-xl border border-line bg-surface p-2.5 shadow-2xl animate-rise">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase tracking-wider text-ink-3">
                    {panel === 'search' ? 'Search' : 'Filters'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPanel(null)}
                    aria-label="Close panel"
                    className="rounded-md p-1 text-ink-3 hover:bg-elevated hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
                {panel === 'search' ? (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
                    <Input
                      autoFocus
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Search questions"
                      aria-label="Search questions"
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {FILTERS.map((item) => (
                      <Chip key={item.id} active={filter === item.id} onClick={() => setFilter(item.id)}>
                        {item.label}
                        {item.id === 'review' && reviewCount > 0 ? ` ${reviewCount}` : ''}
                        {item.id === 'duplicates' && duplicateCount > 0 ? ` ${duplicateCount}` : ''}
                      </Chip>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-line-soft pt-1.5 text-[10px] text-ink-3">
                  <span>
                    {panel === 'search'
                      ? `${searchMatches.length} ${searchMatches.length === 1 ? 'match' : 'matches'}`
                      : `${filtered.length} shown`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('')
                      setFilter('all')
                    }}
                    className="rounded-md px-1.5 py-0.5 hover:bg-elevated hover:text-ink"
                  >
                    Reset
                  </button>
                </div>
                {selected.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 border-t border-line-soft pt-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1.5 text-[10px]"
                      onClick={() => setPromptTarget({ kind: 'bulk', ids: selectedIds })}
                    >
                      <Wand2 className="h-3 w-3" />
                      Bulk prompt
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1.5 text-[10px]"
                      onClick={() => {
                        setBulkFormat(undefined)
                        setFormatOpen(true)
                      }}
                    >
                      Format
                    </Button>
                  </div>
                )}
              </div>
            )}
          </aside>

          <div className="min-w-0 flex-1 space-y-2">
            {mode !== 'normal' && (
              <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-brand/30 bg-[#0b0709]/95 px-3 py-2 backdrop-blur-md animate-rise">
                {inGroup ? (
                  <>
                    <span className="whitespace-nowrap text-[11px] font-medium text-ink">
                      {picked.size} <span className="font-normal text-ink-3">selected</span>
                    </span>
                    <input
                      type="text"
                      value={quickText}
                      onChange={(event) => changeQuickSelection(event.target.value)}
                      placeholder="e.g. 1-10, 12, 15"
                      aria-label="Quick select questions by list position"
                      autoComplete="off"
                      spellCheck={false}
                      style={{ outline: 'none' }}
                      className="h-7 w-44 shrink-0 rounded-lg border border-line bg-black px-2 text-[11px] text-ink placeholder:text-ink-3 transition-colors focus:border-[#C42759]"
                    />
                    {picked.size < 2 && (
                      <span className="hidden text-[10px] text-ink-3 sm:inline">
                        Shift-drag or click cards
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-[11px] font-medium text-ink">Prompt mode</span>
                )}
                <span className="ml-auto flex items-center gap-1.5">
                  <Button size="sm" variant="ghost" onClick={exitMode}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={inGroup && picked.size < 2}
                    onClick={() => (inGroup ? finishGroup() : exitMode())}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Done
                  </Button>
                </span>
              </div>
            )}

            {filtered.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Search className="h-5 w-5" />}
                  title="No match"
                  action={
                    <Button
                      size="sm"
                      onClick={() => {
                        setQuery('')
                        setFilter('all')
                      }}
                    >
                      Clear
                    </Button>
                  }
                />
              </Card>
            ) : (
              <ol
                ref={listRef}
                onMouseDown={startMarquee}
                className={cn('space-y-2', (inGroup || marquee) && 'select-none')}
                aria-label="Extracted questions"
              >
                {renderPromptCards(-1)}
                {inPrompt && (
                  <li>
                    <PromptSlot onAdd={() => addPromptBlock(null)} />
                  </li>
                )}

                {blocks.map((block) => {
                  const afterId = filtered[block.end]?.id ?? null
                  if (block.kind === 'group') {
                    return (
                      <Fragment key={`group-${block.group.id}`}>
                        <li className="py-1.5">
                          <div className={inGroup ? 'pointer-events-none opacity-60' : undefined}>
                            <GroupCard
                              group={block.group}
                              count={block.members.length}
                              searchMatchCount={
                                block.members.filter((member) => searchMatchIds.has(member.id)).length
                              }
                              reveal={Boolean(revealId) && block.members.some((member) => member.id === revealId)}
                              onUpdate={(patch) => updateGroup(block.group.id, patch)}
                              onDelete={() => deleteGroup(block.group.id)}
                              onEditPrompt={() => setPromptTarget({ kind: 'group', group: block.group })}
                            >
                              {block.members.map((question) => (
                                <QuestionCard
                                  key={question.id}
                                  question={question}
                                  dense
                                  index={questions.findIndex((q) => q.id === question.id)}
                                  searchMatch={searchMatchIds.has(question.id)}
                                  searchPulse={pulseId === question.id}
                                  isActive={question.id === session.activeQuestionId}
                                  onPrompt={() => setPromptTarget({ kind: 'question', question })}
                                  onOpen={() => {
                                    setActiveQuestion(question.id)
                                    setView('queue')
                                  }}
                                  onMove={(direction) => {
                                    const from = questions.findIndex((q) => q.id === question.id)
                                    const to = from + direction
                                    if (to >= 0 && to < questions.length) reorderQuestions(from, to)
                                  }}
                                />
                              ))}
                              {block.members.length < 2 && (
                                <p className="py-1 pl-1 text-[10px] text-ink-3">
                                  Add a second question to this group to send them together.
                                </p>
                              )}
                            </GroupCard>
                          </div>
                        </li>
                        {renderPromptCards(block.end)}
                        {inPrompt && afterId && (
                          <li>
                            <PromptSlot onAdd={() => addPromptBlock(afterId)} />
                          </li>
                        )}
                      </Fragment>
                    )
                  }

                  const question = block.question
                  const index = filtered.findIndex((q) => q.id === question.id)
                  return (
                    <Fragment key={question.id}>
                      <QuestionCard
                        question={question}
                        index={questions.findIndex((q) => q.id === question.id)}
                        isActive={question.id === session.activeQuestionId}
                        selectMode={inGroup}
                        groupSelected={picked.has(question.id)}
                        searchMatch={searchMatchIds.has(question.id)}
                        searchPulse={pulseId === question.id}
                        isDragging={dragIndex === index}
                        isOver={overIndex === index && dragIndex !== index}
                        canMerge={questions.findIndex((q) => q.id === question.id) < questions.length - 1}
                        onDragStart={() => setDragIndex(index)}
                        onDragOver={() => setOverIndex(index)}
                        onDragEnd={() => {
                          setDragIndex(null)
                          setOverIndex(null)
                        }}
                        onDrop={(event) => onDrop(event, index)}
                        onMove={(direction) => {
                          const from = questions.findIndex((q) => q.id === question.id)
                          const to = from + direction
                          if (to >= 0 && to < questions.length) reorderQuestions(from, to)
                        }}
                        onOpen={() => {
                          setActiveQuestion(question.id)
                          setView('queue')
                        }}
                        onPrompt={() => setPromptTarget({ kind: 'question', question })}
                        onSplit={() => openSplit(question)}
                        onMerge={() => mergeWithNext(question.id)}
                      />
                      {renderPromptCards(block.end)}
                      {inPrompt && afterId && (
                        <li>
                          <PromptSlot onAdd={() => addPromptBlock(afterId)} />
                        </li>
                      )}
                    </Fragment>
                  )
                })}
              </ol>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-ink-3">
              <span>
                {inGroup
                  ? 'Shift-drag a box to select · click a card to toggle'
                  : inPrompt
                    ? 'Hover between cards and press plus'
                    : 'Shift-drag to marquee select · drag a card to reorder'}
              </span>
              <span className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (searchIsActive) deactivateSearch()
                    setAddOpen(true)
                  }}
                >
                  <Plus className="h-3 w-3" />
                  Add
                </Button>
                <Button size="sm" variant="ghost" onClick={reExtract} loading={state.extracting}>
                  <RefreshCw className="h-3 w-3" />
                  Re-extract
                </Button>
              </span>
            </div>
          </div>
        </div>
      )}

      {marquee && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-40 rounded-[2px] border border-brand/85 bg-brand/15"
          style={{
            left: marquee.left,
            top: marquee.top,
            width: marquee.width,
            height: marquee.height,
          }}
        />
      )}

      {showFloatingResults && resultsAnchor && (
        <button
          type="button"
          onClick={() => setResultsOpen(true)}
          aria-label={`Open search results, ${searchMatches.length} matching ${searchMatches.length === 1 ? 'question' : 'questions'}`}
          title={`${searchMatches.length} search ${searchMatches.length === 1 ? 'result' : 'results'}`}
          style={{
            left: resultsAnchor.left - 8,
            top: resultsAnchor.top,
            transform: 'translate(-100%, -50%)',
          }}
          className="fixed z-30 inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-[#C42759]/50 bg-[#0a0507]/95 px-2.5 text-[#C42759] shadow-[0_8px_22px_-12px_rgba(196,39,89,0.9)] backdrop-blur-md transition-colors hover:border-[#C42759] hover:bg-[#19090F] animate-fade-in"
        >
          <List className="h-3 w-3" />
          <span className="font-mono text-[10px] font-medium leading-none">
            {searchMatches.length}
          </span>
          <span className="text-[9px] font-medium leading-none tracking-tight">Results</span>
        </button>
      )}

      <SearchResultsWindow
        open={resultsOpen}
        query={query}
        results={searchMatches}
        groups={groupSummaries}
        onQueryChange={setQuery}
        onClose={() => setResultsOpen(false)}
        onSelect={showSearchResult}
        onAddToNewGroup={createGroupWithQuestion}
        onAddToGroup={addQuestionToGroup}
      />

      <PromptEditor
        open={Boolean(promptTarget)}
        onClose={() => setPromptTarget(null)}
        title={editor?.title ?? 'Prompt'}
        description={editor?.description}
        initialPrompt={editor?.initialPrompt}
        initialFormat={editor?.initialFormat}
        onSave={(prompt, format) => editor?.onSave(prompt, format)}
      />

      <Modal
        open={formatOpen}
        onClose={() => setFormatOpen(false)}
        title="Answer format"
        description="Applied to every selected question. A question prompt still wins over the group prompt."
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setBulkFormat(undefined)}>
              Clear
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setFormatFor(selectedIds, bulkFormat)
                setFormatOpen(false)
              }}
            >
              Apply
            </Button>
          </>
        }
      >
        <FormatPicker value={bulkFormat} onChange={setBulkFormat} />
      </Modal>

      <Modal
        open={Boolean(splitTarget)}
        onClose={() => setSplitTarget(null)}
        title="Split question"
        description="Put a blank line between the parts."
        width="max-w-2xl"
        footer={
          <>
            <Button size="sm" onClick={() => setSplitTarget(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={splitParts.length < 2}
              onClick={() => {
                if (splitTarget) splitQuestion(splitTarget.id, splitParts)
                setSplitTarget(null)
              }}
            >
              Split into {splitParts.length}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Textarea
            rows={8}
            value={splitDraft}
            onChange={(event) => setSplitDraft(event.target.value)}
            aria-label="Question text to split"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() =>
                setSplitDraft(
                  (splitDraft.match(/[^.!?।]+[.!?।]+["')\]]?/g) ?? [splitDraft])
                    .map((s) => s.trim())
                    .join('\n\n'),
                )
              }
            >
              <Scissors className="h-3.5 w-3.5" />
              Split at sentences
            </Button>
            <span className="text-[11px] text-ink-3">{splitParts.length} parts</span>
          </div>
          <div className="space-y-1.5">
            {splitParts.map((part, index) => (
              <p
                key={`${index}-${part.slice(0, 12)}`}
                className="rounded-lg border border-line bg-app px-2.5 py-2 text-[11px] leading-relaxed text-ink-2"
              >
                <span className="mr-1.5 font-mono text-brand-soft">{index + 1}.</span>
                {part}
              </p>
            ))}
          </div>
        </div>
      </Modal>

      <Modal
        open={deleteIds !== null}
        onClose={() => setDeleteIds(null)}
        title={`Delete ${deleteIds?.length ?? 0} ${deleteIds?.length === 1 ? 'question' : 'questions'}?`}
        description={
          filter === 'all'
            ? 'Only the selected questions are removed. Other questions, groups, prompt blocks and queue progress stay. You can undo this.'
            : `Only selected questions in this filtered view are removed. ${questions.length - (deleteIds?.length ?? 0)} hidden or unselected questions stay. You can undo this.`
        }
        width="max-w-sm"
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setDeleteIds(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                if (!deleteIds) return
                deleteSelected(deleteIds)
                setDeleteIds(null)
              }}
            >
              <Trash2 className="h-3 w-3" />
              Delete {deleteIds?.length ?? 0}
            </Button>
          </>
        }
      >
        <p className="text-[11px] leading-relaxed text-ink-2">
          You are about to remove{' '}
          <span className="font-semibold text-ink">{deleteIds?.length ?? 0}</span>{' '}
          {deleteIds?.length === 1 ? 'question' : 'questions'}
          {filter !== 'all' ? ` from the ${FILTERS.find((item) => item.id === filter)?.label ?? filter} filter` : ''}.
        </p>
      </Modal>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add a question"
        footer={
          <>
            <Button size="sm" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!newQuestion.trim()}
              onClick={() => {
                addQuestion(newQuestion)
                setNewQuestion('')
                setAddOpen(false)
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </Button>
          </>
        }
      >
        <Textarea
          autoFocus
          rows={5}
          value={newQuestion}
          onChange={(event) => setNewQuestion(event.target.value)}
          placeholder="Explain the NIST cloud computing model."
          aria-label="New question text"
        />
      </Modal>

      <DocumentPreview
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        initialPage={previewPage}
      />
    </div>
  )
}
