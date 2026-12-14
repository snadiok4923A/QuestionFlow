import { useEffect, useState } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { ANSWER_FORMATS, type AnswerFormat } from '../../types'
import { Button, Chip, Modal, Textarea } from '../ui'
import { cn } from '../../lib/utils'

/** Small chip row of answer-format presets, shared by questions and groups. */
export function FormatPicker({
  value,
  onChange,
  className,
}: {
  value?: AnswerFormat
  onChange: (value?: AnswerFormat) => void
  className?: string
}) {
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)}>
      {ANSWER_FORMATS.map((format) => (
        <Chip
          key={format.id}
          active={value === format.id}
          title={format.instruction}
          onClick={() => onChange(value === format.id ? undefined : format.id)}
        >
          {format.label}
        </Chip>
      ))}
    </div>
  )
}

/**
 * One editor for a question prompt, a group prompt or a bulk prompt. The format
 * preset is saved with it, so the answer keeps the shape the user picked.
 */
export function PromptEditor({
  open,
  onClose,
  title,
  description,
  initialPrompt,
  initialFormat,
  placeholder,
  onSave,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  initialPrompt?: string
  initialFormat?: AnswerFormat
  placeholder?: string
  onSave: (prompt: string, format?: AnswerFormat) => void
}) {
  const [draft, setDraft] = useState(initialPrompt ?? '')
  const [format, setFormat] = useState<AnswerFormat | undefined>(initialFormat)

  useEffect(() => {
    if (!open) return
    setDraft(initialPrompt ?? '')
    setFormat(initialFormat)
  }, [open, initialPrompt, initialFormat])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      width="max-w-xl"
      footer={
        <>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDraft('')
              setFormat(undefined)
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Clear
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              onSave(draft.trim(), format)
              onClose()
            }}
          >
            <Check className="h-3.5 w-3.5" />
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Textarea
          autoFocus
          rows={4}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={placeholder ?? 'Answer as a 5-mark question. Use simple English.'}
          aria-label="Custom prompt"
        />
        <div>
          <p className="mb-2 text-[11px] font-medium text-ink-3">Answer format</p>
          <FormatPicker value={format} onChange={setFormat} />
        </div>
      </div>
    </Modal>
  )
}
