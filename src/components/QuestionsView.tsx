import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  FileText,
  Layers,
  ListChecks,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Upload,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { cn } from '../lib/utils'
import { Button, Card, Chip, EmptyState, Input, Modal, Textarea } from './ui'
import { QuestionCard } from './questions/QuestionCard'
import { GroupCard } from './questions/GroupCard'
import { ActionBar } from './questions/ActionBar'
import { FormatPicker, PromptEditor } from './questions/PromptEditor'
import { DocumentPreview } from './DocumentPreview'
import type { AnswerFormat, Question, QuestionGroup } from '../types'

type Filter = 'all' | 'selected' | 'review' | 'duplicates' | 'unanswered'

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'selected', label: 'Selected' },
  { id: 'review', label: 'Review' },
  { id: 'duplicates', label: 'Duplicates' },
]

type PromptTarget =
  | { kind: 'question'; question: Question }
  | { kind: 'group'; group: QuestionGroup }
  | { kind: 'bulk'; ids: string[] }

export function QuestionsView() {
  const {
    session,
    groups,
    setView,
    addQuestion,
    deleteSelected,
    selectAll,
    reorderQuestions,
    splitQuestion,
    mergeWithNext,
    detectDuplicates,
    removeDuplicates,
    setActiveQuestion,
    reExtract,
    createGroup,
    updateGroup,
    deleteGroup,
    setPromptFor,
    setFormatFor,
    setReviewFor,
    state,
  } = useApp()

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const [splitTarget, setSplitTarget] = useState<Question | null>(null)
  const [splitDraft, setSplitDraft] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [newQuestion, setNewQuestion] = useState('')
  const [previewPage, setPreviewPage] = useState<number | undefined>()
  const [previewOpen, setPreviewOpen] = useState(false)
  const [promptTarget, setPromptTarget] = useState<PromptTarget | null>(null)
  const [formatOpen, setFormatOpen] = useState(false)
  const [bulkFormat, setBulkFormat] = useState<AnswerFormat | undefined>()

  const questions = session?.questions ?? []

  /* Temporary group selection. It never touches the queue's own selection. */
  const [groupMode, setGroupMode] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const anchorRef = useRef<string | null>(null)
  const baseRef = useRef<Set<string>>(new Set())
  const draggingRef = useRef(false)
  const pointerRef = useRef({ x: 0, y: 0 })
  const rafRef = useRef<number | null>(null)
  const listRef = useRef<HTMLOListElement | null>(null)

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return questions.filter((question) => {
      if (needle && !question.text.toLowerCase().includes(needle)) return false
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
    })
  }, [questions, query, filter])

  const selected = questions.filter((q) => q.selected)
  const selectedIds = selected.map((q) => q.id)
  const duplicateCount = questions.filter((q) => q.duplicateOf).length
  const reviewCount = selected.filter((q) => q.needsReview).length
  const allFilteredSelected = filtered.length > 0 && filtered.every((q) => q.selected)

  const exitGroupMode = useCallback(() => {
    draggingRef.current = false
    anchorRef.current = null
    baseRef.current = new Set()
    setPicked(new Set())
    setGroupMode(false)
  }, [])

  useEffect(() => {
    if (!groupMode) return
    const onMove = (event: MouseEvent) => {
      pointerRef.current = { x: event.clientX, y: event.clientY }
    }
    const onUp = () => {
      draggingRef.current = false
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') exitGroupMode()
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('keydown', onKey)
      onUp()
    }
  }, [groupMode, exitGroupMode])

  /** Adds every selectable question between two questions, in list order. */
  const selectRange = useCallback(
    (fromId: string, toId: string) => {
      const from = questions.findIndex((q) => q.id === fromId)
      const to = questions.findIndex((q) => q.id === toId)
      if (from < 0 || to < 0) return
      const [lo, hi] = from <= to ? [from, to] : [to, from]
      const next = new Set(baseRef.current)
      for (let i = lo; i <= hi; i += 1) {
        const item = questions[i]
        if (!item.groupId) next.add(item.id)
      }
      setPicked(next)
    },
    [questions],
  )
  const selectRangeRef = useRef(selectRange)
  selectRangeRef.current = selectRange

  /** Scrolls the list while the pointer is near an edge, and keeps selecting. */
  const tick = useCallback(() => {
    rafRef.current = null
    if (!draggingRef.current) return
    const list = listRef.current
    if (list) {
      let scroller: HTMLElement | null = null
      let node: HTMLElement | null = list.parentElement
      while (node) {
        const style = getComputedStyle(node)
        if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) {
          scroller = node
          break
        }
        node = node.parentElement
      }
      const { x, y } = pointerRef.current
      const edge = 90
      const box = scroller?.getBoundingClientRect()
      const top = box?.top ?? 0
      const bottom = box?.bottom ?? window.innerHeight
      let speed = 0
      if (y < top + edge) speed = -Math.ceil((top + edge - y) / 3)
      else if (y > bottom - edge) speed = Math.ceil((y - (bottom - edge)) / 3)
      if (speed !== 0) {
        const target: HTMLElement | Window = scroller ?? window
        target.scrollBy({ top: speed, behavior: 'auto' })
        const id = document
          .elementFromPoint(x, y)
          ?.closest('[data-qf-qid]')
          ?.getAttribute('data-qf-qid')
        const anchor = anchorRef.current
        if (id && anchor) selectRangeRef.current(anchor, id)
      }
    }
    rafRef.current = requestAnimationFrame(tickRef.current)
  }, [])
  const tickRef = useRef(tick)
  tickRef.current = tick

  const onCellDown = (event: ReactMouseEvent<HTMLLIElement>, question: Question) => {
    if (event.button !== 0 || question.groupId) return
    event.preventDefault()
    pointerRef.current = { x: event.clientX, y: event.clientY }
    draggingRef.current = true
    if (rafRef.current === null) rafRef.current = requestAnimationFrame(tickRef.current)
    if (event.shiftKey && anchorRef.current) {
      selectRange(anchorRef.current, question.id)
      return
    }
    const next = new Set(picked)
    if (next.has(question.id)) next.delete(question.id)
    else next.add(question.id)
    setPicked(next)
    baseRef.current = next
    anchorRef.current = question.id
  }

  const onCellEnter = (question: Question) => {
    if (!draggingRef.current || question.groupId) return
    selectRange(anchorRef.current ?? question.id, question.id)
  }

  const startGroupMode = () => {
    setPicked(new Set())
    baseRef.current = new Set()
    anchorRef.current = null
    setGroupMode(true)
  }

  const finishGroup = () => {
    const ids = questions.filter((q) => picked.has(q.id) && !q.groupId).map((q) => q.id)
    if (ids.length < 2) return
    exitGroupMode()
    createGroup(ids)
  }

  /** Groups render once, at the position of their first visible question. */
  const blocks = useMemo(() => {
    const list: Array<
      | { kind: 'group'; group: QuestionGroup; members: Question[] }
      | { kind: 'single'; question: Question }
    > = []
    const seen = new Set<string>()
    for (const question of filtered) {
      if (question.groupId && !seen.has(question.groupId)) {
        const group = groups.find((item) => item.id === question.groupId)
        if (group) {
          seen.add(group.id)
          list.push({
            kind: 'group',
            group,
            members: questions.filter((item) => item.groupId === group.id),
          })
          continue
        }
      }
      if (question.groupId && seen.has(question.groupId)) continue
      list.push({ kind: 'single', question })
    }
    return list
  }, [filtered, questions, groups])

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

  return (
    <div className="mx-auto w-full max-w-4xl space-y-3.5 p-4 pb-28 sm:p-6">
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
            {selected.length} selected · {reviewCount} to review
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant={groupMode ? 'soft' : 'ghost'}
            onClick={startGroupMode}
            disabled={groupMode || questions.length < 2}
            title="Select questions to answer in one submission"
          >
            <Layers className="h-3.5 w-3.5" />
            Group
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPreviewOpen(true)} disabled={!questions.length}>
            <Eye className="h-3.5 w-3.5" />
            Source
          </Button>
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
        <>
          {groupMode && (
            <div className="sticky top-2 z-20 flex items-center gap-2 rounded-2xl border border-brand/30 bg-[#0b0709]/95 px-3 py-2 backdrop-blur-md animate-rise">
              <span className="text-[11px] font-medium text-ink">
                {picked.size} <span className="font-normal text-ink-3">selected</span>
              </span>
              <span className="ml-auto flex items-center gap-1.5">
                <Button size="sm" variant="ghost" onClick={exitGroupMode}>
                  Cancel
                </Button>
                {picked.size >= 2 && (
                  <Button size="sm" variant="primary" onClick={finishGroup}>
                    <Check className="h-3.5 w-3.5" />
                    Done
                  </Button>
                )}
              </span>
            </div>
          )}

          {!groupMode && (
          <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative min-w-[9rem] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search"
                  aria-label="Search questions"
                  className="h-8 pl-8 text-xs"
                />
              </div>
              {FILTERS.map((item) => (
                <Chip key={item.id} active={filter === item.id} onClick={() => setFilter(item.id)}>
                  {item.label}
                  {item.id === 'review' && reviewCount > 0 ? ` ${reviewCount}` : ''}
                </Chip>
              ))}
              <span className="ml-auto flex items-center gap-0.5">
                <Button size="sm" variant="ghost" onClick={() => setAddOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
                <Button size="sm" variant="ghost" onClick={detectDuplicates} title="Find near-identical questions">
                  <Copy className="h-3.5 w-3.5" />
                </Button>
                {duplicateCount > 0 && (
                  <Button size="sm" variant="danger" onClick={removeDuplicates}>
                    Remove {duplicateCount}
                  </Button>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-line-soft pt-1.5">
              <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-ink-3">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = !allFilteredSelected && filtered.some((q) => q.selected)
                  }}
                  onChange={(event) => selectAll(event.target.checked)}
                  className="h-3.5 w-3.5 rounded border-line bg-app accent-[var(--color-brand)]"
                />
                {allFilteredSelected ? 'Clear all' : 'Select all'}
              </label>
              <span className="text-[10px] text-ink-3">{filtered.length} shown</span>
            </div>
          </div>
          )}

          {!groupMode && selected.length > 0 && (
            <ActionBar
              selectedCount={selected.length}
              reviewCount={reviewCount}
              onPrompt={() => setPromptTarget({ kind: 'bulk', ids: selectedIds })}
              onFormat={() => {
                setBulkFormat(undefined)
                setFormatOpen(true)
              }}
              onReview={() => setReviewFor(selectedIds, reviewCount === 0)}
              onRemove={deleteSelected}
              onClear={() => selectAll(false)}
            />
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
              className={cn('space-y-2', groupMode && 'select-none')}
              aria-label="Extracted questions"
            >
              {blocks.map((block) => {
                if (block.kind === 'group') {
                  return (
                    <li key={`group-${block.group.id}`}>
                      <div className={groupMode ? 'pointer-events-none opacity-60' : undefined}>
                      <GroupCard
                        group={block.group}
                        count={block.members.length}
                        onUpdate={(patch) => updateGroup(block.group.id, patch)}
                        onDelete={() => deleteGroup(block.group.id)}
                        onEditPrompt={() => setPromptTarget({ kind: 'group', group: block.group })}
                      >
                        {block.members.map((question, memberIndex) => (
                          <QuestionCard
                            key={question.id}
                            question={question}
                            dense
                            index={questions.findIndex((q) => q.id === question.id)}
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
                          <p className="px-2 pb-1 text-[10px] text-ink-3">
                            Add a second question to this group to send them together.
                          </p>
                        )}
                      </GroupCard>
                      </div>
                    </li>
                  )
                }

                const question = block.question
                const index = filtered.findIndex((q) => q.id === question.id)
                return (
                  <QuestionCard
                    key={question.id}
                    question={question}
                    index={questions.findIndex((q) => q.id === question.id)}
                    isActive={question.id === session.activeQuestionId}
                    selectMode={groupMode}
                    groupSelected={picked.has(question.id)}
                    onGroupMouseDown={(event) => onCellDown(event, question)}
                    onGroupMouseEnter={() => onCellEnter(question)}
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
                )
              })}
            </ol>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-ink-3">
            <span>
              {groupMode
                ? 'Click to select · shift-click for a range'
                : 'Drag to reorder · double-click to edit'}
            </span>
            <span className="flex items-center gap-1">
              <Button size="sm" variant="ghost" onClick={() => setAddOpen(true)}>
                <Plus className="h-3 w-3" />
                Add
              </Button>
              <Button size="sm" variant="ghost" onClick={reExtract} loading={state.extracting}>
                <RefreshCw className="h-3 w-3" />
                Re-extract
              </Button>
            </span>
          </div>
        </>
      )}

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
