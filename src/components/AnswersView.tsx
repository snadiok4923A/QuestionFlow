import { useMemo, useState } from 'react'
import {
  Download,
  Layers,
  List,
  MessagesSquare,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { renderMarkdown } from '../lib/markdown'
import {
  Badge,
  Button,
  Card,
  Chip,
  CopyButton,
  EmptyState,
  Input,
  Segmented,
  StatusBadge,
  Textarea,
} from './ui'
import type { Question } from '../types'

type Mode = 'individual' | 'grouped'

export function AnswersView({ onExport }: { onExport: () => void }) {
  const { session, progress, groups, setView, updateQuestion, retryQuestion, setActiveQuestion } = useApp()
  const [query, setQuery] = useState('')
  const [onlyAnswered, setOnlyAnswered] = useState(true)
  const [mode, setMode] = useState<Mode>('individual')

  const questions = session?.questions ?? []
  const answered = questions.filter((q) => q.answer.trim())
  const totalWords = answered.reduce((sum, q) => sum + q.answer.trim().split(/\s+/).length, 0)

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return questions.filter((question) => {
      if (onlyAnswered && !question.answer.trim()) return false
      if (!needle) return true
      return (
        question.text.toLowerCase().includes(needle) ||
        question.answer.toLowerCase().includes(needle)
      )
    })
  }, [questions, query, onlyAnswered])

  const grouped = useMemo(
    () =>
      groups.map((group) => ({
        group,
        members: filtered.filter((q) => q.groupId === group.id),
      })).filter((entry) => entry.members.length > 0),
    [groups, filtered],
  )
  const ungrouped = filtered.filter((q) => !q.groupId || !groups.some((g) => g.id === q.groupId))

  if (!session) return null

  const answerCard = (question: Question, dense = false) => (
    <AnswerCard
      key={question.id}
      question={question}
      dense={dense}
      onChange={(answer) => updateQuestion(question.id, { answer })}
      onRegenerate={() => {
        setActiveQuestion(question.id)
        retryQuestion(question.id)
        setView('queue')
      }}
      onClear={() => updateQuestion(question.id, { answer: '', status: 'pending', answeredAt: undefined })}
    />
  )

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3.5 p-4 pb-28 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <MessagesSquare className="h-4 w-4 text-brand-soft" />
            <h1 className="text-xl font-semibold tracking-tight text-ink">Answers</h1>
          </div>
          <p className="mt-1 text-[11px] text-ink-3">
            {progress.completed} of {progress.total} answered · {totalWords.toLocaleString()} words
          </p>
        </div>
        <Button size="sm" variant="primary" onClick={onExport} disabled={questions.length === 0}>
          <Download className="h-3.5 w-3.5" />
          Export
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[10rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            aria-label="Search answers"
            className="h-8 pl-8 text-xs"
          />
        </div>
        <Chip active={onlyAnswered} onClick={() => setOnlyAnswered((value) => !value)}>
          {onlyAnswered ? 'Answered' : 'All'}
        </Chip>
        <Segmented
          value={mode}
          onChange={setMode}
          label="Answer layout"
          options={[
            { id: 'individual', label: 'Individual', icon: <List className="h-3 w-3" /> },
            { id: 'grouped', label: 'Grouped', icon: <Layers className="h-3 w-3" /> },
          ]}
        />
        <CopyButton
          size="sm"
          label="Copy"
          text={answered
            .map(
              (q, index) =>
                `Q${q.number ?? index + 1}. ${q.text}\n\n${q.answer.replace(/\*\*/g, '').trim()}`,
            )
            .join('\n\n---\n\n')}
        />
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<MessagesSquare className="h-5 w-5" />}
            title={answered.length ? 'No answers match' : 'No answers yet'}
            description={
              answered.length
                ? undefined
                : 'Run the queue, then mark each question answered to keep its answer here.'
            }
            action={
              answered.length ? undefined : (
                <Button size="sm" variant="primary" onClick={() => setView('queue')}>
                  Open run
                </Button>
              )
            }
          />
        </Card>
      ) : mode === 'individual' ? (
        <div className="space-y-2.5">{filtered.map((question) => answerCard(question))}</div>
      ) : (
        <div className="space-y-4">
          {grouped.map(({ group, members }) => (
            <section key={group.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-brand/25 bg-brand/[0.06] px-3 py-2">
                <Layers className="h-3.5 w-3.5 text-brand-soft" />
                <span className="text-xs font-semibold text-ink">{group.name}</span>
                <Badge tone="brand">{members.length}</Badge>
                {group.prompt && (
                  <span className="w-full truncate text-[10px] text-brand-soft/80" title={group.prompt}>
                    {group.prompt}
                  </span>
                )}
              </div>
              <div className="space-y-2">{members.map((question) => answerCard(question, true))}</div>
            </section>
          ))}
          {ungrouped.length > 0 && (
            <section className="space-y-2">
              {grouped.length > 0 && (
                <p className="px-1 text-[10px] uppercase tracking-wider text-ink-3">Ungrouped</p>
              )}
              <div className="space-y-2">{ungrouped.map((question) => answerCard(question, true))}</div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

function AnswerCard({
  question,
  dense = false,
  onChange,
  onRegenerate,
  onClear,
}: {
  question: Question
  dense?: boolean
  onChange: (answer: string) => void
  onRegenerate: () => void
  onClear: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(question.answer)
  const words = question.answer.trim() ? question.answer.trim().split(/\s+/).length : 0

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line-soft px-3.5 py-2.5">
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          <span className="rounded-md border border-line bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-2">
            {question.number ? `Q${question.number}` : 'Q'}
          </span>
          <StatusBadge status={question.status} />
          {question.marks !== undefined && <Badge tone="brand">{question.marks}m</Badge>}
          {words > 0 && <span className="font-mono text-[10px] text-ink-3">{words}w</span>}
        </div>
        <p className={dense ? 'line-clamp-2 text-[12px] leading-relaxed text-ink-2' : 'text-[13px] font-medium leading-relaxed text-ink'}>
          {question.text}
        </p>
      </div>

      <div className="px-3.5 py-2.5">
        {editing ? (
          <div className="space-y-2">
            <Textarea
              autoFocus
              rows={10}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-label="Edit answer"
              className="font-mono text-[12px]"
            />
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onChange(draft)
                  setEditing(false)
                }}
              >
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : question.answer ? (
          <div
            className="answer-prose"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(question.answer) }}
          />
        ) : (
          <p className="text-[11px] italic text-ink-3">No answer saved.</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-0.5 border-t border-line-soft px-2 py-1.5">
        <CopyButton text={question.answer} label="Copy" />
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setDraft(question.answer)
            setEditing(true)
          }}
        >
          <Pencil className="h-3.5 w-3.5" />
          Edit
        </Button>
        <Button size="sm" variant="ghost" onClick={onRegenerate}>
          <RefreshCw className="h-3.5 w-3.5" />
          ChatGPT
        </Button>
        {question.answer && (
          <Button size="sm" variant="ghost" onClick={onClear} className="ml-auto hover:text-brand-soft">
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </Card>
  )
}
