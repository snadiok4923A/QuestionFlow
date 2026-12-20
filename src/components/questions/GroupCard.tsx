import { useEffect, useState, type ReactNode } from 'react'
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Layers,
  Link2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Unlink,
  Ungroup,
  Wand2,
} from 'lucide-react'
import { Badge, Chip, IconButton } from '../ui'
import { answerFormatLabel, GROUP_ANSWER_MODES, type QuestionGroup } from '../../types'
import { chapterTitleFor } from '../../lib/chapters'
import { useApp } from '../../store/AppStore'
import { cn } from '../../lib/utils'

/**
 * A group of questions that ChatGPT answers inside one submission. The header
 * holds the shared prompt, the answer mode and the compact chapter controls.
 */
export function GroupCard({
  group,
  count,
  onUpdate,
  onDelete,
  onEditPrompt,
  searchMatchCount = 0,
  reveal = false,
  children,
}: {
  group: QuestionGroup
  count: number
  onUpdate: (patch: Partial<QuestionGroup>) => void
  onDelete: () => void
  onEditPrompt: () => void
  /** Matching questions in this group for the current search query. */
  searchMatchCount?: number
  /** Opened from a search result, so a collapsed group shows its questions. */
  reveal?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(true)
  const [chapterOpen, setChapterOpen] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [nodes, setNodes] = useState<Array<{ id: string | number; title: string }>>([])
  const [busy, setBusy] = useState<'list' | 'create' | 'link' | null>(null)
  const {
    session,
    setGroupChapter,
    removeChapterLink,
    createThoughtFlowChapter,
    linkThoughtFlowChapter,
    listThoughtFlowChapters,
    startChapterAutomation,
    retryChapter,
  } = useApp()
  const format = answerFormatLabel(group.format)
  const chapter = group.chapter?.enabled ? group.chapter : undefined
  const title = chapterTitleFor(group)
  const members = (session?.questions ?? []).filter((q) => q.groupId === group.id)
  const chapterState = session?.chapterRun?.chapters.find((item) => item.groupId === group.id)
  const hasInterrupted = members.some((q) => ['failed', 'paused', 'processing'].includes(q.status))
  const canRetry = hasInterrupted && !session?.running

  useEffect(() => {
    if (reveal) setOpen(true)
  }, [reveal])

  const openChapterPanel = () => {
    setChapterOpen((value) => !value)
    setLinkOpen(false)
  }

  const loadNodes = async () => {
    setBusy('list')
    const result = await listThoughtFlowChapters()
    setBusy(null)
    if (!result.ok) {
      setNodes([])
      return
    }
    setNodes(result.nodes.map((node) => ({ id: node.id, title: node.title })))
    setLinkOpen(true)
  }

  return (
    <section className="rounded-2xl border border-[#C42759]/55 bg-[#19090F]">
      <header
        className={cn(
          'relative space-y-2 bg-[#300D1A] px-3 py-2.5',
          open ? 'rounded-t-2xl border-b border-[#C42759]/20' : 'rounded-2xl',
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          <IconButton label={open ? 'Collapse group' : 'Expand group'} onClick={() => setOpen(!open)}>
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </IconButton>
          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-lg border border-[#C42759]/40 bg-[#19090F] text-[#C42759]">
            <Layers className="h-3 w-3" />
          </span>
          {chapter ? (
            <button
              type="button"
              onClick={openChapterPanel}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-[#C42759]/35 bg-[#C42759]/10 px-1.5 py-0.5 text-xs font-semibold text-[#C42759] transition-colors hover:border-[#C42759]/70"
              title="Chapter controls"
            >
              <BookOpen className="h-3 w-3 flex-none" />
              <span className="truncate">{title}</span>
              <span className="flex h-4 w-4 flex-none items-center justify-center rounded border border-[#C42759]/35 bg-[#19090F]">
                <Pencil className="h-2.5 w-2.5" />
              </span>
            </button>
          ) : (
            <input
              value={group.name}
              onChange={(event) => onUpdate({ name: event.target.value })}
              aria-label="Group name"
              className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold text-[#C42759] outline-none transition-colors hover:border-[#C42759]/30 focus:border-[#C42759]/60"
            />
          )}
          {!open && searchMatchCount > 0 && (
            <span
              title={`${searchMatchCount} matching ${searchMatchCount === 1 ? 'question' : 'questions'} in this group`}
              aria-label={`${searchMatchCount} search ${searchMatchCount === 1 ? 'match' : 'matches'} in collapsed group`}
              className="inline-flex flex-none items-center gap-1 rounded-md border border-[#C42759]/40 bg-[#C42759]/10 px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#C42759]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#C42759]" />
              {searchMatchCount}
            </span>
          )}
          <span className="flex flex-none items-center gap-1.5 whitespace-nowrap text-[10px] leading-none text-[#D8D6D7]/70">
            <Badge tone="brand" className="border-[#C42759]/35 bg-[#C42759]/10 text-[#C42759]">
              {count} {count === 1 ? 'Question' : 'Questions'}
            </Badge>
            {!chapter && <span>one send</span>}
          </span>
          {format && <Badge tone="neutral">{format}</Badge>}
          {!chapter && (
            <button
              type="button"
              onClick={() => {
                setGroupChapter(group.id, { enabled: true, mode: 'single' })
                setChapterOpen(true)
              }}
              title="Set this group as a ThoughtFlow chapter"
              className="inline-flex flex-none items-center gap-1 rounded-lg border border-[#C42759]/35 px-1.5 py-1 text-[10px] text-[#C42759] transition-colors hover:bg-[#19090F]"
            >
              <BookOpen className="h-3 w-3" />
              Chapter
            </button>
          )}
          {chapter && (
            <button
              type="button"
              onClick={openChapterPanel}
              title="Chapter controls"
              className="inline-flex flex-none items-center gap-1 rounded-lg border border-[#C42759]/35 px-1.5 py-1 text-[10px] text-[#C42759] transition-colors hover:bg-[#19090F]"
            >
              <BookOpen className="h-3 w-3" />
              Chapter
            </button>
          )}
          <IconButton
            label="Group prompt and format"
            onClick={onEditPrompt}
            className={group.prompt ? 'text-brand-soft' : ''}
          >
            <Wand2 className="h-3.5 w-3.5" />
          </IconButton>
          <button
            type="button"
            onClick={onDelete}
            title="Ungroup these questions"
            className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[10px] text-ink-3 transition-colors hover:bg-[#19090F] hover:text-brand-soft"
          >
            <Ungroup className="h-3 w-3" />
            Ungroup
          </button>
        </div>

        {chapterOpen && (
          <div
            role="dialog"
            aria-label="Chapter controls"
            className="absolute right-2 top-full z-30 mt-1 w-72 space-y-2 rounded-xl border border-[#C42759]/40 bg-[#19090F] p-2.5 shadow-2xl animate-rise"
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[#C42759]">
                <BookOpen className="h-3 w-3" />
                Chapter
              </span>
              <button
                type="button"
                onClick={() => setChapterOpen(false)}
                className="rounded-md px-1 text-[10px] text-ink-3 hover:bg-[#300D1A] hover:text-ink"
              >
                Close
              </button>
            </div>

            {chapter ? (
              <>
                <div className="grid grid-cols-[64px_1fr] gap-1.5">
                  <label className="space-y-0.5 text-[9px] uppercase tracking-wider text-ink-3">
                    Number
                    <input
                      type="number"
                      min={1}
                      value={chapter.number ?? ''}
                      onChange={(event) => {
                        const value = event.target.value.trim()
                        const number = value === '' ? undefined : Math.max(1, Math.round(Number(value)))
                        setGroupChapter(group.id, {
                          number: Number.isFinite(number as number) ? number : undefined,
                        })
                      }}
                      className="w-full rounded-md border border-line bg-black px-1.5 py-1 text-[11px] text-ink focus:border-[#C42759] focus:outline-none"
                    />
                  </label>
                  <label className="space-y-0.5 text-[9px] uppercase tracking-wider text-ink-3">
                    Chapter name
                    <input
                      value={chapter.name ?? ''}
                      onChange={(event) => setGroupChapter(group.id, { name: event.target.value })}
                      placeholder="Introduction"
                      className="w-full rounded-md border border-line bg-black px-1.5 py-1 text-[11px] text-ink placeholder:text-ink-3 focus:border-[#C42759] focus:outline-none"
                    />
                  </label>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[9px] uppercase tracking-wider text-ink-3">Notes</span>
                  <div className="flex gap-1">
                    {(
                      [
                        { id: 'single', label: 'Single chapter note', hint: 'One note with all questions and answers' },
                        { id: 'linked', label: 'Linked chapter notes', hint: 'Chapter node with one child note per question' },
                      ] as const
                    ).map((mode) => (
                      <Chip
                        key={mode.id}
                        active={(chapter.mode ?? 'single') === mode.id}
                        onClick={() => setGroupChapter(group.id, { mode: mode.id })}
                        title={mode.hint}
                        className="py-0.5 text-[9px]"
                      >
                        {mode.label}
                      </Chip>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg border border-line-soft bg-black/30 px-2 py-1.5 text-[10px] leading-relaxed text-ink-3">
                  <p>
                    {chapter.nodeId !== undefined
                      ? `Linked to ThoughtFlow node ${String(chapter.nodeId).slice(0, 18)}${
                          chapterState ? ` · ${chapterState.saved}/${chapterState.questionIds.length} saved` : ''
                        }`
                      : 'Not linked to a ThoughtFlow node yet.'}
                  </p>
                  {chapterState && (
                    <p className="mt-0.5 text-[9px] uppercase tracking-wider text-brand-soft/90">
                      Automation: {chapterState.status}
                      {chapterState.error ? ` — ${chapterState.error}` : ''}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={async () => {
                      setBusy('create')
                      await createThoughtFlowChapter(group.id)
                      setBusy(null)
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[#C42759]/40 bg-[#C42759]/10 px-2 py-1 text-[10px] text-[#C42759] hover:bg-[#C42759]/20 disabled:opacity-40"
                    title="Create a new ThoughtFlow chapter node and link it"
                  >
                    <Plus className="h-3 w-3" />
                    {busy === 'create' ? 'Creating…' : 'Create in ThoughtFlow'}
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void loadNodes()}
                    className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[10px] text-ink-2 hover:border-[#C42759]/40 hover:text-[#C42759] disabled:opacity-40"
                    title="Link an existing ThoughtFlow node as this chapter"
                  >
                    <Link2 className="h-3 w-3" />
                    {busy === 'list' ? 'Loading…' : 'Link existing'}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeChapterLink(group.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[10px] text-ink-3 hover:border-brand/40 hover:text-brand-soft"
                    title="Remove the chapter link. Notes are not deleted."
                  >
                    <Unlink className="h-3 w-3" />
                    Remove link
                  </button>
                </div>
                {linkOpen && (
                  <div className="rounded-lg border border-line bg-black/40 p-1.5">
                    <p className="px-1 text-[9px] uppercase tracking-wider text-ink-3">
                      Pick an existing ThoughtFlow node
                    </p>
                    {nodes.length === 0 ? (
                      <p className="px-1 py-1 text-[10px] text-ink-3">
                        No nodes found. Open ThoughtFlow with a board, then try again.
                      </p>
                    ) : (
                      <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto">
                        {nodes.map((node) => (
                          <li key={String(node.id)}>
                            <button
                              type="button"
                              onClick={async () => {
                                setBusy('link')
                                await linkThoughtFlowChapter(group.id, node)
                                setBusy(null)
                                setLinkOpen(false)
                              }}
                              className="w-full truncate rounded-md px-1.5 py-1 text-left text-[10px] text-ink-2 hover:bg-[#300D1A] hover:text-[#C42759]"
                              title={node.title}
                            >
                              {node.title}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-1 border-t border-line-soft pt-1.5">
                  <button
                    type="button"
                    disabled={Boolean(session?.running) || busy !== null}
                    onClick={() => {
                      setChapterOpen(false)
                      startChapterAutomation(group.id)
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
                    title="Start automatic chat automation for this chapter group only"
                  >
                    <Play className="h-3 w-3" />
                    Start chapter
                  </button>
                  {canRetry && (
                    <button
                      type="button"
                      onClick={() => {
                        setChapterOpen(false)
                        void retryChapter(group.id)
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[10px] text-ink-2 hover:border-[#C42759]/40 hover:text-[#C42759]"
                      title="Reset failed or interrupted rows and start this chapter again"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Retry chapter
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-[10px] leading-relaxed text-ink-3">
                Set this group as a chapter to add a chapter number, name, note structure and
                ThoughtFlow link.
              </p>
            )}
          </div>
        )}

        {open && (
          <>
            <div className="flex flex-wrap items-center gap-1.5 pl-8">
              {GROUP_ANSWER_MODES.map((mode) => (
                <Chip
                  key={mode.id}
                  active={group.answerMode === mode.id}
                  onClick={() => onUpdate({ answerMode: mode.id })}
                  title={mode.hint}
                  className={cn('py-0.5', group.answerMode === mode.id && 'text-ink')}
                >
                  {mode.label}
                </Chip>
              ))}
            </div>

            {group.prompt?.trim() && (
              <p className="pl-8 text-[11px] leading-relaxed text-brand-soft/85">{group.prompt}</p>
            )}
          </>
        )}
      </header>
      {open && (
        <div className="p-2.5">
          <div className="ml-1 space-y-2 border-l-2 border-[#C42759] py-0.5 pl-3 pr-1">{children}</div>
        </div>
      )}
    </section>
  )
}
