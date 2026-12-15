import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Layers, Ungroup, Wand2 } from 'lucide-react'
import { Badge, Chip, IconButton } from '../ui'
import { answerFormatLabel, GROUP_ANSWER_MODES, type QuestionGroup } from '../../types'
import { cn } from '../../lib/utils'

/**
 * A group of questions that ChatGPT answers inside one submission. The header
 * holds the shared prompt and the answer mode; the member cards sit below.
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
  const format = answerFormatLabel(group.format)

  useEffect(() => {
    if (reveal) setOpen(true)
  }, [reveal])
  return (
    <section className="overflow-hidden rounded-2xl border border-[#C42759]/55 bg-[#19090F]">
      <header
        className={cn(
          'space-y-2 bg-[#300D1A] px-3 py-2.5',
          open && 'border-b border-[#C42759]/20',
        )}
      >
        <div className="flex items-center gap-2">
          <IconButton label={open ? 'Collapse group' : 'Expand group'} onClick={() => setOpen(!open)}>
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </IconButton>
          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-lg border border-[#C42759]/40 bg-[#19090F] text-[#C42759]">
            <Layers className="h-3 w-3" />
          </span>
          <input
            value={group.name}
            onChange={(event) => onUpdate({ name: event.target.value })}
            aria-label="Group name"
            className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold text-[#C42759] outline-none transition-colors hover:border-[#C42759]/30 focus:border-[#C42759]/60"
          />
          {!open && searchMatchCount > 0 && (
            <span
              title={`${searchMatchCount} matching ${searchMatchCount === 1 ? 'question' : 'questions'} in this group`}
              aria-label={`${searchMatchCount} search ${searchMatchCount === 1 ? 'match' : 'matches'} in collapsed group`}
              className="inline-flex flex-none items-center gap-1 rounded-md border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#22D3EE]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#22D3EE]" />
              {searchMatchCount}
            </span>
          )}
          <span className="flex flex-none items-center gap-1.5 whitespace-nowrap text-[10px] leading-none text-[#D8D6D7]/70">
            <Badge tone="brand" className="border-[#C42759]/35 bg-[#C42759]/10 text-[#C42759]">
              {count} questions
            </Badge>
            <span>one send</span>
          </span>
          {format && <Badge tone="neutral">{format}</Badge>}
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
