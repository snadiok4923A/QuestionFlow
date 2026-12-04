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
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
          : missing
            ? 'border-red-500/30 bg-red-500/10 text-red-300'
            : 'border-amber-500/30 bg-amber-500/10 text-amber-200',
      )}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          connected ? 'bg-emerald-400' : missing ? 'bg-red-400' : 'bg-amber-400 animate-pulse',
        )}
      />
      {connected
        ? info.chatGptOpen
          ? 'Extension connected'
          : 'ChatGPT tab needed'
        : missing
          ? 'Extension not installed'
          : 'Checking extension…'}
    </button>
  )
}

/** Installation prompt shown when the extension bridge is not present. */
export function ExtensionNotice() {
  const { state, refreshExtension } = useApp()

  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-none text-amber-300" />
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-amber-200">Extension not installed</p>
          <p className="mt-1 text-[10px] leading-relaxed text-amber-200/80">
            Install the QuestionFlow companion to insert questions into ChatGPT automatically.
          </p>
          <ol className="mt-2 space-y-1 text-[10px] leading-relaxed text-amber-200/80">
            <li>1. Open the <code className="font-mono">extension/</code> folder that ships with this project.</li>
            <li>2. In Chrome: <code className="font-mono">chrome://extensions</code> → enable Developer mode → Load unpacked.</li>
            <li>3. In Firefox: <code className="font-mono">about:debugging</code> → This Firefox → Load Temporary Add-on → pick <code className="font-mono">manifest.firefox.json</code>.</li>
            <li>4. Reload this page and open ChatGPT in a tab.</li>
          </ol>
          <div className="mt-2 flex items-center gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => void refreshExtension()}>
              <RefreshCw className="h-3 w-3" />
              Check again
            </Button>
            <span className="inline-flex items-center gap-1 text-[10px] text-amber-200/60">
              <Globe className="h-3 w-3" />
              {state.extension.connection === 'checking' ? 'Checking…' : 'Chrome & Firefox'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
