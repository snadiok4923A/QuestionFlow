import { useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Square,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { Button, IconButton, Modal, ProgressBar } from './ui'
import { cn } from '../lib/utils'

export function BottomBar() {
  const {
    session,
    queue,
    progress,
    activeQuestion,
    startQueue,
    startAutoQueue,
    pauseQueue,
    stopQueue,
    skipQuestion,
    completeAndNext,
    nextQuestion,
    previousQuestion,
    restartQueue,
    resetInterruptedQuestions,
  } = useApp()
  const [confirmRestart, setConfirmRestart] = useState(false)
  const [confirmInterrupted, setConfirmInterrupted] = useState(false)

  if (!session) return null

  const running = session.running
  const automatic = Boolean(session.autoMode)
  const activeIndex = activeQuestion ? queue.findIndex((q) => q.id === activeQuestion.id) : -1
  const hasQuestions = session.questions.length > 0
  const remaining = progress.pending + progress.paused + progress.failed
  const hasInterrupted = queue.some(q => ['failed', 'paused', 'processing'].includes(q.status))
  const canResume = progress.paused > 0 || progress.failed > 0
  const startLabel = running ? 'Pause' : canResume ? 'Resume' : progress.completed > 0 && remaining === 0 ? 'Restart' : 'Start'

  return (
    <>
      <footer className="z-20 flex-none border-t border-line bg-[#070707]/95 px-3 py-2.5 backdrop-blur-md sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <Button
              variant="primary"
              size="sm"
              disabled={!hasQuestions || (automatic && !running)}
              onClick={() => {
                if (running) pauseQueue()
                else if (startLabel === 'Restart') setConfirmRestart(true)
                else startQueue()
              }}
              className="min-w-[86px]"
            >
              {running ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  Pause
                </>
              ) : startLabel === 'Restart' ? (
                <>
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restart
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  {startLabel}
                </>
              )}
            </Button>

            <Button
              variant="soft"
              size="sm"
              data-qf-auto-start="true"
              disabled={!hasQuestions || running}
              onClick={() => startAutoQueue()}
              title="Send reviewed questions in order; stop if completion is uncertain"
            >
              <Play className="h-3.5 w-3.5" />
              {automatic ? 'Auto Resume' : 'Auto Start'}
            </Button>

            {!running && !automatic && hasInterrupted && (
              <Button variant="ghost" size="sm" onClick={() => setConfirmInterrupted(true)}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset interrupted
              </Button>
            )}

            <Button
              variant="secondary"
              size="sm"
              onClick={stopQueue}
              disabled={!automatic && !running && progress.paused === 0}
              title="Stop the queue"
            >
              <Square className="h-3 w-3" />
              Stop
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={completeAndNext}
              disabled={automatic || !activeQuestion || activeQuestion.status === 'completed'}
              title="Confirm this answer and insert the next question"
            >
              <Check className="h-3.5 w-3.5" />
              Next
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={skipQuestion}
              disabled={automatic || !activeQuestion || activeQuestion.status === 'completed'}
              title="Skip the current question"
            >
              <SkipForward className="h-3.5 w-3.5" />
              Skip
            </Button>
          </div>

          <div className="hidden h-6 w-px bg-line sm:block" />

          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex flex-none items-center gap-1">
              <IconButton
                label="Previous question"
                onClick={previousQuestion}
                disabled={activeIndex <= 0}
                className="border border-line"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </IconButton>
              <IconButton
                label="Next question"
                onClick={nextQuestion}
                disabled={activeIndex === -1 || activeIndex >= queue.length - 1}
                className="border border-line"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </IconButton>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2 text-[10px] text-ink-3">
                <span className="truncate">
                  {activeQuestion ? (
                    <>
                      Question <span className="font-mono text-ink-2">{activeIndex + 1}</span> of{' '}
                      <span className="font-mono text-ink-2">{progress.total}</span>
                      <span className="mx-1.5 text-line">·</span>
                      <span className="hidden sm:inline">
                        {automatic ? (running ? 'automatic · waiting for ChatGPT' : 'automatic · paused/stopping') : running ? 'waiting in ChatGPT' : 'queue idle'}
                      </span>
                    </>
                  ) : (
                    'No question selected'
                  )}
                </span>
                <span className="flex-none font-mono">
                  {progress.completed}/{progress.total} completed
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <ProgressBar
                  value={progress.percent}
                  className="flex-1"
                  tone={progress.failed > 0 ? 'amber' : 'brand'}
                  label="Queue progress"
                />
                <span className="w-8 text-right font-mono text-[10px] text-ink-2">{progress.percent}%</span>
              </div>
            </div>
          </div>

          <div className="hidden items-center gap-1.5 md:flex">
            {progress.failed > 0 && (
              <span className="rounded-md border border-brand/30 bg-brand/10 px-1.5 py-0.5 font-mono text-[10px] text-brand-soft">
                {progress.failed} failed
              </span>
            )}
            {progress.skipped > 0 && (
              <span className="rounded-md border border-line bg-app px-1.5 py-0.5 font-mono text-[10px] text-ink-3">
                {progress.skipped} skipped
              </span>
            )}
            <IconButton
              label="Restart the whole queue"
              onClick={() => setConfirmRestart(true)}
              disabled={!hasQuestions || running || automatic}
              className={cn('border border-line')}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        </div>
      </footer>

      <Modal
        open={confirmInterrupted}
        onClose={() => setConfirmInterrupted(false)}
        title="Reset interrupted questions?"
        description="First check ChatGPT. If a question already received an answer, mark it answered or deselect it instead of resetting it. Clear any unsent draft. Only reset questions you want to retry."
        footer={
          <>
            <Button size="sm" onClick={() => setConfirmInterrupted(false)}>Cancel</Button>
            <Button size="sm" variant="primary" onClick={() => {
              setConfirmInterrupted(false)
              resetInterruptedQuestions()
            }}>Reset to Pending</Button>
          </>
        }
      >
        <p className="text-xs text-ink-2">Completed and skipped questions, notes and your PDF stay unchanged. Nothing will be sent until you start the queue.</p>
      </Modal>

      <Modal
        open={confirmRestart}
        onClose={() => setConfirmRestart(false)}
        title="Restart the queue?"
        description="Every question goes back to Pending and stored answer notes are cleared so the paper can be worked through again in order."
        footer={
          <>
            <Button size="sm" onClick={() => setConfirmRestart(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setConfirmRestart(false)
                restartQueue()
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restart queue
            </Button>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-ink-2">
          {progress.completed} completed {progress.completed === 1 ? 'question' : 'questions'} will be marked pending again.
          Your extracted questions and document are kept.
        </p>
      </Modal>
    </>
  )
}
