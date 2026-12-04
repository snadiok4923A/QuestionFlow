import { useMemo, useState } from 'react'
import {
  Copy,
  Download,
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
  CopyButton,
  EmptyState,
  Input,
  SectionTitle,
  StatusBadge,
  Textarea,
} from './ui'
import type { Question } from '../types'

export function AnswersView({ onExport }: { onExport: () => void }) {
  const { session, progress, setView, updateQuestion, retryQuestion, setActiveQuestion } = useApp()
  const [query, setQuery] = useState('')
  const [onlyAnswered, setOnlyAnswered] = useState(true)

  const questions = session?.questions ?? []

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

  const answered = questions.filter((q) => q.answer.trim())
  const totalWords = answered.reduce((sum, q) => sum + q.answer.trim().split(/\s+/).length, 0)

  if (!session) return null

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-4 pb-10 sm:p-6">
      <SectionTitle
        icon={<MessagesSquare className="h-4 w-4" />}
        title="Generated answers"
        description="Answers stay in your ChatGPT conversation. Add notes here only if you want them kept with the exported sheet."
        action={
          <Button
            size="sm"
            variant="primary"
            onClick={onExport}
            disabled={session.questions.length === 0}
          >
            <Download className="h-3.5 w-3.5" />
            Export sheet
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: 'Answered', value: `${progress.completed}`, hint: `of ${progress.total} selected` },
          { label: 'Answer draft', value: `${answered.length}`, hint: 'text present' },
          { label: 'Words', value: totalWords.toLocaleString(), hint: 'across answers' },
          { label: 'Queue', value: `${progress.percent}%`, hint: 'complete' },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-line bg-surface px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-ink-3">{stat.label}</p>
            <p className="mt-0.5 font-mono text-lg leading-tight text-ink">{stat.value}</p>
            <p className="text-[10px] text-ink-3">{stat.hint}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search questions and answers…"
            aria-label="Search answers"
            className="pl-8"
          />
        </div>
        <Button
          size="sm"
          variant={onlyAnswered ? 'soft' : 'secondary'}
          onClick={() => setOnlyAnswered((value) => !value)}
        >
          {onlyAnswered ? 'Showing answered' : 'Showing all'}
        </Button>
        <CopyButton
          size="sm"
          label="Copy all"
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
                ? 'Try a different search term.'
                : 'Open a question in the queue, send it to ChatGPT with the extension, then mark it answered.'
            }
            action={
              <Button size="sm" variant="primary" onClick={() => setView('queue')}>
                Open the queue
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((question) => (
            <AnswerCard
              key={question.id}
              question={question}
              onChange={(answer) => updateQuestion(question.id, { answer })}
              onRegenerate={() => {
                setActiveQuestion(question.id)
                retryQuestion(question.id)
                setView('queue')
              }}
              onClear={() => updateQuestion(question.id, { answer: '', status: 'pending', answeredAt: undefined })}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function AnswerCard({
  question,
  onChange,
  onRegenerate,
  onClear,
}: {
  question: Question
  onChange: (answer: string) => void
  onRegenerate: () => void
  onClear: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(question.answer)
  const words = question.answer.trim() ? question.answer.trim().split(/\s+/).length : 0

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line-soft px-4 py-3">
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
          <span className="rounded-md border border-line bg-app/60 px-1.5 py-0.5 font-mono text-[10px] text-ink-2">
            {question.number ? `Q${question.number}` : 'Question'}
          </span>
          <StatusBadge status={question.status} />
          {question.marks !== undefined && <Badge tone="brand">{question.marks} marks</Badge>}
          {words > 0 && <span className="font-mono text-[10px] text-ink-3">{words} words</span>}
        </div>
        <p className="text-[13px] font-medium leading-relaxed text-ink">{question.text}</p>
      </div>

      <div className="px-4 py-3">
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
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onChange(draft)
                  setEditing(false)
                }}
              >
                Save answer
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
                      <p className="text-[11px] italic text-ink-3">No answer notes for this question yet.</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-line-soft bg-app/30 px-3 py-2">
        <CopyButton text={question.answer} label="Copy answer" />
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
          Insert in ChatGPT
        </Button>
        {question.answer && (
          <Button size="sm" variant="ghost" onClick={onClear} className="ml-auto hover:text-red-400">
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </Button>
        )}
      </div>
    </Card>
  )
}
