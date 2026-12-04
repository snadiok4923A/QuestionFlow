import { useMemo, useState } from 'react'
import { Copy, History, Pencil, Plus, Trash2 } from 'lucide-react'
import { useApp } from '../store/AppStore'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  Input,
  Modal,
  ProgressBar,
  SectionTitle,
} from './ui'
import { formatDate, timeAgo } from '../lib/utils'
import type { Session } from '../types'

export function HistoryView() {
  const { state, session, selectSession, newSession, renameSession, duplicateSession, deleteSession } =
    useApp()
  const [renameTarget, setRenameTarget] = useState<Session | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null)

  const sessions = useMemo(
    () => [...state.sessions].sort((a, b) => (a.updatedAt > b.updatedAt ? -1 : 1)),
    [state.sessions],
  )

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-4 pb-10 sm:p-6">
      <SectionTitle
        icon={<History className="h-4 w-4" />}
        title="Session history"
        description="Every session — document, questions, answers and queue position — is saved in this browser automatically."
        action={
          <Button size="sm" variant="primary" onClick={() => newSession()}>
            <Plus className="h-3.5 w-3.5" />
            New session
          </Button>
        }
      />

      {sessions.length === 0 ? (
        <Card>
          <EmptyState
            icon={<History className="h-5 w-5" />}
            title="No sessions yet"
            description="Create a session and upload a document to get started."
            action={
              <Button size="sm" variant="primary" onClick={() => newSession()}>
                Create session
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="space-y-2">
          {sessions.map((item) => {
            const answered = item.questions.filter((q) => q.status === 'completed').length
            const selected = item.questions.filter((q) => q.selected).length
            const percent = selected ? Math.round((answered / selected) * 100) : 0
            const active = item.id === session?.id
            return (
              <div
                key={item.id}
                className="rounded-xl border bg-surface p-3.5 transition-colors"
                style={{ borderColor: active ? 'rgba(190,24,93,0.45)' : 'var(--color-line)' }}
              >
                <div className="flex flex-wrap items-start gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-[13px] font-medium text-ink">{item.name}</p>
                      {active && <Badge tone="brand">Open</Badge>}
                      <Badge tone="neutral">ChatGPT</Badge>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-ink-3" title={item.doc?.name}>
                      {item.doc ? item.doc.name : 'No document'}
                      <span className="mx-1.5">·</span>
                      Updated {timeAgo(item.updatedAt)}
                      <span className="mx-1.5 hidden sm:inline">·</span>
                      <span className="hidden sm:inline">Created {formatDate(item.createdAt)}</span>
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-ink-3">
                      <span className="font-mono">{item.questions.length} questions</span>
                      <span className="font-mono">{selected} selected</span>
                      <span className="font-mono text-emerald-300/80">{answered} answered</span>
                    </div>
                    <ProgressBar value={percent} className="mt-2 max-w-sm" tone="brand" label="Session progress" />
                  </div>

                  <div className="flex flex-none items-center gap-1">
                    <Button
                      size="sm"
                      variant={active ? 'secondary' : 'primary'}
                      onClick={() => selectSession(item.id)}
                      disabled={active}
                    >
                      {active ? 'Current' : 'Open'}
                    </Button>
                    <IconButton
                      label="Rename session"
                      onClick={() => {
                        setRenameTarget(item)
                        setRenameValue(item.name)
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton label="Duplicate session" onClick={() => duplicateSession(item.id)}>
                      <Copy className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton
                      label="Delete session"
                      onClick={() => setDeleteTarget(item)}
                      className="hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename session"
        footer={
          <>
            <Button size="sm" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!renameValue.trim()}
              onClick={() => {
                if (renameTarget) renameSession(renameTarget.id, renameValue)
                setRenameTarget(null)
              }}
            >
              Save name
            </Button>
          </>
        }
      >
        <Input
          autoFocus
          value={renameValue}
          onChange={(event) => setRenameValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && renameTarget) {
              renameSession(renameTarget.id, renameValue)
              setRenameTarget(null)
            }
          }}
          aria-label="Session name"
        />
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete this session?"
        description="The document, extracted questions and generated answers for this session are removed from this browser."
        footer={
          <>
            <Button size="sm" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={async () => {
                if (deleteTarget) await deleteSession(deleteTarget.id)
                setDeleteTarget(null)
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete session
            </Button>
          </>
        }
      >
        <p className="text-xs text-ink-2">{deleteTarget?.name}</p>
      </Modal>
    </div>
  )
}
