import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, Check, GitBranch, Pencil, RefreshCw, X } from 'lucide-react'
import { useApp } from '../../store/AppStore'
import { Button } from '../ui'
import { cn } from '../../lib/utils'
import { planInstructions } from '../../lib/instructions/parser'

const EXAMPLES = [
  'Make questions 1-9 Chapter 1: Introduction',
  'Group questions 10 to 18',
  'প্রশ্ন ১ থেকে ৯ চ্যাপ্টার ১ করো',
  'Question 1 theke 9 group koro',
]

/**
 * Compact floating panel beside the question toolbar. It previews the local
 * command plan before anything is applied. It never sends a question and never
 * needs the StudyFlow extension: grouping is a local QuestionFlow action.
 */
export function InstructionPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session, state, previewInstructions, applyInstructions, undoGrouping } = useApp()
  const [text, setText] = useState('')

  const selectedIds = useMemo(
    () => (session?.questions ?? []).filter((q) => q.selected).map((q) => q.id),
    [session?.questions],
  )

  const plan = useMemo(() => {
    if (!session) return null
    // Compute against the live session so the preview matches Apply.
    const live = planInstructions(session, text, selectedIds)
    return live
  }, [session, text, selectedIds])

  if (!open) return null
  const canUndo = Boolean(
    state.lastGrouping && session && state.lastGrouping.sessionId === session.id,
  )
  const canApply = Boolean(plan?.hasChanges && !plan.errors.length)

  const useExample = (example: string) => {
    setText((current) => (current.trim() ? `${current.trim()}\n${example}` : example))
  }

  return (
    <div
      role="dialog"
      aria-label="Instruction panel"
      className="absolute left-[60px] top-[168px] z-30 w-72 space-y-2 rounded-xl border border-line bg-surface p-2.5 shadow-2xl animate-rise"
    >
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-ink-3">
          <Pencil className="h-3 w-3 text-brand-soft" />
          Instruction
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close instruction panel"
          className="rounded-md p-1 text-ink-3 hover:bg-elevated hover:text-ink"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      <textarea
        autoFocus
        rows={3}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose()
        }}
        placeholder={'Make questions 1-9 Chapter 1\nGroup questions 10 to 18\nRename Chapter 1 to Introduction'}
        aria-label="Organization instruction"
        spellCheck={false}
        className="w-full resize-y rounded-lg border border-line bg-app px-2.5 py-2 text-[11px] leading-relaxed text-ink placeholder:text-ink-3 focus:border-brand focus:outline-none"
      />

      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => useExample('Create a chapter from selected questions.')}
          className="rounded-md border border-line px-1.5 py-0.5 text-[9px] text-ink-3 transition-colors hover:border-brand/40 hover:text-brand-soft"
          title="Adds an instruction that turns the selected questions into a new chapter"
        >
          Chapter from selected ({selectedIds.length})
        </button>
        {EXAMPLES.slice(0, 2).map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => useExample(example)}
            className="rounded-md border border-line px-1.5 py-0.5 text-[9px] text-ink-3 transition-colors hover:border-brand/40 hover:text-brand-soft"
          >
            {example.split(' ').slice(0, 3).join(' ')}…
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-line-soft bg-app/60 p-2">
        <p className="text-[9px] uppercase tracking-wider text-ink-3">Preview</p>
        {plan && plan.preview.length > 0 ? (
          <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto">
            {plan.preview.map((item, index) => (
              <li
                key={`${item.kind}-${index}-${item.text}`}
                className={cn(
                  'flex items-start gap-1.5 text-[10px] leading-relaxed',
                  item.kind === 'noop' ? 'text-ink-3' : 'text-ink-2',
                )}
              >
                {item.kind === 'rename' ? (
                  <RefreshCw className="mt-0.5 h-2.5 w-2.5 flex-none text-brand-soft" />
                ) : item.kind === 'noop' ? (
                  <ArrowRight className="mt-0.5 h-2.5 w-2.5 flex-none text-ink-3" />
                ) : (
                  <GitBranch className="mt-0.5 h-2.5 w-2.5 flex-none text-brand-soft" />
                )}
                <span className="min-w-0 break-words">{item.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[10px] text-ink-3">Type an instruction to see the changes.</p>
        )}
        {plan && (plan.warnings.length > 0 || plan.errors.length > 0) && (
          <div className="mt-1.5 space-y-0.5 border-t border-line-soft pt-1.5">
            {plan.errors.map((message) => (
              <p key={message} className="flex items-start gap-1 text-[10px] leading-relaxed text-brand-soft">
                <AlertTriangle className="mt-0.5 h-2.5 w-2.5 flex-none" />
                <span className="min-w-0 break-words">{message}</span>
              </p>
            ))}
            {plan.warnings.slice(0, 4).map((message) => (
              <p key={message} className="flex items-start gap-1 text-[10px] leading-relaxed text-amber-200/90">
                <AlertTriangle className="mt-0.5 h-2.5 w-2.5 flex-none" />
                <span className="min-w-0 break-words">{message}</span>
              </p>
            ))}
            {plan.warnings.length > 4 && (
              <p className="text-[9px] text-ink-3">+{plan.warnings.length - 4} more warnings</p>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        {canUndo && (
          <Button size="sm" variant="ghost" className="h-7 px-1.5 text-[10px]" onClick={undoGrouping}>
            Undo
          </Button>
        )}
        <span className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="ghost" className="h-7 px-2 text-[10px]" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            className="h-7 px-2.5 text-[10px]"
            disabled={!canApply}
            onClick={() => {
              const result = applyInstructions(text)
              if (result.hasChanges) {
                setText('')
                onClose()
              }
            }}
          >
            <Check className="h-3 w-3" />
            Apply
          </Button>
        </span>
      </div>
      <p className="text-[9px] leading-relaxed text-ink-3">
        Groups stay in QuestionFlow. ThoughtFlow is needed only to create or link a chapter note.
      </p>
    </div>
  )
}
