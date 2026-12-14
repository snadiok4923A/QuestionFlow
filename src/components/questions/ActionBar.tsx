import { AlertTriangle, Layers, Trash2, Type, Wand2, X } from 'lucide-react'
import { Button } from '../ui'

/**
 * Bulk actions for the extracted questions. It only appears when something is
 * selected, so the list keeps the space when it is not needed.
 */
export function ActionBar({
  selectedCount,
  reviewCount,
  onGroup,
  onPrompt,
  onFormat,
  onReview,
  onRemove,
  onClear,
}: {
  selectedCount: number
  reviewCount: number
  onGroup: () => void
  onPrompt: () => void
  onFormat: () => void
  onReview: () => void
  onRemove: () => void
  onClear: () => void
}) {
  return (
    <div className="sticky top-2 z-20 flex flex-wrap items-center gap-1.5 rounded-2xl border border-brand/30 bg-[#0b0709]/95 px-3 py-2 shadow-[0_18px_50px_-24px_rgba(196,39,89,0.9)] backdrop-blur-md animate-rise">
      <span className="mr-1 text-[11px] font-medium text-ink">
        {selectedCount} <span className="font-normal text-ink-3">selected</span>
      </span>
      <Button size="sm" variant="soft" onClick={onGroup} title="Answer the selected questions in one submission">
        <Layers className="h-3.5 w-3.5" />
        Group
      </Button>
      <Button size="sm" variant="ghost" onClick={onPrompt}>
        <Wand2 className="h-3.5 w-3.5" />
        Prompt
      </Button>
      <Button size="sm" variant="ghost" onClick={onFormat}>
        <Type className="h-3.5 w-3.5" />
        Format
      </Button>
      <Button size="sm" variant="ghost" onClick={onReview}>
        <AlertTriangle className="h-3.5 w-3.5" />
        {reviewCount > 0 ? `Clear review` : 'Mark review'}
      </Button>
      <Button size="sm" variant="ghost" onClick={onRemove} className="hover:text-brand-soft">
        <Trash2 className="h-3.5 w-3.5" />
        Remove
      </Button>
      <button
        type="button"
        onClick={onClear}
        aria-label="Clear selection"
        className="ml-auto rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-elevated hover:text-ink"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
