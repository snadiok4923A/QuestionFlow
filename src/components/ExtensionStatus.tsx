import { AlertCircle, Download, Globe, RefreshCw } from 'lucide-react'
import { useApp } from '../store/AppStore'
import { Button } from './ui'
import { cn } from '../lib/utils'

const STUDYFLOW_ZIP = `${import.meta.env.BASE_URL}StudyFlow.zip`

/** Compact connection pill used in the top bar and answer panel. */
export function ExtensionBadge() {
  const { state, refreshExtension } = useApp()
  const info = state.extension
  const connected = info.connection === 'connected'
  const missing = info.connection === 'missing'

  return (
    <button
      type="button"
      onClick={() => void refreshExtension()}
      title="Check the StudyFlow extension connection"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors',
        connected
          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
          : missing
            ? 'border-brand/30 bg-brand/10 text-brand-soft'
            : 'border-amber-500/25 bg-amber-500/10 text-amber-200',
      )}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          connected ? 'bg-emerald-400' : missing ? 'bg-brand-soft' : 'bg-amber-400 animate-pulse',
        )}
      />
      {connected
        ? info.chatGptOpen
          ? 'Connected'
          : 'Open ChatGPT'
        : missing
          ? 'StudyFlow missing'
          : 'Checking…'}
    </button>
  )
}

/** Installation prompt shown when the extension bridge is not present. */
export function ExtensionNotice() {
  const { state, refreshExtension } = useApp()

  return (
    <div className="rounded-xl border border-brand/25 bg-brand/[0.06] p-3">
      <div className="flex items-start gap-2">
        <img
          src={`${import.meta.env.BASE_URL}studyflow-logo.svg`}
          alt=""
          className="mt-0.5 h-4 w-4 flex-none rounded"
        />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium text-ink">StudyFlow extension not installed</p>
          <p className="mt-0.5 text-[10px] leading-relaxed text-ink-3">
            Install StudyFlow once. The same extension works on ThoughtFlow and QuestionFlow. You can
            still copy the prompt by hand while it is missing.
          </p>
          <a
            href={STUDYFLOW_ZIP}
            download="StudyFlow.zip"
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-brand/40 bg-brand/15 px-2.5 py-1.5 text-[10px] font-medium text-brand-soft transition-colors hover:bg-brand/25"
          >
            <Download className="h-3 w-3" />
            Download StudyFlow
          </a>
          <details className="mt-1.5">
            <summary className="cursor-pointer text-[10px] text-brand-soft/90">How to install</summary>
            <ol className="mt-1 space-y-1 pl-3 text-[10px] leading-relaxed text-ink-3">
              <li>Download StudyFlow.zip and extract it.</li>
              <li>Chrome: open <span className="font-mono">chrome://extensions</span>, enable Developer mode, choose Load unpacked, and select the extracted <span className="font-mono">StudyFlow</span> folder.</li>
              <li>Firefox: open <span className="font-mono">about:debugging</span>, choose Load Temporary Add-on, and select <span className="font-mono">StudyFlow/manifest.firefox.json</span>.</li>
              <li>Reload this page. The extension detects QuestionFlow and ThoughtFlow automatically.</li>
            </ol>
          </details>
          <div className="mt-2 flex items-center gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => void refreshExtension()}>
              <RefreshCw className="h-3 w-3" />
              Check again
            </Button>
            <span className="inline-flex items-center gap-1 text-[10px] text-ink-3">
              <Globe className="h-3 w-3" />
              {state.extension.connection === 'checking' ? 'Checking…' : 'Chrome & Firefox'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
