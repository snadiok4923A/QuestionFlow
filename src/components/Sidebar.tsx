import {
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
  { id: 'upload', label: 'Upload', icon: FileUp },
  { id: 'questions', label: 'Questions', icon: ListChecks },
  { id: 'queue', label: 'Run', icon: Layers },
  { id: 'answers', label: 'Answers', icon: MessagesSquare },
  { id: 'history', label: 'Sessions', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
]

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, session, progress, setView, newSession } = useApp()
  const questionCount = session?.questions.length ?? 0

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-56 flex-col border-r border-line bg-[#070707] transition-transform duration-200 lg:static lg:z-auto lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label="Workspace navigation"
      >
        <div className="flex h-14 items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-brand-2 to-wine text-white shadow-[0_10px_26px_-14px_rgba(196,39,89,1)]">
              <ListChecks className="h-4 w-4" />
            </div>
            <span className="text-[13px] font-semibold tracking-tight text-ink">QuestionFlow</span>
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

        <div className="px-3">
          <button
            type="button"
            onClick={() => {
              newSession()
              onClose()
            }}
            className="flex w-full items-center gap-2 rounded-xl border border-brand/30 bg-brand/12 px-3 py-2 text-[11px] font-semibold text-ink transition-all hover:border-brand/60 hover:bg-brand/20 active:scale-[0.99]"
          >
            <Plus className="h-3.5 w-3.5 text-brand-soft" />
            New session
          </button>
        </div>

        <nav className="mt-3 flex-1 space-y-0.5 overflow-y-auto px-2" aria-label="Views">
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
                  'group relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors duration-150',
                  active ? 'bg-brand/12 text-ink' : 'text-ink-2 hover:bg-elevated hover:text-ink',
                )}
              >
                {active && (
                  <span className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-brand-2" />
                )}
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
                      'font-mono text-[9px]',
                      active ? 'text-brand-soft' : 'text-ink-3',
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
          <p className="truncate text-[11px] font-medium text-ink" title={session?.name}>
            {session?.name ?? 'No session'}
          </p>
          <p className="mt-0.5 truncate text-[10px] text-ink-3" title={session?.doc?.name}>
            {session?.doc ? session.doc.name : 'No document'}
          </p>
          <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-elevated">
            <div
              className="h-full rounded-full bg-brand-2 transition-all duration-500"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <p className="mt-1.5 font-mono text-[10px] text-ink-3">
            {progress.completed}/{progress.total} answered
          </p>
        </div>
      </aside>
    </>
  )
}
