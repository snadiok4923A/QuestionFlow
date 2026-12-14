import { useMemo } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Layers,
  ListChecks,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  SkipForward,
  Square,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { Badge, Button, Card, EmptyState, ProgressBar, StatusBadge } from './ui'
import { cn } from '../lib/utils'
import type { Question } from '../types'

export function QueueView() {
  const {
    session,
    queue,
    progress,
    groups,
    setView,
    startQueue,
    startAutoQueue,
    pauseQueue,
    stopQueue,
    retryQuestion,
    setActiveQuestion,
    skipQuestion,
    resolveQuestion,
    clearReview,
  } = useApp()

  const questions = session?.questions ?? []
  const active = useMemo(
    () => questions.find((q) => q.id === session?.activeQuestionId) ?? queue[0] ?? null,
    [questions, queue, session?.activeQuestionId],
  )
  const reviewCount = queue.filter((q) => q.needsReview).length
  const left = progress.total - progress.done
  const automatic = Boolean(session?.autoMode)

  if (!session) return null

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3.5 p-4 pb-28 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-brand-soft" />
            <h1 className="text-xl font-semibold tracking-tight text-ink">Run</h1>
            {session.running && (
              <span className="flex items-center gap-1 rounded-full border border-brand/35 bg-brand/10 px-2 py-0.5 text-[10px] text-brand-soft">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-soft" />
                {automatic ? 'Auto' : 'Live'}
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-ink-3">
            {progress.completed}/{progress.total} answered · {left} left
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setView('answers')}>
          Answers
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-ink-3">Progress</p>
            <p className="font-mono text-2xl leading-tight text-ink">{progress.percent}%</p>
          </div>
          <div className="flex items-center gap-4 text-right">
            <div>
              <p className="font-mono text-sm text-emerald-300">{progress.completed}</p>
              <p className="text-[10px] text-ink-3">done</p>
            </div>
            <div>
              <p className="font-mono text-sm text-ink-2">{left}</p>
              <p className="text-[10px] text-ink-3">left</p>
            </div>
            <div>
              <p className={cn('font-mono text-sm', progress.failed ? 'text-brand-soft' : 'text-ink-3')}>
                {progress.failed}
              </p>
              <p className="text-[10px] text-ink-3">failed</p>
            </div>
          </div>
        </div>
        <ProgressBar value={progress.percent} className="mt-3" tone={progress.failed ? 'amber' : 'brand'} label="Queue progress" />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant="primary"
          disabled={!session.questions.length || automatic}
          onClick={() => (session.running ? pauseQueue() : startQueue())}
        >
          {session.running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          {session.running ? 'Pause' : progress.paused > 0 || progress.failed > 0 ? 'Resume' : 'Start'}
        </Button>
        <Button
          size="sm"
          variant="soft"
          data-qf-auto-start="true"
          disabled={!session.questions.length || session.running}
          onClick={startAutoQueue}
          title="Send the reviewed questions in order and wait for each answer"
        >
          <Play className="h-3.5 w-3.5" />
          {automatic ? 'Auto Resume' : 'Auto Start'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={stopQueue}
          disabled={!automatic && !session.running && progress.paused === 0}
        >
          <Square className="h-3 w-3" />
          Stop
        </Button>
        {active && (active.status === 'failed' || active.status === 'paused') && !active.auto?.token && (
          <Button size="sm" variant="ghost" onClick={() => retryQuestion(active.id)}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        )}
        <span className="ml-auto text-[10px] text-ink-3">One question at a time</span>
      </div>

      {reviewCount > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2">
          <AlertTriangle className="h-3.5 w-3.5 flex-none text-amber-300" />
          <p className="text-[11px] text-amber-200/90">
            {reviewCount} held for review. They stay out of Auto Start.
          </p>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setView('questions')}>
            Review
          </Button>
        </div>
      )}

      {active && (
        <section className="overflow-hidden rounded-2xl border border-brand/30 bg-[#0b0709]">
          <header className="flex items-center justify-between gap-2 border-b border-brand/15 px-3.5 py-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-brand-soft">Active</span>
            <div className="flex items-center gap-1.5">
              <StatusBadge status={active.status} />
              {active.marks !== undefined && <Badge tone="brand">{active.marks}m</Badge>}
            </div>
          </header>
          <div className="px-3.5 py-3">
            <p className="text-[13px] leading-relaxed text-ink">{active.text}</p>
            {active.auto?.token && !['completed', 'skipped'].includes(active.status) && (
              <div className="mt-2.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-2">
                <p className="text-[10px] text-amber-200/90">
                  Check ChatGPT, then choose:
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <Button size="sm" variant="ghost" className="text-emerald-300" onClick={() => resolveQuestion(active.id, 'answered')}>
                    <Check className="h-3 w-3" />
                    Answered
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => resolveQuestion(active.id, 'skip')}>
                    Skip
                  </Button>
                  <Button size="sm" variant="ghost" className="text-brand-soft" onClick={() => resolveQuestion(active.id, 'retry')}>
                    Retry
                  </Button>
                </div>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => setActiveQuestion(active.id)}>
                <MessageSquare className="h-3.5 w-3.5" />
                Open
              </Button>
              {active.needsReview && (
                <Button size="sm" variant="ghost" className="text-amber-300" onClick={() => clearReview(active.id)}>
                  Clear review
                </Button>
              )}
              {active.status !== 'completed' && (
                <Button size="sm" variant="ghost" onClick={skipQuestion}>
                  <SkipForward className="h-3.5 w-3.5" />
                  Skip
                </Button>
              )}
            </div>
          </div>
        </section>
      )}

      {queue.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListChecks className="h-5 w-5" />}
            title="Nothing selected"
            description="Select the questions you want to run."
            action={
              <Button size="sm" variant="primary" onClick={() => setView('questions')}>
                Choose questions
              </Button>
            }
          />
        </Card>
      ) : (
        <ol className="space-y-1.5">
          {queue.map((question, index) => (
            <QueueRow
              key={question.id}
              question={question}
              index={index}
              active={question.id === active?.id}
              groupName={
                question.groupId
                  ? groups.find((group) => group.id === question.groupId)?.name
                  : undefined
              }
              onOpen={() => setActiveQuestion(question.id)}
              onRetry={() => retryQuestion(question.id)}
            />
          ))}
        </ol>
      )}
    </div>
  )
}

