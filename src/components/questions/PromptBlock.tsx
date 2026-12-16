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
    <div className="group/slot relative flex h-3 items-center justify-center">
      <span className="pointer-events-none h-px flex-1 bg-brand/0 transition-colors duration-200 group-hover/slot:bg-brand/50" />
      <button
        type="button"
        onClick={onAdd}
        aria-label="Insert prompt here"
        title="Insert prompt here"
        className="relative z-10 mx-2 flex h-7 flex-none translate-y-0.5 items-center gap-1.5 rounded-full border border-[#C42759] bg-[#260D17] px-3 text-[11px] font-medium leading-none text-brand-soft opacity-0 shadow-none transition-[opacity,box-shadow,background-color,border-color,color,transform] duration-200 ease-out hover:border-[#D94B7C] hover:bg-[#30101C] hover:text-white hover:shadow-[0_0_14px_rgba(196,39,89,0.35)] focus-visible:translate-y-0 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#C42759] group-hover/slot:translate-y-0 group-hover/slot:opacity-100 group-focus-within/slot:translate-y-0 group-focus-within/slot:opacity-100"
      >
        <Plus className="h-3 w-3 flex-none" strokeWidth={2.5} />
        <span>Add prompt</span>
      </button>
      <span className="pointer-events-none h-px flex-1 bg-brand/0 transition-colors duration-200 group-hover/slot:bg-brand/50" />
    </div>
  )
}
