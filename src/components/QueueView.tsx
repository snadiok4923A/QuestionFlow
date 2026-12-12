import { useMemo } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Layers,
  ListChecks,
  MessageSquare,
  Play,
  RefreshCw,
  SkipForward,
  Sparkles,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { Badge, Button, Card, EmptyState, ProgressBar, SectionTitle, StatusBadge } from './ui'
import { cn } from '../lib/utils'

export function QueueView() {
  const {
    session,
    progress,
    setView,
    startQueue,
    retryQuestion,
    setActiveQuestion,
    skipQuestion,
    resolveQuestion,
    clearReview,
  } = useApp()

  const questions = session?.questions ?? []
  const selected = useMemo(() => questions.filter((q) => q.selected), [questions])
  const reviewCount = useMemo(() => selected.filter((q) => q.needsReview).length, [selected])

  if (!session) return null

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-4 pb-10 sm:p-6">
      <SectionTitle
        icon={<Layers className="h-4 w-4" />}
        title="Question queue"
        description="Questions are handled strictly one at a time. The next one is only inserted into ChatGPT after you confirm the current answer."
        action={
          <div className="flex items-center gap-2">
            <Badge tone="brand">ChatGPT</Badge>
            <Button
              size="sm"
              variant="primary"
              onClick={startQueue}
              disabled={!session.questions.length}
            >
              <Play className="h-3.5 w-3.5" />
              {session.running ? 'Running…' : 'Start'}
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: 'Selected', value: progress.total, hint: `${questions.length} extracted` },
          { label: 'Completed', value: progress.completed, hint: `${progress.percent}% of queue` },
          {
            label: 'Remaining',
            value: progress.pending + progress.paused,
            hint: `${progress.skipped} skipped`,
          },
          {
            label: 'Failed',
            value: progress.failed,
            hint: progress.failed ? 'needs retry' : 'none',
          },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-line bg-surface px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-ink-3">{stat.label}</p>
            <p className="mt-0.5 font-mono text-lg leading-tight text-ink">{stat.value}</p>
            <p className="text-[10px] text-ink-3">{stat.hint}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-line bg-surface px-3.5 py-2.5">
        <div className="flex items-center justify-between text-[11px] text-ink-3">
          <span>Overall progress</span>
          <span className="font-mono">
            {progress.completed}/{progress.total} answered
          </span>
        </div>
        <ProgressBar value={progress.percent} className="mt-2" label="Overall queue progress" />
      </div>

      {reviewCount > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] px-3.5 py-2.5">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-none text-amber-300" />
          <p className="text-[11px] leading-relaxed text-amber-200/90">
            <span className="font-medium text-amber-100">{reviewCount} question(s) need review.</span>{' '}
            These are extraction warnings, not failures, and they do not stop the queue. Check the
            wording, then clear the warning.
          </p>
        </div>
      )}

      <div className="rounded-xl border border-brand/25 bg-brand/[0.07] px-3.5 py-3">
        <div className="flex items-start gap-2.5">
          <Sparkles className="mt-0.5 h-4 w-4 flex-none text-brand-soft" />
          <div className="text-[11px] leading-relaxed text-ink-2">
            <p className="font-medium text-ink">One question at a time, through your extension</p>
            <p className="mt-0.5 text-ink-3">
              Start inserts the current question and its instructions into your ChatGPT tab. Send it
              there, read the answer, then press Next to confirm and move on. Pause, Resume and Stop
              work from here or from the extension popup.
            </p>
          </div>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setView('answers')}>
            Answers
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {selected.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListChecks className="h-5 w-5" />}
            title="No questions selected"
            description="Select the questions you want processed in the Extracted Questions view."
            action={
              <Button size="sm" variant="primary" onClick={() => setView('questions')}>
                Review questions
              </Button>
            }
          />
        </Card>
      ) : (
        <ol className="space-y-2">
          {questions.map((question, index) => {
            const queueIndex = selected.findIndex((q) => q.id === question.id)
            const active = question.id === session.activeQuestionId
            return (
              <li
                key={question.id}
                className={cn(
                  'flex items-start gap-3 rounded-xl border bg-surface p-3 transition-colors',
                  active ? 'border-brand/45 bg-brand/[0.06]' : 'border-line',
                  !question.selected && 'opacity-50',
                )}
              >
                <div className="flex w-9 flex-none flex-col items-center gap-1 pt-0.5">
                  <span
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-lg border font-mono text-[10px]',
                      active
                        ? 'border-brand/40 bg-brand/15 text-brand-soft'
                        : 'border-line bg-app/60 text-ink-3',
                    )}
                  >
                    {queueIndex >= 0 ? queueIndex + 1 : '–'}
                  </span>
                  <span className="font-mono text-[9px] text-ink-3">#{index + 1}</span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={question.status} />
                    {question.marks !== undefined && <Badge tone="brand">{question.marks}</Badge>}
                    {question.needsReview && (
                      <button
                        type="button"
                        onClick={() => clearReview(question.id)}
                        title={`${question.reviewReason ?? 'Review this question'} Click to clear the warning.`}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-400/35 bg-amber-400/10 px-1.5 py-0.5 text-[10px] text-amber-200 hover:border-amber-300/60"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        Review
                      </button>
                    )}
                    {!question.selected && <Badge tone="neutral">Excluded</Badge>}
                    {question.answer && (
                      <span className="font-mono text-[10px] text-emerald-300/70">
                        {question.answer.trim().split(/\s+/).length} words
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveQuestion(question.id)}
                    className="block w-full text-left text-[13px] leading-relaxed text-ink hover:text-brand-soft"
                  >
                    <span className="line-clamp-2">{question.text}</span>
                  </button>
                  {question.error && (
                    <p className="mt-1 rounded-md border border-red-500/25 bg-red-500/10 px-2 py-1 text-[10px] text-red-300">
                      {question.error}
                    </p>
                  )}
                  {question.auto?.token && !['completed', 'skipped'].includes(question.status) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-md border border-amber-400/25 bg-amber-400/[0.06] px-2 py-1.5">
                      <span className="text-[10px] text-amber-200/90">Check ChatGPT, then choose:</span>
                      <Button size="sm" variant="ghost" className="text-emerald-300" onClick={() => resolveQuestion(question.id, 'answered')}>
                        Answered
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => resolveQuestion(question.id, 'skip')}>
                        Skip
                      </Button>
                      <Button size="sm" variant="ghost" className="text-red-300" onClick={() => resolveQuestion(question.id, 'retry')}>
                        Retry (not sent)
                      </Button>
                    </div>
                  )}
                </div>

                <div className="flex flex-none flex-col items-end gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setActiveQuestion(question.id)}>
                    <MessageSquare className="h-3.5 w-3.5" />
                    Open
                  </Button>
                  {(question.status === 'failed' || question.status === 'paused') && !question.auto?.token && (
                    <Button size="sm" variant="soft" onClick={() => retryQuestion(question.id)}>
                      <RefreshCw className="h-3 w-3" />
                      Retry
                    </Button>
                  )}
                  {active && question.status !== 'completed' && (
                    <Button size="sm" variant="ghost" onClick={skipQuestion}>
                      <SkipForward className="h-3 w-3" />
                      Skip
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
