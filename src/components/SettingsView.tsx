import {
  Download,
  Globe,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Type,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { DEFAULT_INSTRUCTIONS, FONT_SCALES } from '../types'
import { Badge, Button, Card, Field, Input, SectionTitle, Select, Textarea, Toggle } from './ui'
import { ExtensionBadge } from './ExtensionStatus'

export function SettingsView() {
  const { state, session, updateSettings, setInstructions, refreshExtension } = useApp()
  const settings = state.settings
  const instructions = session?.instructions ?? DEFAULT_INSTRUCTIONS
  const extension = state.extension

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 pb-10 sm:p-6">
      <SectionTitle
        icon={<Settings className="h-4 w-4" />}
        title="Settings"
        description="Saved automatically."
      />

      <Card
        title="Appearance"
        subtitle="Text size for all readable text."
        action={
          <Button
            size="sm"
            variant="ghost"
            disabled={settings.fontScale === 100}
            onClick={() => updateSettings({ fontScale: 100 })}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to default
          </Button>
        }
      >
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-ink-3">
              <Type className="h-3.5 w-3.5 text-brand-soft" />
              Font size
            </span>
            <div
              role="radiogroup"
              aria-label="Font size"
              className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-line bg-app p-1"
            >
              {FONT_SCALES.map((scale) => {
                const active = settings.fontScale === scale
                return (
                  <button
                    key={scale}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => updateSettings({ fontScale: scale })}
                    className={
                      active
                        ? 'rounded-lg border border-brand/50 bg-brand/15 px-2.5 py-1.5 text-[11px] font-medium text-ink transition-colors'
                        : 'rounded-lg border border-transparent px-2.5 py-1.5 text-[11px] text-ink-3 transition-colors hover:bg-elevated hover:text-ink'
                    }
                  >
                    {scale}%
                    {scale === 100 && (
                      <span className="ml-1 text-[9px] text-ink-3">Default</span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-app/50 px-3.5 py-3">
            <p className="text-[10px] uppercase tracking-wider text-ink-3">Preview</p>
            <p className="mt-1.5 text-[13px] leading-relaxed break-words text-ink">
              Explain the difference between a process and a thread.
            </p>
            <p className="mt-1 text-[11px] leading-relaxed break-words text-brand-soft/90">
              Prompt: Answer as a 5-mark question. Use simple English.
            </p>
            <p className="mt-1 text-[10px] text-ink-3">
              Labels, buttons and navigation use the same size.
            </p>
          </div>
        </div>
      </Card>

      <Card
        title="Answer instructions"
        subtitle="Inserted with every question sent to ChatGPT from this session."
        action={
          <Button size="sm" variant="ghost" onClick={() => setInstructions(DEFAULT_INSTRUCTIONS)}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
        }
      >
        <div className="space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Answer language" htmlFor="language">
              <Input
                id="language"
                list="language-options"
                value={instructions.language}
                onChange={(event) => setInstructions({ language: event.target.value })}
                placeholder="English"
              />
              <datalist id="language-options">
                <option value="English" />
                <option value="Bengali" />
                <option value="Hindi" />
                <option value="Urdu" />
                <option value="English with Bengali terms" />
              </datalist>
            </Field>

            <Field label="Length" htmlFor="length">
              <Select
                id="length"
                value={instructions.length}
                onChange={(event) =>
                  setInstructions({ length: event.target.value as typeof instructions.length })
                }
              >
                <option value="short">Short — to the point</option>
                <option value="medium">Medium — balanced</option>
                <option value="detailed">Detailed — full coverage</option>
              </Select>
            </Field>

            <Field label="Academic level" htmlFor="level">
              <Select
                id="level"
                value={instructions.level}
                onChange={(event) =>
                  setInstructions({ level: event.target.value as typeof instructions.level })
                }
              >
                <option value="school">School</option>
                <option value="undergraduate">Undergraduate</option>
                <option value="postgraduate">Postgraduate</option>
                <option value="professional">Professional</option>
              </Select>
            </Field>
          </div>

          <div className="grid gap-x-6 sm:grid-cols-2">
            <Toggle
              id="exam"
              checked={instructions.examOriented}
              onChange={(value) => setInstructions({ examOriented: value })}
              label="Examination-oriented"
              description="Direct opening line, then the key points an examiner expects."
            />
            <Toggle
              id="marks"
              checked={instructions.marksBased}
              onChange={(value) => setInstructions({ marksBased: value })}
              label="Follow marks"
              description="Answer length scales with the marks assigned to the question."
            />
            <Toggle
              id="diagrams"
              checked={instructions.includeDiagrams}
              onChange={(value) => setInstructions({ includeDiagrams: value })}
              label="Diagrams & tables"
              description="Allow text diagrams and comparison tables where useful."
            />
            <Toggle
              id="examples"
              checked={instructions.includeExamples}
              onChange={(value) => setInstructions({ includeExamples: value })}
              label="Examples"
              description="Include a concrete example where it helps."
            />
          </div>

          <Field
            label="Custom instructions"
            htmlFor="custom"
            hint="Per-question instructions can still be added in the answer panel."
          >
            <Textarea
              id="custom"
              rows={5}
              value={instructions.custom}
              onChange={(event) => setInstructions({ custom: event.target.value })}
            />
          </Field>
        </div>
      </Card>

      <Card
        title="StudyFlow extension"
        subtitle="One extension for ThoughtFlow and QuestionFlow. It inserts each question into your open ChatGPT tab."
        action={<ExtensionBadge />}
      >
        <div className="space-y-3 p-4">
          <div className="flex items-start gap-2.5">
            <img
              src={`${import.meta.env.BASE_URL}studyflow-logo.svg`}
              alt=""
              className="mt-0.5 h-4 w-4 flex-none rounded"
            />
            <div className="text-[11px] leading-relaxed text-ink-2">
              {extension.connection === 'connected' ? (
                <>
                  <p className="font-medium text-ink">StudyFlow connected</p>
                  <p className="mt-0.5 text-ink-3">
                    {extension.chatGptOpen
                      ? `ChatGPT tab detected${extension.chatGptTitle ? ` — ${extension.chatGptTitle}` : ''}.`
                      : 'Open chatgpt.com in a tab before pressing Start.'}
                    {extension.version ? ` Extension version ${extension.version}.` : ''}
                  </p>
                </>
              ) : extension.connection === 'missing' ? (
                <>
                  <p className="font-medium text-ink">StudyFlow extension not installed</p>
                  <p className="mt-0.5 text-ink-3">
                    Download StudyFlow.zip, extract it, and load the <code className="font-mono">StudyFlow</code> folder
                    once. Then reload this page. The queue needs it to reach ChatGPT.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-medium text-ink">Checking the connection…</p>
                  <p className="mt-0.5 text-ink-3">
                    Keep the extension enabled and reload the page if this stays here.
                  </p>
                </>
              )}
            </div>
            <Button
              size="sm"
              variant="secondary"
              className="ml-auto flex-none"
              onClick={() => void refreshExtension()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Check
            </Button>
          </div>

          <div className="rounded-xl border border-line bg-app/40 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink-2">
                <Globe className="h-3.5 w-3.5 text-brand-soft" />
                Install StudyFlow once
              </p>
              <a
                href={`${import.meta.env.BASE_URL}StudyFlow.zip`}
                download="StudyFlow.zip"
                className="inline-flex items-center gap-1 rounded-lg border border-brand/40 bg-brand/15 px-2 py-1 text-[10px] font-medium text-brand-soft hover:bg-brand/25"
              >
                <Download className="h-3 w-3" />
                StudyFlow.zip
              </a>
            </div>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[10px] leading-relaxed text-ink-3">
              <li>Download StudyFlow.zip and extract it. The same ZIP is also on the ThoughtFlow website.</li>
              <li>Chrome: open <code className="font-mono">chrome://extensions</code>, enable Developer mode, choose Load unpacked and select the extracted <code className="font-mono">StudyFlow</code> folder.</li>
              <li>Firefox: open <code className="font-mono">about:debugging</code> → This Firefox → Load Temporary Add-on, then select <code className="font-mono">StudyFlow/manifest.firefox.json</code>.</li>
              <li>Reload this page and keep a chatgpt.com tab open.</li>
            </ol>
          </div>

          <p className="text-[10px] leading-relaxed text-ink-3">
            The extension only writes the current question into the ChatGPT composer. It reads the reply
            only when “Save answers to ThoughtFlow” is on. It never sends messages for you and never
            touches your account or tokens.
          </p>
        </div>
      </Card>

      <Card
        title="Save answers to ThoughtFlow"
        subtitle="Automatic chapter-wise notes through the StudyFlow extension."
      >
        <div className="space-y-3 p-4">
          <Toggle
            id="notes-thoughtflow"
            checked={settings.notesToThoughtFlow}
            onChange={(value) => updateSettings({ notesToThoughtFlow: value })}
            label="Save each completed answer in a ThoughtFlow chapter note"
            description="When off, QuestionFlow never reads reply text. When on, keep ThoughtFlow open with a board: each chapter gets one note, and every answer of that chapter is appended inside it in question order."
          />
          <p className="text-[10px] leading-relaxed text-ink-3">
            The next question is sent only after the answer is saved in its chapter note. If the note
            cannot be saved, the queue pauses so you can check ThoughtFlow and retry. A note you edit by
            hand is never rebuilt; new answers are appended at the end.
          </p>
        </div>
      </Card>

      <Card
        title="Automatic queue"
        subtitle="How Auto Start handles a ChatGPT conversation that reached its length limit."
      >
        <div className="space-y-3 p-4">
          <Toggle
            id="auto-rollover"
            checked={settings.autoRollover}
            onChange={(value) => updateSettings({ autoRollover: value })}
            label="Start a new chat when the conversation is full"
            description="Only when ChatGPT says the conversation reached its length limit and offers New Chat. QuestionFlow checks the last prompt first and asks you when its outcome is unknown. Usage limits and rate limits always pause the queue."
          />
          <p className="text-[10px] leading-relaxed text-ink-3">
            Completed answers, notes, selected questions and queue progress stay in this session.
            One Auto Start click covers the new chat of the same run.
          </p>
          <p className="text-[10px] leading-relaxed text-ink-3">
            If ChatGPT asks which response you prefer, the queue pauses. QuestionFlow does not
            select a reply or send preference feedback. Questions flagged for review are always
            held out of Auto Start until you clear the warning.
          </p>
        </div>
      </Card>

      <Card title="Extraction" subtitle="Language for scanned pages.">
        <div className="space-y-4 p-4">
          <Field
            label="OCR language"
            htmlFor="ocr"
            hint="Used for scanned PDFs. Language data downloads once, then runs offline in the browser."
          >
            <Select
              id="ocr"
              value={settings.ocrLang}
              onChange={(event) => updateSettings({ ocrLang: event.target.value })}
            >
              <option value="eng">English</option>
              <option value="eng+ben">English + Bengali</option>
              <option value="ben">Bengali</option>
              <option value="hin">Hindi</option>
              <option value="ara">Arabic</option>
              <option value="spa">Spanish</option>
              <option value="fra">French</option>
            </Select>
          </Field>
        </div>
      </Card>

      <Card title="Privacy & storage">
        <div className="space-y-3 p-4">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 flex-none text-emerald-400" />
            <p className="text-[11px] leading-relaxed text-ink-2">
              Documents are parsed in this browser with pdf.js, mammoth and Tesseract OCR. Sessions,
              questions and notes are stored in IndexedDB on this device. Nothing is uploaded to a
              QuestionFlow server: when you press Start, the extension writes one question into the
              ChatGPT tab you already have open.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-3">
            <Badge tone="neutral">{state.sessions.length} sessions stored</Badge>
            <Badge tone="neutral">
              {state.sessions.reduce((sum, s) => sum + s.questions.length, 0)} questions
            </Badge>
            <Badge tone="neutral">
              {state.sessions.reduce(
                (sum, s) => sum + s.questions.filter((q) => q.status === 'completed').length,
                0,
              )}{' '}
              completed
            </Badge>
          </div>
          <p className="text-[10px] text-ink-3">
            Scanned pages use OCR. Diagrams are kept as page text, not as images.
          </p>
        </div>
      </Card>
    </div>
  )
}
