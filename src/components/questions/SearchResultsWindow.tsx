import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { List, Search, X } from 'lucide-react'
import { IconButton } from '../ui'
import type { Question } from '../../types'

export interface SearchResultItem {
  question: Question
  /** Zero-based position in the full question list. */
  position: number
}

/**
 * Floating list of the questions that match the current search query. Search
 * state lives in QuestionsView, so this window stays in sync while it is open.
 */
export function SearchResultsWindow({
  open,
  query,
  results,
  onQueryChange,
  onClose,
  onSelect,
}: {
  open: boolean
  query: string
  results: SearchResultItem[]
  onQueryChange: (value: string) => void
  onClose: () => void
  onSelect: (questionId: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open, onClose])

  if (!open) return null

  const trimmed = query.trim()

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-fade-in"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search results"
        className="flex h-[min(78vh,720px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#22D3EE]/25 bg-[#050505] shadow-2xl animate-pop"
      >
        <header className="flex-none border-b border-white/[0.06] px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg border border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[#22D3EE]">
                <List className="h-3.5 w-3.5" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-ink">Search results</h2>
                <p className="mt-0.5 text-[11px] text-ink-3">
                  <span className="text-[#22D3EE]">{results.length}</span>{' '}
                  {results.length === 1 ? 'match' : 'matches'}
                  {trimmed ? ` for "${trimmed}"` : ''}
                </p>
              </div>
            </div>
            <IconButton label="Close search results" onClick={onClose}>
              <X className="h-4 w-4" />
            </IconButton>
          </div>
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#22D3EE]" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search questions"
              aria-label="Search questions in results"
              autoComplete="off"
              spellCheck={false}
              style={{ outline: 'none' }}
              className="h-8 w-full rounded-lg border border-white/[0.08] bg-[#0a0a0a] pl-8 pr-2 text-xs text-ink placeholder:text-ink-3 transition-colors focus:border-[#22D3EE]"
            />
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {results.length === 0 ? (
            <p className="flex h-full items-center justify-center px-4 text-center text-xs text-ink-3">
              No questions match this search.
            </p>
          ) : (
            <ol className="space-y-1.5">
              {results.map(({ question, position }) => (
                <li key={question.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(question.id)}
                    className="flex w-full cursor-pointer items-start gap-3 rounded-xl border border-white/[0.06] bg-[#121212] px-3 py-2.5 text-left transition-colors hover:border-[#22D3EE]/45 hover:bg-[#151515] focus-visible:border-[#22D3EE]"
                  >
                    <span className="mt-0.5 flex-none rounded-md border border-[#22D3EE]/25 bg-[#22D3EE]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#22D3EE]">
                      {question.number ? `Q${question.number}` : `#${position + 1}`}
                    </span>
                    <span className="min-w-0 flex-1 text-[13px] leading-relaxed text-[#D8D6D7]">
                      {question.text}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
