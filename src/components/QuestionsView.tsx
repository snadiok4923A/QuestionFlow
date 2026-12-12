import { useMemo, useState, type DragEvent } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Copy,
  Eye,
  FileText,
  GripVertical,
  ListChecks,
  Merge,
  Pencil,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  IconButton,
  Input,
  Modal,
  SectionTitle,
  Select,
  StatusBadge,
  Textarea,
} from './ui'
import { DocumentPreview } from './DocumentPreview'
import { cn, pluralize } from '../lib/utils'
import type { Question } from '../types'

type Filter = 'all' | 'selected' | 'review' | 'duplicates' | 'unanswered'

export function QuestionsView() {
  const {
    session,
    queue,
    setView,
    updateQuestion,
    addQuestion,
    deleteQuestion,
    deleteSelected,
    toggleSelect,
    selectAll,
    reorderQuestions,
    splitQuestion,
    mergeWithNext,
    detectDuplicates,
    removeDuplicates,
    setActiveQuestion,
    reExtract,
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

  const questions = session?.questions ?? []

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

  const selectedCount = questions.filter((q) => q.selected).length
  const duplicateCount = questions.filter((q) => q.duplicateOf).length
  const reviewCount = questions.filter((q) => q.needsReview).length
  const allFilteredSelected = filtered.length > 0 && filtered.every((q) => q.selected)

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

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-4 pb-10 sm:p-6">
      <SectionTitle
        icon={<ListChecks className="h-4 w-4" />}
        title="Extracted questions"
        description="Review before anything is submitted. Edit wording, split merged questions, merge fragments, reorder, then run the queue."
        action={
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setPreviewOpen(true)} disabled={!questions.length}>
              <Eye className="h-3.5 w-3.5" />
              Source
            </Button>
            <Button size="sm" variant="soft" onClick={() => setView('queue')} disabled={!questions.length}>
              Queue
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        }
      />

      {questions.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title={session.doc ? 'No questions detected' : 'No document yet'}
            description={
              session.doc
                ? 'The document text did not contain recognisable questions. Add questions manually or run the extraction again.'
                : 'Upload a question paper, paste text, or add questions manually to get started.'
            }
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="primary" onClick={() => setView('upload')}>
                  <Upload className="h-3.5 w-3.5" />
                  Upload document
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
          <div className="rounded-2xl border border-line bg-surface p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[10rem] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search questions…"
                  aria-label="Search questions"
                  className="pl-8"
                />
              </div>
              <Select
                value={filter}
                onChange={(event) => setFilter(event.target.value as Filter)}
                aria-label="Filter questions"
                className="w-auto min-w-[9rem]"
              >
                <option value="all">All questions</option>
                <option value="selected">Selected only</option>
                <option value="unanswered">Unanswered</option>
                <option value="review">Needs review</option>
                <option value="duplicates">Duplicates</option>
              </Select>
              <Button size="sm" onClick={() => setAddOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
              <Button size="sm" variant="ghost" onClick={detectDuplicates} title="Flag near-identical questions">
                <Copy className="h-3.5 w-3.5" />
                Find duplicates
              </Button>
              {duplicateCount > 0 && (
                <Button size="sm" variant="danger" onClick={removeDuplicates}>
                  Remove {duplicateCount} duplicates
                </Button>
              )}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <Checkbox
                  checked={allFilteredSelected}
                  indeterminate={!allFilteredSelected && filtered.some((q) => q.selected)}
                  onChange={(checked) => selectAll(checked)}
                  label={allFilteredSelected ? 'Deselect all' : 'Select all'}
                />
                <span className="text-[11px] text-ink-3">
                  {selectedCount} of {questions.length} selected
                </span>
                {reviewCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilter('review')}
                    className="text-[11px] text-amber-300 hover:underline"
                  >
                    {reviewCount} need review
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="danger"
                  onClick={deleteSelected}
                  disabled={selectedCount === 0}
                  title="Delete every selected question"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete selected
                </Button>
              </div>
            </div>
          </div>

          {filtered.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Search className="h-5 w-5" />}
                title="No questions match"
                description="Try a different search term or filter."
                action={
                  <Button
                    size="sm"
                    onClick={() => {
                      setQuery('')
                      setFilter('all')
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            </Card>
          ) : (
            <ol className="space-y-2" aria-label="Extracted questions">
              {filtered.map((question, index) => (
                <QuestionRow
                  key={question.id}
                  question={question}
                  displayIndex={questions.findIndex((q) => q.id === question.id) + 1}
                  isActive={question.id === session.activeQuestionId}
                  showPage={Boolean(session.doc?.pages)}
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
                  onToggle={() => toggleSelect(question.id)}
                  onChange={(text) => updateQuestion(question.id, { text })}
                  onDelete={() => deleteQuestion(question.id)}
                  onSplit={() => openSplit(question)}
                  onMerge={() => mergeWithNext(question.id)}
                  onOpen={() => {
                    setActiveQuestion(question.id)
                    setView('queue')
                  }}
                  onPreviewPage={() => {
                    setPreviewPage(question.page)
                    setPreviewOpen(true)
                  }}
                />
              ))}
            </ol>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-ink-3">
            <span>
              Showing {filtered.length} of {questions.length}{' '}
              {pluralize(questions.length, 'question')} · drag the handle to reorder
            </span>
            <span className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => setAddOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Add question
              </Button>
              <Button size="sm" variant="ghost" onClick={reExtract} loading={state.extracting}>
                <RefreshCw className="h-3.5 w-3.5" />
                Re-extract
              </Button>
            </span>
          </div>
        </>
      )}

      <Modal
        open={Boolean(splitTarget)}
        onClose={() => setSplitTarget(null)}
        title="Split question"
        description="Separate one question into two or more. Put a blank line between the parts."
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
              Split into {splitParts.length} questions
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
            <span className="text-[11px] text-ink-3">
              {splitParts.length} part{pluralize(splitParts.length, '')} detected
            </span>
          </div>
          <div className="space-y-1.5">
            {splitParts.map((part, index) => (
              <p
                key={`${index}-${part.slice(0, 12)}`}
                className="rounded-lg border border-line bg-app/50 px-2.5 py-2 text-[11px] leading-relaxed text-ink-2"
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
        description="Added questions join the queue in the position you choose."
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
              Add question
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

function QuestionRow({
  question,
  displayIndex,
  isActive,
  showPage,
  isDragging,
  isOver,
  canMerge,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDrop,
  onMove,
  onToggle,
  onChange,
  onDelete,
  onSplit,
  onMerge,
  onOpen,
  onPreviewPage,
}: {
  question: Question
  displayIndex: number
  isActive: boolean
  showPage: boolean
  isDragging: boolean
  isOver: boolean
  canMerge: boolean
  onDragStart: () => void
  onDragOver: () => void
  onDragEnd: () => void
  onDrop: (event: DragEvent<HTMLLIElement>) => void
  onMove: (direction: number) => void
  onToggle: () => void
  onChange: (text: string) => void
  onDelete: () => void
  onSplit: () => void
  onMerge: () => void
  onOpen: () => void
  onPreviewPage: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(question.text)

  const startEdit = () => {
    setDraft(question.text)
    setEditing(true)
  }

  const save = () => {
    if (draft.trim() && draft.trim() !== question.text) onChange(draft.trim())
    setEditing(false)
  }

  return (
    <li
      draggable={!editing}
      onDragStart={onDragStart}
      onDragOver={(event) => {
        event.preventDefault()
        onDragOver()
      }}
      onDragEnd={onDragEnd}
      onDrop={onDrop}
      className={cn(
        'group relative flex gap-2.5 rounded-xl border bg-surface p-2.5 transition-all duration-150',
        isActive ? 'border-brand/45 bg-brand/[0.06]' : 'border-line hover:border-line/80',
        !question.selected && 'opacity-60',
        isDragging && 'opacity-40',
        isOver && 'ring-2 ring-brand/40',
      )}
    >
      <div className="flex flex-none flex-col items-center gap-1 pt-0.5">
        <span
          className="cursor-grab text-ink-3 transition-colors hover:text-ink-2 active:cursor-grabbing"
          title="Drag to reorder"
          aria-hidden="true"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </span>
        <input
          type="checkbox"
          checked={question.selected}
          onChange={onToggle}
          aria-label={`Include question ${displayIndex} in the queue`}
          className="h-3.5 w-3.5 cursor-pointer rounded border-line bg-app accent-[var(--color-brand-2)]"
        />
      </div>

      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          <span className="rounded-md border border-line bg-app/60 px-1.5 py-0.5 font-mono text-[10px] text-ink-2">
            {question.number ? `Q${question.number}` : `#${displayIndex}`}
          </span>
          {question.marks !== undefined && <Badge tone="brand">{question.marks} marks</Badge>}
          {showPage && question.page !== undefined && (
            <button
              type="button"
              onClick={onPreviewPage}
              className="rounded-md border border-line bg-app/60 px-1.5 py-0.5 font-mono text-[10px] text-ink-3 hover:text-ink"
              title="Open the source page"
            >
              p.{question.page}
            </button>
          )}
          <StatusBadge status={question.status} />
          {question.needsReview && (
            <Badge tone="amber" className="cursor-help" >
              <span title={question.reviewReason}>Review</span>
            </Badge>
          )}
          {question.duplicateOf && <Badge tone="red">Duplicate</Badge>}
          {question.edited && <Badge tone="neutral">Edited</Badge>}
          {question.subCount ? <Badge tone="neutral">{question.subCount} parts</Badge> : null}
        </div>

        {editing ? (
          <div className="space-y-1.5">
            <Textarea
              autoFocus
              rows={Math.min(6, Math.max(2, Math.ceil(draft.length / 90)))}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) save()
                if (event.key === 'Escape') setEditing(false)
              }}
              aria-label="Edit question text"
              className="text-[13px]"
            />
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="primary" onClick={save}>
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <span className="text-[10px] text-ink-3">⌘/Ctrl + Enter to save</span>
            </div>
          </div>
        ) : (
          <p
            className="cursor-text text-[13px] leading-relaxed text-ink"
            onDoubleClick={startEdit}
            title="Double-click to edit"
          >
            {question.text}
          </p>
        )}

        {question.reviewReason && !editing && (
          <p className="mt-1 text-[10px] leading-relaxed text-amber-300/80">
            {question.reviewReason}
            {question.needsReview && question.status === 'pending' && (
              <span className="text-amber-200/70"> Auto Start holds this question until you clear the warning.</span>
            )}
          </p>
        )}
        {question.answer && !editing && (
          <p className="mt-1 line-clamp-1 text-[10px] text-emerald-300/70">
            Answer saved · {question.answer.trim().split(/\s+/).length} words
          </p>
        )}
      </div>

      <div className="flex flex-none flex-col items-center gap-0.5">
        <div className="flex items-center gap-0.5">
          <IconButton label="Open in answer panel" onClick={onOpen}>
            <ArrowRight className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Edit question" onClick={startEdit}>
            <Pencil className="h-3.5 w-3.5" />
          </IconButton>
        </div>
        <div className="flex items-center gap-0.5">
          <IconButton label="Split question" onClick={onSplit}>
            <Scissors className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Merge with next question" onClick={onMerge} disabled={!canMerge}>
            <Merge className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Delete question" onClick={onDelete} className="hover:text-red-400">
            <Trash2 className="h-3.5 w-3.5" />
          </IconButton>
        </div>
        <div className="flex items-center gap-0.5">
          <IconButton label="Move up" onClick={() => onMove(-1)}>
            <ArrowUp className="h-3 w-3" />
          </IconButton>
          <IconButton label="Move down" onClick={() => onMove(1)}>
            <ArrowDown className="h-3 w-3" />
          </IconButton>
        </div>
      </div>
    </li>
  )
}
