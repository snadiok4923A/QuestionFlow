import {
  Camera,
  Globe,
  Moon,
  Palette,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sun,
  Wand2,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { DEFAULT_INSTRUCTIONS } from '../types'
import { Badge, Button, Card, Field, Input, SectionTitle, Select, Textarea, Toggle } from './ui'
import { ExtensionBadge } from './ExtensionStatus'
import { cn } from '../lib/utils'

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
        description="Answer instructions, extension connection, appearance and local storage. Changes are saved automatically."
      />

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
        title="ChatGPT companion extension"
        subtitle="Inserts each question into your open ChatGPT tab — nothing else is read or sent."
        action={<ExtensionBadge />}
      >
        <div className="space-y-3 p-4">
          <div className="flex items-start gap-2.5">
            <PlugZap className="mt-0.5 h-4 w-4 flex-none text-brand-soft" />
            <div className="text-[11px] leading-relaxed text-ink-2">
              {extension.connection === 'connected' ? (
                <>
                  <p className="font-medium text-ink">Extension connected</p>
                  <p className="mt-0.5 text-ink-3">
                    {extension.chatGptOpen
                      ? `ChatGPT tab detected${extension.chatGptTitle ? ` — ${extension.chatGptTitle}` : ''}.`
                      : 'Open chatgpt.com in a tab before pressing Start.'}
                    {extension.version ? ` Extension version ${extension.version}.` : ''}
                  </p>
                </>
              ) : extension.connection === 'missing' ? (
                <>
                  <p className="font-medium text-ink">Extension not installed</p>
                  <p className="mt-0.5 text-ink-3">
                    Load the <code className="font-mono">extension/</code> folder once, then reload this
                    page. The queue needs it to reach ChatGPT.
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
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink-2">
              <Globe className="h-3.5 w-3.5 text-brand-soft" />
              Install for development
            </p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[10px] leading-relaxed text-ink-3">
              <li>Chrome: open <code className="font-mono">chrome://extensions</code>, enable Developer mode, choose Load unpacked and select the <code className="font-mono">extension</code> folder.</li>
              <li>Firefox: open <code className="font-mono">about:debugging</code> → This Firefox → Load Temporary Add-on, then select <code className="font-mono">extension/manifest.firefox.json</code>.</li>
              <li>Reload this page and keep a chatgpt.com tab open.</li>
            </ol>
          </div>

          <p className="text-[10px] leading-relaxed text-ink-3">
            The extension only writes the current question into the ChatGPT composer. It never reads
            replies, never sends messages for you, and never touches your account or tokens.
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

      <Card title="Appearance & extraction" subtitle="How QuestionFlow looks and reads scanned pages.">
        <div className="space-y-4 p-4">
          <Field label="Theme">
            <div className="flex gap-1.5">
              {(
                [
                  { id: 'dark', label: 'Dark', icon: <Moon className="h-3.5 w-3.5" /> },
                  { id: 'light', label: 'Light', icon: <Sun className="h-3.5 w-3.5" /> },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => updateSettings({ theme: option.id })}
                  className={cn(
                    'flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs transition-colors',
                    settings.theme === option.id
                      ? 'border-brand/50 bg-brand/10 text-ink'
                      : 'border-line bg-app/50 text-ink-3 hover:text-ink',
                  )}
                >
                  {option.icon}
                  {option.label}
                </button>
              ))}
            </div>
          </Field>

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
          <p className="flex items-center gap-1.5 text-[10px] text-ink-3">
            <Camera className="h-3 w-3" />
            Scanned pages use OCR; diagrams are kept as words on the page, not as images.
            <Palette className="ml-2 hidden h-3 w-3" />
            <Wand2 className="hidden h-3 w-3" />
          </p>
        </div>
      </Card>
    </div>
  )
}
