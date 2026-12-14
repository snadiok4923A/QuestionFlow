import { AlertCircle, Globe, RefreshCw } from 'lucide-react'
import { useApp } from '../store/AppStore'
import { Button } from './ui'
import { cn } from '../lib/utils'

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
      title="Check the QuestionFlow extension connection"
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
          ? 'Extension missing'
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
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-none text-brand-soft" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium text-ink">Extension not installed</p>
          <p className="mt-0.5 text-[10px] leading-relaxed text-ink-3">
            Copy the prompt by hand, or load the extension to send it in one click.
          </p>
          <details className="mt-1.5">
            <summary className="cursor-pointer text-[10px] text-brand-soft/90">How to install</summary>
            <ol className="mt-1 space-y-1 pl-3 text-[10px] leading-relaxed text-ink-3">
              <li>Chrome: <span className="font-mono">chrome://extensions</span> → Developer mode → Load unpacked → <span className="font-mono">extension/</span>.</li>
              <li>Firefox: <span className="font-mono">about:debugging</span> → Load Temporary Add-on → <span className="font-mono">manifest.firefox.json</span>.</li>
              <li>Reload this page.</li>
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
