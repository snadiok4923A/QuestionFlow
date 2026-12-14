import { useState, type ReactNode } from 'react'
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
  children,
}: {
  group: QuestionGroup
  count: number
  onUpdate: (patch: Partial<QuestionGroup>) => void
  onDelete: () => void
  onEditPrompt: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(true)
  const format = answerFormatLabel(group.format)
  return (
    <section className="overflow-hidden rounded-2xl border border-brand/25 bg-[#0b0709]">
      <header className="space-y-2.5 border-b border-brand/15 bg-brand/[0.05] px-3 py-2.5">
        <div className="flex items-center gap-2">
          <IconButton label={open ? 'Collapse group' : 'Expand group'} onClick={() => setOpen(!open)}>
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </IconButton>
          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-lg border border-brand/30 bg-brand/15 text-brand-soft">
            <Layers className="h-3 w-3" />
          </span>
          <input
            value={group.name}
            onChange={(event) => onUpdate({ name: event.target.value })}
            aria-label="Group name"
            className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold text-ink outline-none transition-colors hover:border-line focus:border-brand/50"
          />
          <Badge tone="brand">{count} in one send</Badge>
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
            className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[10px] text-ink-3 transition-colors hover:bg-elevated hover:text-brand-soft"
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
      {open && <div className="space-y-1.5 p-2">{children}</div>}
    </section>
  )
}
