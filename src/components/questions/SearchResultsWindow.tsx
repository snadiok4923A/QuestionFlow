import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, Layers, List, Plus, Search, X } from 'lucide-react'
import { IconButton } from '../ui'
import { cn } from '../../lib/utils'
import type { Question } from '../../types'

export interface SearchResultItem {
  question: Question
  /** Zero-based position in the full question list. */
  position: number
}

export interface SearchGroupSummary {
  id: string
  name: string
  count: number
}

interface GroupMenuState {
  questionId: string
  left: number
  top?: number
  bottom?: number
}

const MENU_WIDTH = 240
const MENU_HEIGHT = 264

/**
 * Floating list of the questions that match the current search query. Search
 * state lives in QuestionsView, so this window stays in sync while it is open.
 * Each row can also join a group from its Plus menu.
 */
export function SearchResultsWindow({
  open,
  query,
  results,
  groups,
  onQueryChange,
  onClose,
  onSelect,
  onAddToNewGroup,
  onAddToGroup,
}: {
  open: boolean
  query: string
  results: SearchResultItem[]
  groups: SearchGroupSummary[]
  onQueryChange: (value: string) => void
  onClose: () => void
  onSelect: (questionId: string) => void
  onAddToNewGroup: (questionId: string) => void
  onAddToGroup: (questionId: string, groupId: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [menu, setMenu] = useState<GroupMenuState | null>(null)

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

  /* A closed window or a new query never keeps an old group menu. */
  useEffect(() => {
    setMenu(null)
  }, [open, query])

  useEffect(() => {
    if (!menu) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (target?.closest('[data-qf-group-menu], [data-qf-group-trigger]')) return
      setMenu(null)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopImmediatePropagation()
      setMenu(null)
    }
    const onScroll = (event: Event) => {
      const target = event.target as Element | null
      if (target?.closest?.('[data-qf-group-menu]')) return
      setMenu(null)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [menu])

  if (!open) return null

  const trimmed = query.trim()
  const menuItem = menu ? results.find((item) => item.question.id === menu.questionId) : undefined

  const toggleMenu = (event: ReactMouseEvent<HTMLButtonElement>, questionId: string) => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (menu?.questionId === questionId) {
      setMenu(null)
      return
    }
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - MENU_WIDTH - 8))
    const openUp = rect.bottom + MENU_HEIGHT > window.innerHeight
    setMenu(
      openUp
        ? { questionId, left, bottom: window.innerHeight - rect.top + 6 }
        : { questionId, left, top: rect.bottom + 6 },
    )
  }

  return (
    <>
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
          className="flex h-[min(78vh,720px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#C42759]/35 bg-[#050505] shadow-2xl animate-pop"
        >
          <header className="flex-none border-b border-white/[0.06] px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg border border-[#C42759]/35 bg-[#C42759]/10 text-[#C42759]">
                  <List className="h-3.5 w-3.5" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-ink">Search results</h2>
                  <p className="mt-0.5 text-[11px] text-ink-3">
                    <span className="text-[#C42759]">{results.length}</span>{' '}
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
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#C42759]" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                placeholder="Search questions"
                aria-label="Search questions in results"
                autoComplete="off"
                spellCheck={false}
                style={{ outline: 'none' }}
                className="h-8 w-full rounded-lg border border-white/[0.08] bg-[#0a0a0a] pl-8 pr-2 text-xs text-ink placeholder:text-ink-3 transition-colors focus:border-[#C42759]"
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
                {results.map(({ question, position }) => {
                  const currentGroup = groups.find((group) => group.id === question.groupId)
                  const menuOpen = menu?.questionId === question.id
                  return (
                    <li key={question.id}>
                      <div className="flex items-start gap-1.5 rounded-xl border border-white/[0.06] bg-[#121212] px-2 py-1.5 transition-colors hover:border-[#C42759]/35 hover:bg-[#151515]">
                        <button
                          type="button"
                          data-qf-group-trigger=""
                          onClick={(event) => toggleMenu(event, question.id)}
                          aria-label={
                            currentGroup
                              ? `In ${currentGroup.name}. Change group for this question`
                              : 'Add question to a group'
                          }
                          aria-haspopup="menu"
                          aria-expanded={menuOpen}
                          title={currentGroup ? `In ${currentGroup.name}` : 'Add to group'}
                          className={cn(
                            'mt-0.5 flex h-6 w-6 flex-none cursor-pointer items-center justify-center rounded-lg border transition-colors',
                            'focus-visible:border-[#C42759]',
                            currentGroup
                              ? 'border-[#C42759]/60 bg-[#C42759]/20 text-[#C42759] hover:border-[#C42759]'
                              : 'border-[#C42759]/35 bg-[#C42759]/10 text-[#C42759] hover:border-[#C42759] hover:bg-[#C42759]/20',
                          )}
                        >
                          {currentGroup ? (
                            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                          ) : (
                            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onSelect(question.id)}
                          className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-lg px-1.5 py-1 text-left transition-colors focus-visible:border-[#C42759]"
                        >
                          <span className="mt-0.5 flex-none rounded-md border border-[#C42759]/30 bg-[#C42759]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#C42759]">
                            {question.number ? `Q${question.number}` : `#${position + 1}`}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13px] leading-relaxed text-[#D8D6D7]">
                              {question.text}
                            </span>
                            {currentGroup && (
                              <span className="mt-1 flex items-center gap-1 text-[10px] leading-none text-[#C42759]/85">
                                <Layers className="h-3 w-3 flex-none" />
                                {currentGroup.name}
                              </span>
                            )}
                          </span>
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        </div>
      </div>

      {menu &&
        menuItem &&
        createPortal(
          <div
            data-qf-group-menu=""
            role="menu"
            aria-label="Add question to group"
            style={{
              left: menu.left,
              ...(menu.top !== undefined ? { top: menu.top } : { bottom: menu.bottom }),
            }}
            className="fixed z-[70] w-60 overflow-hidden rounded-xl border border-[#C42759]/35 bg-[#070506] p-1.5 shadow-[0_18px_45px_-20px_rgba(0,0,0,0.9)] animate-fade-in"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(null)
                onAddToNewGroup(menuItem.question.id)
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition-colors hover:bg-[#C42759]/15 hover:text-white focus-visible:bg-[#C42759]/15"
            >
              <Plus className="h-3.5 w-3.5 flex-none text-[#C42759]" />
              New group
            </button>

            {groups.length > 0 && (
              <>
                <div className="my-1 h-px bg-white/[0.06]" />
                <div className="max-h-56 space-y-0.5 overflow-y-auto">
                  {groups.map((group) => {
                    const isCurrent = group.id === menuItem.question.groupId
                    const willMove = Boolean(menuItem.question.groupId) && !isCurrent
                    return (
                      <button
                        key={group.id}
                        type="button"
                        role="menuitem"
                        disabled={isCurrent}
                        onClick={() => {
                          setMenu(null)
                          if (isCurrent) return
                          onAddToGroup(menuItem.question.id, group.id)
                        }}
                        title={isCurrent ? 'This question is already in this group' : undefined}
                        className={cn(
                          'flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors',
                          isCurrent
                            ? 'cursor-default bg-[#C42759]/10'
                            : 'cursor-pointer hover:bg-[#C42759]/15 focus-visible:bg-[#C42759]/15',
                        )}
                      >
                        <Layers className="mt-0.5 h-3.5 w-3.5 flex-none text-[#C42759]" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs text-ink">{group.name}</span>
                          <span className="mt-0.5 block text-[10px] leading-none text-ink-3">
                            {group.count} {group.count === 1 ? 'question' : 'questions'}
                          </span>
                        </span>
                        {isCurrent ? (
                          <Check className="mt-0.5 h-3.5 w-3.5 flex-none text-[#C42759]" />
                        ) : willMove ? (
                          <span className="mt-0.5 flex-none rounded border border-[#C42759]/40 bg-[#C42759]/10 px-1 py-0.5 text-[9px] font-medium leading-none text-[#C42759]">
                            Move
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  )
}
