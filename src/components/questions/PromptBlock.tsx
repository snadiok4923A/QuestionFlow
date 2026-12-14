import { ArrowDown, ArrowUp, Plus, Trash2, Wand2 } from 'lucide-react'
import type { PromptBlock } from '../../types'
import { IconButton } from '../ui'

/**
 * One instruction boundary in the list. It looks like a note, not a question:
 * no status, no checkbox and no answer. It applies to the questions below it.
 */
export function PromptBlockCard({
  block,
  editable,
  onChange,
  onDelete,
  onMove,
}: {
  block: PromptBlock
  editable: boolean
  onChange: (text: string) => void
  onDelete: () => void
  onMove: (direction: -1 | 1) => void
}) {
  const rows = Math.min(7, Math.max(2, Math.ceil((block.text.length || 1) / 62)))
  return (
    <div className="rounded-xl border border-brand/30 bg-brand/[0.07] px-2.5 py-2">
      <div className="flex items-center gap-1.5">
        <Wand2 className="h-3 w-3 flex-none text-brand-soft" aria-hidden="true" />
        <span className="text-[10px] font-medium uppercase tracking-wider text-brand-soft">
          Prompt
        </span>
        {editable && (
          <span className="ml-auto flex items-center gap-0.5">
            <IconButton label="Move prompt up" onClick={() => onMove(-1)}>
              <ArrowUp className="h-3 w-3" />
            </IconButton>
            <IconButton label="Move prompt down" onClick={() => onMove(1)}>
              <ArrowDown className="h-3 w-3" />
            </IconButton>
            <IconButton label="Delete prompt" onClick={onDelete} className="hover:text-brand-soft">
              <Trash2 className="h-3 w-3" />
            </IconButton>
          </span>
        )}
      </div>
      {editable ? (
        <textarea
          rows={rows}
          value={block.text}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Instruction for the questions below"
          aria-label="Prompt block text"
          className="mt-1.5 w-full resize-y rounded-lg border border-line-soft bg-app/70 px-2 py-1.5 text-[12px] leading-relaxed text-ink placeholder:text-ink-3 focus:border-brand/60 focus:outline-none"
        />
      ) : (
        <p className="mt-1 whitespace-pre-wrap text-[12px] leading-relaxed text-brand-soft/90">
          {block.text.trim() || 'Empty prompt'}
        </p>
      )}
    </div>
  )
}

/** Hover target between two rows in Prompt Mode. */
export function PromptSlot({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="group/slot relative flex h-3 items-center justify-center transition-[height] duration-150 hover:h-8">
      <span className="pointer-events-none absolute inset-x-3 top-1/2 h-px -translate-y-1/2 bg-brand/0 transition-colors group-hover/slot:bg-brand/70" />
      <button
        type="button"
        onClick={onAdd}
        aria-label="Insert prompt here"
        title="Insert prompt here"
        className="relative z-10 flex h-4 w-4 items-center justify-center rounded-full border border-brand/60 bg-[#160609] text-brand-soft opacity-0 transition-opacity hover:bg-brand hover:text-white group-hover/slot:opacity-100"
      >
        <Plus className="h-2.5 w-2.5" />
      </button>
    </div>
  )
}
