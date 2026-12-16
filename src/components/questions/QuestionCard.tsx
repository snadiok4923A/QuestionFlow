import { useEffect, useState, type DragEvent } from 'react'
import {
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Check,
  GripVertical,
  Pencil,
  Scissors,
  Star,
  Trash2,
  Wand2,
} from 'lucide-react'
import { useApp } from '../../store/AppStore'
import { Badge, Button, IconButton, Modal, StatusBadge, Textarea } from '../ui'
import { cn } from '../../lib/utils'
import { answerFormatLabel, type Question } from '../../types'

/**
 * One question row. Compact by default; grouped questions use the dense variant
 * so a group stays readable without repeating every control.
 */
export function QuestionCard({
  question,
  index,
  isActive,
  dense = false,
  selectMode = false,
  groupSelected = false,
  searchMatch = false,
  searchPulse = false,
  isDragging = false,
  isOver = false,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDrop,
  onMove,
  onOpen,
  onPrompt,
  onSplit,
  canMerge,
  onMerge,
}: {
  question: Question
  index: number
  isActive?: boolean
  dense?: boolean
  /** Group selection mode: the card is a selection cell, not an editor. */
  selectMode?: boolean
  groupSelected?: boolean
  /** Current search query matches this question. */
  searchMatch?: boolean
  /** Question just opened from search results: brief pink + cyan pulse. */
  searchPulse?: boolean
  isDragging?: boolean
  isOver?: boolean
  onDragStart?: () => void
  onDragOver?: () => void
  onDragEnd?: () => void
  onDrop?: (event: DragEvent<HTMLLIElement>) => void
  onMove?: (direction: number) => void
  onOpen?: () => void
  onPrompt?: () => void
  onSplit?: () => void
  canMerge?: boolean
  onMerge?: () => void
}) {
  const { updateQuestion, deleteQuestion, toggleSelect, setReviewFor } = useApp()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(question.text)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!editing) setDraft(question.text)
  }, [question.text, editing])

  const startEdit = () => {
    setDraft(question.text)
    setEditing(true)
  }

  const save = () => {
    if (draft.trim() && draft.trim() !== question.text) updateQuestion(question.id, { text: draft.trim() })
    setEditing(false)
  }

  const format = answerFormatLabel(question.format)
  const prompt = question.prompt?.trim()

  return (
    <li
      data-qf-qid={selectMode && question.groupId ? undefined : question.id}
      draggable={!editing && !selectMode && Boolean(onDragStart)}
      onDragStart={selectMode ? undefined : onDragStart}
      onDragOver={
        onDragOver
          ? (event) => {
              event.preventDefault()
              onDragOver()
            }
          : undefined
      }
      onDragEnd={onDragEnd}
      onDrop={onDrop}
      className={cn(
        'group relative flex gap-2.5 rounded-xl border transition-all duration-150',
        dense
          ? 'border-[#2a121b] bg-[#100C0E] p-2.5 text-[#D8D6D7]'
          : 'border-line bg-surface p-3',
        selectMode
          ? groupSelected
            ? 'border-brand/60 bg-brand/[0.09] ring-1 ring-brand/25'
            : 'border-line bg-app hover:border-brand/35'
          : isActive
            ? 'border-brand/50 bg-brand/[0.06]'
            : 'hover:border-white/15',
        !question.selected && !selectMode && 'opacity-55',
        isDragging && 'opacity-40',
        isOver && 'ring-1 ring-brand/60',
        searchMatch && !searchPulse && 'ring-1 ring-[#22D3EE]',
        searchPulse && 'qf-search-target',
        question.priority && !isActive && !selectMode && 'border-brand/25',
        selectMode && 'cursor-pointer select-none',
        !editing && !selectMode && Boolean(onDragStart) && 'cursor-grab active:cursor-grabbing',
      )}
    >
      <div className="flex flex-none flex-col items-center gap-1.5 pt-0.5">
        {selectMode ? (
          <span
            aria-hidden="true"
            className={cn(
              'flex h-4 w-4 items-center justify-center rounded-full border transition-colors',
              groupSelected
                ? 'border-brand bg-brand text-white'
                : 'border-white/25 bg-transparent',
            )}
          >
            {groupSelected && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
          </span>
        ) : (
          <>
            <GripVertical className="h-3.5 w-3.5 text-ink-3/60" aria-hidden="true" />
            <input
              type="checkbox"
              checked={question.selected}
              onChange={() => toggleSelect(question.id)}
              aria-label={`Include question ${index + 1} in the queue`}
              className="h-3.5 w-3.5 cursor-pointer rounded border-line bg-app accent-[var(--color-brand)]"
            />
          </>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          <span className="rounded-md border border-line bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-2">
            {question.number ? `Q${question.number}` : `#${index + 1}`}
          </span>
          <StatusBadge status={question.status} />
          {question.marks !== undefined && <Badge tone="brand">{question.marks}m</Badge>}
          {question.needsReview && (
            <button
              type="button"
              onClick={() => setReviewFor([question.id], false)}
              title={question.reviewReason ?? 'Review this question'}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300 hover:border-amber-400/60"
            >
              Review
            </button>
          )}
          {question.priority && <Badge tone="brand">Priority</Badge>}
          {question.duplicateOf && <Badge tone="red">Duplicate</Badge>}
          {format && <Badge tone="neutral">{format}</Badge>}
        </div>

        {editing ? (
          <div className="space-y-2">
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
              <button
                type="button"
                onClick={save}
                className="rounded-lg bg-brand px-2.5 py-1 text-[11px] font-medium text-white hover:bg-brand-2"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-lg px-2.5 py-1 text-[11px] text-ink-3 hover:text-ink"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <p
            className={cn(
              'cursor-text text-[13px] leading-relaxed',
              dense ? 'text-[#D8D6D7]' : 'text-ink',
            )}
            onDoubleClick={startEdit}
            title="Double-click to edit"
          >
            {question.text}
          </p>
        )}

        {prompt && !editing && (
          <p className="mt-1.5 line-clamp-1 text-[11px] text-brand-soft/80" title={prompt}>
            {prompt}
          </p>
        )}
        {question.reviewReason && !editing && !question.needsReview && (
          <p className="mt-1 text-[10px] text-ink-3">{question.reviewReason}</p>
        )}
        {question.answer && !editing && (
          <p className="mt-1 text-[10px] text-emerald-300/70">
            Answer saved · {question.answer.trim().split(/\s+/).length} words
          </p>
        )}
      </div>

      {!selectMode && (
      <div className="flex flex-none flex-col items-end gap-0.5">
        <div className="flex items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
          <IconButton
            label={question.priority ? 'Remove priority' : 'Mark as priority'}
            onClick={() => updateQuestion(question.id, { priority: !question.priority })}
            className={question.priority ? 'text-brand-soft opacity-100' : ''}
          >
            <Star className="h-3.5 w-3.5" fill={question.priority ? 'currentColor' : 'none'} />
          </IconButton>
          <IconButton label="Add a prompt" onClick={onPrompt} className={prompt ? 'text-brand-soft' : ''}>
            <Wand2 className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Edit question" onClick={startEdit}>
            <Pencil className="h-3.5 w-3.5" />
          </IconButton>
          {onOpen && (
            <IconButton label="Open in ChatGPT panel" onClick={onOpen}>
              <ArrowRight className="h-3.5 w-3.5" />
            </IconButton>
          )}
        </div>
        <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          {onMove && (
            <>
              <IconButton label="Move up" onClick={() => onMove(-1)}>
                <ArrowUp className="h-3 w-3" />
              </IconButton>
              <IconButton label="Move down" onClick={() => onMove(1)}>
                <ArrowDown className="h-3 w-3" />
              </IconButton>
            </>
          )}
          {onSplit && (
            <IconButton label="Split question" onClick={onSplit}>
              <Scissors className="h-3 w-3" />
            </IconButton>
          )}
          {onMerge && (
            <IconButton label="Merge with next" onClick={onMerge} disabled={!canMerge}>
              <Pencil className="h-3 w-3" />
            </IconButton>
          )}
          <IconButton
            label="Delete question"
            onClick={() => setConfirmDelete(true)}
            className="hover:text-brand-soft"
          >
            <Trash2 className="h-3 w-3" />
          </IconButton>
        </div>
      </div>
      )}

      {selectMode && (
        <span className="absolute inset-0 z-10 rounded-xl" aria-hidden="true" />
      )}

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete 1 question?"
        description="Only this question is removed. Other questions, groups, prompt blocks and queue progress stay."
        width="max-w-sm"
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setConfirmDelete(false)
                deleteQuestion(question.id)
              }}
            >
              <Trash2 className="h-3 w-3" />
              Delete 1
            </Button>
          </>
        }
      >
        <p className="line-clamp-3 text-[11px] leading-relaxed text-ink-2">{question.text}</p>
      </Modal>
    </li>
  )
}