function QueueRow({
  question,
  index,
  active,
  groupName,
  onOpen,
  onRetry,
}: {
  question: Question
  index: number
  active: boolean
  groupName?: string
  onOpen: () => void
  onRetry: () => void
}) {
  return (
    <li
      className={cn(
        'flex items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors',
        active ? 'border-brand/40 bg-brand/[0.05]' : 'border-line bg-surface hover:border-white/15',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-md border font-mono text-[10px]',
          active
            ? 'border-brand/40 bg-brand/15 text-brand-soft'
            : 'border-line bg-elevated text-ink-3',
        )}
      >
        {index + 1}
      </span>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpen}
          className="block w-full text-left text-[12px] leading-relaxed text-ink hover:text-brand-soft"
        >
          <span className="line-clamp-2">{question.text}</span>
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <StatusBadge status={question.status} />
          {groupName && <Badge tone="brand">{groupName}</Badge>}
          {question.needsReview && <Badge tone="amber">Review</Badge>}
          {question.format && <Badge tone="neutral">{question.format}</Badge>}
        </div>
        {question.error && (
          <p className="mt-1.5 line-clamp-2 rounded-md border border-brand/25 bg-brand/[0.07] px-2 py-1 text-[10px] leading-relaxed text-brand-soft/90">
            {question.error}
          </p>
        )}
      </div>
      {(question.status === 'failed' || question.status === 'paused') && !question.auto?.token && (
        <button
          type="button"
          onClick={onRetry}
          aria-label="Retry this question"
          className="mt-0.5 rounded-md p-1 text-ink-3 transition-colors hover:bg-elevated hover:text-ink"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  )
}
