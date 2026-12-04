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
  Sparkles,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { Badge, Button, Card, ProgressBar, SectionTitle, Textarea } from './ui'
import { DocumentPreview } from './DocumentPreview'
import { cn, formatBytes, formatDate } from '../lib/utils'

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
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 pb-10 sm:p-6">
      <SectionTitle
        icon={<FileUp className="h-4 w-4" />}
        title="Upload a document"
        description="QuestionFlow reads your paper, strips out the existing answers and keeps the original questions — numbering, marks and order intact."
        action={
          doc ? (
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={() => setPreviewOpen(true)}>
                <Eye className="h-3.5 w-3.5" />
                Preview source
              </Button>
              <Button size="sm" variant="soft" onClick={() => setView('questions')}>
                {session?.questions.length ?? 0} questions
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : undefined
        }
      />

      <div
        onDragOver={(event) => {
          event.preventDefault()
          if (!busy) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'relative flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-12 text-center transition-all duration-200',
          dragging
            ? 'border-brand bg-brand/10'
            : 'border-line bg-surface/60 hover:border-brand/45 hover:bg-surface',
          busy && 'pointer-events-none opacity-70',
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
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/25 bg-brand/10">
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin text-brand-soft" />
          ) : (
            <FileUp className="h-5 w-5 text-brand-soft" />
          )}
        </div>

        {busy && parse ? (
          <div className="w-full max-w-md space-y-3 animate-fade-in">
            <p className="truncate text-sm font-medium text-ink">{parse.fileName}</p>
            <p className="text-[11px] text-ink-3">{parse.progress?.message ?? 'Working…'}</p>
            <ProgressBar
              value={
                parse.progress && parse.progress.total > 0
                  ? (parse.progress.page / parse.progress.total) * 100
                  : 30
              }
              label="Document processing progress"
            />
            <p className="font-mono text-[10px] text-ink-3">
              {parse.progress?.stage === 'ocr' ? 'OCR' : 'EXTRACT'} ·{' '}
              {parse.progress?.page ?? 0}/{parse.progress?.total ?? 0}
            </p>
          </div>
        ) : (
          <>
            <p className="text-sm font-medium text-ink">
              {dragging ? 'Drop to extract questions' : 'Drop your question paper here'}
            </p>
            <p className="mt-1 text-[11px] text-ink-3">
              or{' '}
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="font-medium text-brand-soft underline-offset-2 hover:underline"
              >
                browse files
              </button>{' '}
              from your computer
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
              {['PDF', 'DOCX', 'TXT', 'Scanned PDF'].map((tag) => (
                <span
                  key={tag}
                  className="rounded-md border border-line bg-app/60 px-1.5 py-0.5 text-[10px] text-ink-3"
                >
                  {tag}
                </span>
              ))}
            </div>
            <p className="mt-3 text-[10px] text-ink-3">Up to 80 MB · processed on this device</p>
          </>
        )}
      </div>

      {doc && (
        <Card
          title="Current document"
          subtitle={`Added ${formatDate(doc.addedAt)}`}
          action={
            <div className="flex items-center gap-1.5">
              <Button size="sm" onClick={() => setPreviewOpen(true)}>
                <Eye className="h-3.5 w-3.5" />
                Preview
              </Button>
              <Button size="sm" variant="ghost" onClick={reExtract} title="Run extraction again on the stored text">
                <RefreshCw className="h-3.5 w-3.5" />
                Re-extract
              </Button>
            </div>
          }
        >
          <div className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 text-brand-soft" />
              <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{doc.name}</p>
              <Badge tone="neutral">{doc.kind.toUpperCase()}</Badge>
              {doc.pages ? <Badge tone="neutral">{doc.pages} pages</Badge> : null}
              {doc.usedOcr && (
                <Badge tone="amber">
                  <ScanText className="h-3 w-3" /> OCR
                </Badge>
              )}
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: 'File size', value: formatBytes(doc.size) },
                { label: 'Questions found', value: `${session?.questions.length ?? 0}` },
                { label: 'Selected', value: `${progress.total}` },
                { label: 'Answered', value: `${progress.completed}` },
              ].map((item) => (
                <div key={item.label} className="rounded-xl border border-line bg-app/40 px-3 py-2">
                  <dt className="text-[10px] uppercase tracking-wider text-ink-3">{item.label}</dt>
                  <dd className="mt-0.5 font-mono text-sm text-ink">{item.value}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => setView('questions')}>
                Review extracted questions
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setView('queue')}>
                Go to queue
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card
        title="Paste text instead"
        subtitle="Paste a question paper, question bank or notes — answers will still be stripped out."
        action={
          <Button size="sm" variant="ghost" onClick={() => setPasteOpen((value) => !value)}>
            <ClipboardPaste className="h-3.5 w-3.5" />
            {pasteOpen ? 'Hide' : 'Open'}
          </Button>
        }
      >
        {pasteOpen && (
          <div className="space-y-3 p-4 animate-fade-in">
            <Textarea
              rows={8}
              value={paste}
              onChange={(event) => setPaste(event.target.value)}
              placeholder={`Q1. What is Cloud Computing?\nAnswer: Cloud computing is …\n\nQ2. Explain the NIST Cloud Computing Model.\nAnswer: …`}
              aria-label="Pasted document text"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] text-ink-3">
                {paste.trim() ? `${paste.trim().split(/\s+/).length} words` : 'Nothing pasted yet'}
              </p>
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
                <Sparkles className="h-3.5 w-3.5" />
                Extract questions
              </Button>
            </div>
          </div>
        )}
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          {
            icon: <ScanText className="h-4 w-4" />,
            title: 'Structure aware',
            text: 'Numbered, lettered, roman and Bengali papers are recognised, including multi-part questions.',
          },
          {
            icon: <ShieldCheck className="h-4 w-4" />,
            title: 'Private by default',
            text: 'Parsing, OCR and storage happen in your browser. Only the question you start reaches ChatGPT, through the extension.',
          },
          {
            icon: <Sparkles className="h-4 w-4" />,
            title: 'Answers removed',
            text: 'Answer blocks, keys, marking schemes and page furniture are discarded before review.',
          },
        ].map((item) => (
          <div key={item.title} className="rounded-xl border border-line bg-surface/50 p-3.5">
            <div className="mb-2 flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-app/60 text-brand-soft">
              {item.icon}
            </div>
            <p className="text-xs font-medium text-ink">{item.title}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-3">{item.text}</p>
          </div>
        ))}
      </div>

      <DocumentPreview open={previewOpen} onClose={() => setPreviewOpen(false)} />
    </div>
  )
}
