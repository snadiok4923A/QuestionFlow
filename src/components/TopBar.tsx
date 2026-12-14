import { useEffect, useState } from 'react'
import { Check, Download, Menu, Pencil, Wand2 } from 'lucide-react'
import { useApp } from '../store/AppStore'
import { Badge, Button, IconButton } from './ui'
import { ExtensionBadge } from './ExtensionStatus'

export function TopBar({
  onMenu,
  onExport,
}: {
  onMenu: () => void
  onExport: () => void
}) {
  const { session, renameSession, setView } = useApp()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(session?.name ?? '')

  useEffect(() => {
    setName(session?.name ?? '')
    setEditing(false)
  }, [session?.id, session?.name])

  const commit = () => {
    if (session) renameSession(session.id, name)
    setEditing(false)
  }

  return (
    <header className="z-20 flex h-14 flex-none items-center justify-between gap-3 border-b border-line bg-[#070707]/90 px-3 backdrop-blur-md sm:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onMenu}
          aria-label="Open navigation"
          className="rounded-lg p-1.5 text-ink-2 hover:bg-elevated hover:text-ink lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>

        {editing ? (
          <div className="flex items-center gap-1.5">
            <input
              autoFocus
              value={name}
              aria-label="Session name"
              onChange={(event) => setName(event.target.value)}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commit()
                if (event.key === 'Escape') {
                  setName(session?.name ?? '')
                  setEditing(false)
                }
              }}
              className="w-44 rounded-lg border border-brand/50 bg-app px-2 py-1 text-xs text-ink outline-none"
            />
            <IconButton label="Save session name" onClick={commit}>
              <Check className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => session && setEditing(true)}
            className="group flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-elevated"
            title="Rename session"
          >
            <span className="max-w-[9rem] truncate text-xs font-medium text-ink sm:max-w-xs">
              {session?.name ?? 'No session'}
            </span>
            <Pencil className="h-3 w-3 flex-none text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
          </button>
        )}

        {session?.doc && (
          <>
            <span className="hidden h-4 w-px bg-line sm:block" />
            <span className="hidden max-w-[12rem] truncate text-[11px] text-ink-3 sm:block" title={session.doc.name}>
              {session.doc.name}
            </span>
            {session.doc.usedOcr && (
              <Badge tone="amber" className="hidden md:inline-flex">
                OCR
              </Badge>
            )}
          </>
        )}
      </div>

      <div className="flex flex-none items-center gap-2">
        <div className="hidden sm:block">
          <ExtensionBadge />
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setView('settings')}
          className="hidden sm:inline-flex"
          title="Answer instructions"
        >
          <Wand2 className="h-3.5 w-3.5 text-brand-soft" />
          <span className="hidden md:inline">Instructions</span>
        </Button>

        <Button
          variant="primary"
          size="sm"
          onClick={onExport}
          disabled={!session || session.questions.length === 0}
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Export</span>
        </Button>
      </div>
    </header>
  )
}
