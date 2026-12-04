import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronLeft,
  Copy,
  ExternalLink,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  RefreshCw,
  Send,
  Wand2,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { buildQuestionPrompt } from '../lib/prompt'
import { focusChatGpt } from '../lib/extension/bridge'
import { renderMarkdown } from '../lib/markdown'
import { cn, copyText } from '../lib/utils'
import { Badge, Button, CopyButton, IconButton, StatusBadge, Textarea } from './ui'
import { ExtensionBadge, ExtensionNotice } from './ExtensionStatus'

const WIDTH_KEY = 'questionflow.panelWidth'

export function AnswerPanel() {
  const {
    state,
    session,
    queue,
    activeQuestion,
    setView,
    setActiveQuestion,
    setAnswer,
    completeAndNext,
    fillCurrent,
    retryQuestion,
    updateQuestion,
    nextQuestion,
  } = useApp()

  const [width, setWidth] = useState(() => {
    const stored = Number(localStorage.getItem(WIDTH_KEY))
    return Number.isFinite(stored) && stored >= 320 ? stored : 400
  })
  const [collapsed, setCollapsed] = useState(false)
  const [editingAnswer, setEditingAnswer] = useState(false)
  const [draft, setDraft] = useState('')
  const [showInstructions, setShowInstructions] = useState(false)
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null)

  const question = activeQuestion
  const index = question ? queue.findIndex((q) => q.id === question.id) : -1
  const extension = state.extension
  const connected = extension.connection === 'connected'
  const waiting = question?.status === 'processing'

  useEffect(() => {
    localStorage.setItem(WIDTH_KEY, String(width))
  }, [width])

  useEffect(() => {
    setEditingAnswer(false)
    setCopiedPrompt(false)
  }, [question?.id])

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      dragState.current = { startX: event.clientX, startWidth: width }
      const onMove = (moveEvent: PointerEvent) => {
        if (!dragState.current) return
        const delta = dragState.current.startX - moveEvent.clientX
        setWidth(Math.min(640, Math.max(320, dragState.current.startWidth + delta)))
      }
      const onUp = () => {
        dragState.current = null
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [width],
  )

  if (!session || session.questions.length === 0) return null

  if (collapsed) {
    return (
      <aside className="hidden flex-none items-start justify-center border-l border-line bg-surface pt-3 lg:flex lg:w-11">
        <IconButton label="Open answer panel" onClick={() => setCollapsed(false)}>
          <PanelRightOpen className="h-4 w-4 text-brand-soft" />
        </IconButton>
      </aside>
    )
  }

  const copyPrompt = async () => {
    if (!question) return
    const ok = await copyText(buildQuestionPrompt(question, session.instructions))
    setCopiedPrompt(ok)
    setTimeout(() => setCopiedPrompt(false), 2000)
  }

  return (
    <aside
      style={{ ['--panel-width' as string]: `${width}px` }}
      className="relative flex min-h-[18rem] flex-none flex-col border-t border-line bg-surface lg:min-h-0 lg:w-[var(--panel-width)] lg:border-l lg:border-t-0"
      aria-label="Answer panel"
    >
      <div
        onPointerDown={onPointerDown}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') setWidth((w) => Math.min(640, w + 24))
          if (event.key === 'ArrowRight') setWidth((w) => Math.max(320, w - 24))
        }}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize answer panel"
        tabIndex={0}
        className="absolute inset-y-0 left-0 z-10 hidden w-1.5 -translate-x-1/2 cursor-col-resize rounded-full transition-colors hover:bg-brand/50 focus-visible:bg-brand/50 lg:block"
      />

      <header className="flex flex-none items-center justify-between gap-2 border-b border-line-soft px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Send className="h-3.5 w-3.5 flex-none text-brand-soft" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">
            ChatGPT
          </span>
          {question && <StatusBadge status={question.status} />}
        </div>
        <div className="flex items-center gap-0.5">
          <ExtensionBadge />
          <IconButton
            label="Answer instructions"
            onClick={() => setView('settings')}
            title="Global answer instructions"
          >
            <Wand2 className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton
            label="Collapse answer panel"
            onClick={() => setCollapsed(true)}
            className="hidden lg:inline-flex"
          >
            <PanelRightClose className="h-4 w-4" />
          </IconButton>
        </div>
      </header>

      {!question ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-ink-3">
          Select a question to send it to ChatGPT.
        </div>
      ) : (
        <>
          <div className="flex-none border-b border-line-soft px-3.5 py-3">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span className="rounded-md border border-line bg-app/60 px-1.5 py-0.5 font-mono text-[10px] text-ink-2">
                {question.number ? `Q${question.number}` : `#${index + 1}`}
              </span>
              {index >= 0 && (
                <span className="font-mono text-[10px] text-ink-3">
                  {index + 1} / {queue.length}
                </span>
              )}
              {question.marks !== undefined && <Badge tone="brand">{question.marks} marks</Badge>}
              {session.doc?.pages && question.page !== undefined && (
                <span className="font-mono text-[10px] text-ink-3">p.{question.page}</span>
              )}
            </div>
            <p className="max-h-28 overflow-y-auto text-[13px] leading-relaxed text-ink">
              {question.text}
            </p>
            <div className="mt-2 flex items-center gap-1.5">
              <CopyButton text={question.text} label="Copy question" />
              <Button size="sm" variant="ghost" onClick={() => setShowInstructions((v) => !v)}>
                <Pencil className="h-3 w-3" />
                {showInstructions ? 'Hide' : 'Instructions'}
              </Button>
              <div className="ml-auto flex items-center gap-0.5">
                <IconButton
                  label="Previous question"
                  onClick={() => {
                    const prev = queue[index - 1]
                    if (prev) setActiveQuestion(prev.id)
                  }}
                  disabled={index <= 0}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </IconButton>
                <IconButton
                  label="Next question"
                  onClick={nextQuestion}
                  disabled={index >= queue.length - 1}
                >
                  <ChevronLeft className="h-3.5 w-3.5 rotate-180" />
                </IconButton>
              </div>
            </div>

            {showInstructions && (
              <Textarea
                rows={3}
                value={question.instructions ?? ''}
                onChange={(event) =>
                  updateQuestion(question.id, { instructions: event.target.value })
                }
                placeholder="Extra instructions for this question only…"
                aria-label="Question specific instructions"
                className="mt-2 text-[11px]"
              />
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3">
            {!connected ? (
              <div className="space-y-2.5">
                <ExtensionNotice />
                <p className="text-[10px] leading-relaxed text-ink-3">
                  You can still copy the prompt into ChatGPT manually while the extension is
                  missing.
                </p>
                <Button size="sm" variant="secondary" className="w-full" onClick={copyPrompt}>
                  {copiedPrompt ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedPrompt ? 'Prompt copied' : 'Copy prompt'}
                </Button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="rounded-xl border border-brand/25 bg-brand/[0.07] p-3">
                  <p className="text-[11px] font-medium text-ink">
                    {waiting ? 'Waiting in the ChatGPT composer' : 'Send this question to ChatGPT'}
                  </p>
                  <p className="mt-1 text-[10px] leading-relaxed text-ink-3">
                    The extension inserts the instructions and the question into the open ChatGPT
                    tab. Review it, press Send in ChatGPT, then confirm here to move on.
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <Button size="sm" variant="primary" onClick={fillCurrent}>
                      <Send className="h-3.5 w-3.5" />
                      {waiting ? 'Insert again' : 'Insert into ChatGPT'}
                    </Button>
                    <Button size="sm" onClick={() => void focusChatGpt()}>
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open ChatGPT
                    </Button>
                  </div>
                  {!extension.chatGptOpen && (
                    <p className="mt-2 text-[10px] text-amber-300/80">
                      No ChatGPT tab detected. Open chatgpt.com and keep it in a tab.
                    </p>
                  )}
                </div>

                <ol className="space-y-1 px-1 text-[10px] leading-relaxed text-ink-3">
                  <li>1. Insert the question (or answer it again from the extension popup).</li>
                  <li>2. Let ChatGPT answer it in the same conversation and keep the reply there.</li>
                  <li>3. Press “Mark answered &amp; next” once you are satisfied.</li>
                </ol>

                <Button
                  size="sm"
                  variant="primary"
                  className="w-full"
                  onClick={completeAndNext}
                >
                  <Check className="h-3.5 w-3.5" />
                  Mark answered &amp; next
                </Button>
              </div>
            )}

            <div className="mt-4 border-t border-line-soft pt-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-wider text-ink-3">
                  Answer notes (optional)
                </span>
                {question.answer.trim() && (
                  <span className="font-mono text-[10px] text-ink-3">
                    {question.answer.trim().split(/\s+/).length} words
                  </span>
                )}
              </div>
              {editingAnswer ? (
                <div className="space-y-2">
                  <Textarea
                    autoFocus
                    rows={8}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    aria-label="Edit answer notes"
                    className="font-mono text-[12px]"
                  />
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setAnswer(question.id, draft.trim())
                        setEditingAnswer(false)
                      }}
                    >
                      Save notes
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingAnswer(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : question.answer ? (
                <>
                  <div
                    className="answer-prose"
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(question.answer) }}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    className="mt-2"
                    onClick={() => {
                      setDraft(question.answer)
                      setEditingAnswer(true)
                    }}
                  >
                    <Pencil className="h-3 w-3" />
                    Edit notes
                  </Button>
                </>
              ) : (
                <Textarea
                  rows={4}
                  value={question.answer}
                  onChange={(event) => setAnswer(question.id, event.target.value)}
                  placeholder="Paste the ChatGPT reply here only if you want it stored and exported with this question."
                  aria-label="Answer notes"
                  className={cn('text-[11px] leading-relaxed')}
                />
              )}
            </div>
          </div>

          <footer className="flex flex-none flex-wrap items-center gap-1.5 border-t border-line-soft px-3 py-2">
            <CopyButton text={question.answer} label="Copy notes" />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => retryQuestion(question.id)}
              title="Insert this question again"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
            <Button size="sm" variant="ghost" onClick={copyPrompt} className="ml-auto">
              {copiedPrompt ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              Copy prompt
            </Button>
          </footer>
        </>
      )}
    </aside>
  )
}
