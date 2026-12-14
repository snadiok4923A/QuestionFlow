import { useRef, useState, type DragEvent } from 'react'
import {
  ArrowRight,
  ClipboardPaste,
  Eye,
  FileText,
  FileUp,
  Loader2,
  RefreshCw,
  ScanText,
  ShieldCheck,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { Badge, Button, Modal, ProgressBar, Textarea } from './ui'
import { DocumentPreview } from './DocumentPreview'
import { cn, formatBytes } from '../lib/utils'

const ACCEPT = '.pdf,.docx,.txt,.md,application/pdf,text/plain'

export function UploadView() {
  const { state, session, setView, importDocument, importText, reExtract, progress } = useApp()
  const [dragging, setDragging] = useState(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [paste, setPaste] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const busy = Boolean(state.parse)
  const parse = state.parse
  const doc = session?.doc
  const questionCount = session?.questions.length ?? 0

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0]
    if (file) void importDocument(file)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    if (busy) return
    handleFiles(event.dataTransfer.files)
  }

  return (
    <div className="relative mx-auto flex w-full max-w-2xl flex-col gap-4 p-4 pb-24 pt-8 sm:p-6 sm:pt-14">
      <div className="qf-ambient pointer-events-none absolute inset-x-0 -top-24 -z-10 h-72 opacity-70" />

      <div>
        <p className="text-[10px] uppercase tracking-[0.2em] text-brand-soft/80">QuestionFlow</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          Turn a paper into answered questions.
        </h1>
        <p className="mt-2 max-w-md text-[12px] leading-relaxed text-ink-3">
          Upload a PDF, DOCX or text file. Questions are extracted, answers removed, and each one is
          sent to ChatGPT in order.
        </p>
      </div>

      <div
        onDragOver={(event) => {
          event.preventDefault()
          if (!busy) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'relative flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition-all duration-200',
          dragging
            ? 'border-brand bg-brand/10 qf-glow'
            : 'border-line bg-surface hover:border-brand/40',
          busy && 'pointer-events-none opacity-80',
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          aria-label="Upload a document"
          className="sr-only"
          onChange={(event) => {
            handleFiles(event.target.files)
            event.target.value = ''
          }}
        />

        {busy && parse ? (
          <div className="w-full max-w-sm space-y-3 animate-fade-in">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-brand-soft" />
            <p className="truncate text-sm font-medium text-ink">{parse.fileName}</p>
            <ProgressBar
              value={
                parse.progress && parse.progress.total > 0
                  ? (parse.progress.page / parse.progress.total) * 100
                  : 30
              }
              label="Document processing progress"
            />
            <p className="text-[10px] text-ink-3">
              {parse.progress?.message ?? 'Working…'}
              {parse.progress?.total ? ` · ${parse.progress.page}/${parse.progress.total}` : ''}
            </p>
          </div>
        ) : (
          <>
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/30 bg-brand/12 text-brand-soft shadow-[0_16px_40px_-22px_rgba(196,39,89,1)]">
              <FileUp className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-ink">Drop a file, or browse</p>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="mt-3 rounded-xl bg-brand px-4 py-2 text-[11px] font-semibold text-white transition-colors hover:bg-brand-2"
            >
              Choose file
            </button>
            <p className="mt-3 text-[10px] text-ink-3">PDF · DOCX · TXT · up to 80 MB</p>
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setPasteOpen(true)}
          className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-left transition-colors hover:border-brand/35"
        >
          <ClipboardPaste className="h-4 w-4 flex-none text-brand-soft" />
          <span className="min-w-0">
            <span className="block text-[11px] font-medium text-ink">Paste text</span>
            <span className="block text-[10px] text-ink-3">From any source</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => doc && setPreviewOpen(true)}
          disabled={!doc}
          className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-left transition-colors hover:border-brand/35 disabled:opacity-40"
        >
          <Eye className="h-4 w-4 flex-none text-brand-soft" />
          <span className="min-w-0">
            <span className="block text-[11px] font-medium text-ink">Preview source</span>
            <span className="block text-[10px] text-ink-3">Pages and text</span>
          </span>
        </button>
      </div>

      {doc && (
        <section className="rounded-2xl border border-line bg-surface p-3.5">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 flex-none text-brand-soft" />
            <p className="min-w-0 flex-1 truncate text-xs font-medium text-ink" title={doc.name}>
              {doc.name}
            </p>
            <Badge tone="neutral">{doc.kind.toUpperCase()}</Badge>
            {doc.pages ? <Badge tone="neutral">{doc.pages}p</Badge> : null}
            {doc.usedOcr && (
              <Badge tone="amber">
                <ScanText className="h-3 w-3" /> OCR
              </Badge>
            )}
          </div>

          <dl className="mt-3 grid grid-cols-3 gap-2">
            {[
              { label: 'Questions', value: `${questionCount}` },
              { label: 'Selected', value: `${progress.total}` },
              { label: 'Answered', value: `${progress.completed}` },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-line bg-app px-2.5 py-2">
                <dt className="text-[10px] text-ink-3">{item.label}</dt>
                <dd className="mt-0.5 font-mono text-sm text-ink">{item.value}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="primary" onClick={() => setView('questions')}>
              Review questions
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setView('queue')}>
              Open run
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={reExtract}
              loading={state.extracting}
              title="Extract again from the stored text"
              className="ml-auto"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Re-extract
            </Button>
          </div>
          <p className="mt-2 text-[10px] text-ink-3">
            {formatBytes(doc.size)} · processed on this device
          </p>
        </section>
      )}

      <p className="flex items-center justify-center gap-1.5 text-[10px] text-ink-3">
        <ShieldCheck className="h-3 w-3" />
        Files stay in your browser. Only the active question reaches ChatGPT.
      </p>

      <Modal
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        title="Paste text"
        description="Answers in the pasted text are removed."
        width="max-w-xl"
        footer={
          <>
            <Button size="sm" onClick={() => setPasteOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!paste.trim()}
              onClick={async () => {
                await importText(paste)
                setPaste('')
                setPasteOpen(false)
              }}
            >
              Extract
            </Button>
          </>
        }
      >
        <Textarea
          autoFocus
          rows={9}
          value={paste}
          onChange={(event) => setPaste(event.target.value)}
          placeholder={'Q1. What is cloud computing?\nAnswer: …'}
          aria-label="Pasted document text"
        />
      </Modal>

      <DocumentPreview open={previewOpen} onClose={() => setPreviewOpen(false)} />
    </div>
  )
}
