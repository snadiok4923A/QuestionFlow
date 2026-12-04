import {
  Clock,
  FileUp,
  History,
  Layers,
  ListChecks,
  MessagesSquare,
  Plus,
  Settings,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '../lib/utils'
import { useApp } from '../store/AppStore'
import type { ViewId } from '../types'

const NAV: Array<{ id: ViewId; label: string; icon: LucideIcon }> = [
  { id: 'upload', label: 'Upload Document', icon: FileUp },
  { id: 'questions', label: 'Extracted Questions', icon: ListChecks },
  { id: 'queue', label: 'Question Queue', icon: Layers },
  { id: 'answers', label: 'Generated Answers', icon: MessagesSquare },
  { id: 'history', label: 'Session History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
]

export function Sidebar({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const { state, session, progress, setView, newSession } = useApp()
  const questionCount = session?.questions.length ?? 0

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/50 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-line bg-surface/95 backdrop-blur-md transition-transform duration-200 lg:static lg:z-auto lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label="Workspace navigation"
      >
        <div className="flex h-14 items-center justify-between border-b border-line-soft px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-brand/30 bg-brand/15">
              <ListChecks className="h-4 w-4 text-brand-soft" />
            </div>
            <div className="leading-tight">
              <div className="text-[13px] font-semibold tracking-wide text-ink">QuestionFlow</div>
              <div className="text-[10px] text-ink-3">Question automation</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="rounded-lg p-1 text-ink-3 hover:bg-elevated hover:text-ink lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={() => {
              newSession()
              onClose()
            }}
            className="flex w-full items-center gap-2 rounded-xl border border-brand/30 bg-brand/15 px-3 py-2 text-xs font-semibold text-ink transition-all hover:border-brand/60 hover:bg-brand/25 active:scale-[0.99]"
          >
            <Plus className="h-3.5 w-3.5 text-brand-soft" />
            New Session
          </button>
        </div>

        <nav className="mt-4 flex-1 space-y-0.5 overflow-y-auto px-2" aria-label="Views">
          {NAV.map((item) => {
            const active = state.view === item.id
            const count =
              item.id === 'questions'
                ? questionCount
                : item.id === 'answers'
                  ? progress.completed
                  : undefined
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id)
                  onClose()
                }}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left text-xs transition-all duration-150',
                  active
                    ? 'border-brand/25 bg-brand/12 text-ink'
                    : 'border-transparent text-ink-2 hover:bg-elevated hover:text-ink',
                )}
              >
                <item.icon
                  className={cn(
                    'h-4 w-4 flex-none transition-colors',
                    active ? 'text-brand-soft' : 'text-ink-3 group-hover:text-ink-2',
                  )}
                />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {count !== undefined && count > 0 && (
                  <span
                    className={cn(
                      'rounded-md border px-1.5 py-0.5 font-mono text-[9px]',
                      active
                        ? 'border-brand/30 bg-brand/15 text-brand-soft'
                        : 'border-line bg-app text-ink-3',
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="border-t border-line-soft p-3">
          <div className="rounded-xl border border-line bg-app/50 p-3">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-ink-3">
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" />
                Current session
              </span>
              <span className="font-mono normal-case">ChatGPT</span>
            </div>
            <p className="mt-1.5 truncate text-xs font-medium text-ink" title={session?.name}>
              {session?.name ?? 'No session'}
            </p>
            <p className="mt-0.5 truncate text-[10px] text-ink-3" title={session?.doc?.name}>
              {session?.doc ? session.doc.name : 'No document yet'}
            </p>
            <div className="mt-2.5 flex items-center justify-between text-[10px] text-ink-3">
              <span>{questionCount} questions</span>
              <span>{progress.completed} answered</span>
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-surface">
              <div
                className="h-full rounded-full bg-brand-2 transition-all duration-500"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>
          <p className="mt-2 px-1 text-[9px] leading-relaxed text-ink-3">
            Everything is stored in your browser. Documents are processed locally.
          </p>
        </div>
      </aside>
    </>
  )
}
