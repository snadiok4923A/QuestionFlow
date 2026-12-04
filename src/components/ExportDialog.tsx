import { useEffect, useMemo, useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { useApp } from '../store/AppStore'
import {
  buildDocx,
  buildJson,
  buildMarkdown,
  buildPdf,
  buildPlainText,
  type ExportFormat,
} from '../lib/export/exporter'
import { downloadBlob, safeFilename } from '../lib/utils'
import { Button, Field, Input, Modal, Toggle } from './ui'
import { cn } from '../lib/utils'

const FORMATS: Array<{ id: ExportFormat; label: string; hint: string }> = [
  { id: 'pdf', label: 'PDF', hint: 'Print-ready sheet' },
  { id: 'docx', label: 'DOCX', hint: 'Editable Word file' },
  { id: 'md', label: 'Markdown', hint: 'Portable text' },
  { id: 'txt', label: 'TXT', hint: 'Plain text' },
  { id: 'json', label: 'JSON', hint: 'Structured data' },
]

type Scope = 'all' | 'selected' | 'answered'

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session, toast } = useApp()
  const [format, setFormat] = useState<ExportFormat>('pdf')
  const [scope, setScope] = useState<Scope>('all')
  const [includeAnswers, setIncludeAnswers] = useState(true)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || !session) return
    setTitle(session.doc?.name.replace(/\.[a-z0-9]+$/i, '') || session.name)
  }, [open, session])

  const questions = useMemo(() => {
    if (!session) return []
    if (scope === 'selected') return session.questions.filter((q) => q.selected)
    if (scope === 'answered') return session.questions.filter((q) => q.answer.trim())
    return session.questions
  }, [session, scope])

  const run = async () => {
    if (!session || questions.length === 0) return
    setBusy(true)
    const payload = {
      title: title.trim() || session.name,
      source: session.doc?.name,
      includeAnswers,
      createdAt: new Date().toISOString(),
      questions,
    }
    try {
      const base = safeFilename(payload.title, '')
      let blob: Blob
      let filename: string
      switch (format) {
        case 'pdf':
          blob = await buildPdf(payload)
          filename = `${base}pdf`
          break
        case 'docx':
          blob = await buildDocx(payload)
          filename = `${base}docx`
          break
        case 'md':
          blob = new Blob([buildMarkdown(payload)], { type: 'text/markdown;charset=utf-8' })
          filename = `${base}md`
          break
        case 'txt':
          blob = new Blob([buildPlainText(payload)], { type: 'text/plain;charset=utf-8' })
          filename = `${base}txt`
          break
        default:
          blob = new Blob([buildJson(payload)], { type: 'application/json;charset=utf-8' })
          filename = `${base}json`
      }
      downloadBlob(blob, filename)
      toast('success', `Exported ${questions.length} questions to ${format.toUpperCase()}.`)
      onClose()
    } catch (error) {
      toast('error', (error as Error).message || 'The export failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Export questions"
      description="Choose what to include and how the document should be formatted."
      width="max-w-xl"
      footer={
        <>
          <Button size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={run}
            loading={busy}
            disabled={questions.length === 0}
          >
            <Download className="h-3.5 w-3.5" />
            Export {questions.length} questions
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Document title" htmlFor="export-title">
          <Input
            id="export-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Cloud Computing — Model Answers"
          />
        </Field>

        <Field label="Questions to include">
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'all', label: 'All', count: session?.questions.length ?? 0 },
                { id: 'selected', label: 'Selected', count: session?.questions.filter((q) => q.selected).length ?? 0 },
                { id: 'answered', label: 'Answered', count: session?.questions.filter((q) => q.answer.trim()).length ?? 0 },
              ] as Array<{ id: Scope; label: string; count: number }>
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setScope(option.id)}
                className={cn(
                  'rounded-xl border px-2.5 py-2 text-left transition-colors',
                  scope === option.id
                    ? 'border-brand/50 bg-brand/10'
                    : 'border-line bg-app/50 hover:border-brand/30',
                )}
              >
                <span className="block text-[11px] font-medium text-ink">{option.label}</span>
                <span className="font-mono text-[10px] text-ink-3">{option.count}</span>
              </button>
            ))}
          </div>
        </Field>

        <Field label="Format">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            {FORMATS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFormat(item.id)}
                className={cn(
                  'rounded-xl border px-2 py-2.5 text-center transition-colors',
                  format === item.id
                    ? 'border-brand/50 bg-brand/10 text-ink'
                    : 'border-line bg-app/50 text-ink-2 hover:border-brand/30',
                )}
              >
                <FileText className="mx-auto mb-1 h-3.5 w-3.5" />
                <span className="block text-[11px] font-medium">{item.label}</span>
                <span className="block text-[9px] text-ink-3">{item.hint}</span>
              </button>
            ))}
          </div>
        </Field>

        <div className="rounded-xl border border-line bg-app/40 px-3 py-1">
          <Toggle
            id="export-answers"
            checked={includeAnswers}
            onChange={setIncludeAnswers}
            label="Include generated answers"
            description="When off, only the extracted questions are exported."
          />
        </div>

        {includeAnswers && (session?.questions.filter((q) => q.answer.trim()).length ?? 0) === 0 && (
          <p className="text-[11px] text-amber-300">
            No answers have been generated yet — the export will show an empty answer note.
          </p>
        )}
      </div>
    </Modal>
  )
}
