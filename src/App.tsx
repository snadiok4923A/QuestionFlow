import { useState } from 'react'
import { ListChecks, Loader2 } from 'lucide-react'
import { useApp } from './store/AppStore'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { BottomBar } from './components/BottomBar'
import { UploadView } from './components/UploadView'
import { QuestionsView } from './components/QuestionsView'
import { QueueView } from './components/QueueView'
import { AnswersView } from './components/AnswersView'
import { HistoryView } from './components/HistoryView'
import { SettingsView } from './components/SettingsView'
import { AnswerPanel } from './components/AnswerPanel'
import { ExportDialog } from './components/ExportDialog'
import { ToastViewport } from './components/ui'

export default function App() {
  const { state, session, dismissToast } = useApp()
  const [menuOpen, setMenuOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)

  if (!state.ready) {
    return (
      <div className="flex h-dvh w-full flex-col items-center justify-center gap-3 bg-app">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-brand/30 bg-brand/15">
          <ListChecks className="h-5 w-5 animate-pulse-soft text-brand-soft" />
        </div>
        <p className="flex items-center gap-1.5 text-[11px] text-ink-3">
          <Loader2 className="h-3 w-3 animate-spin" />
          Loading your workspace…
        </p>
      </div>
    )
  }

  const showPanel =
    Boolean(session) &&
    (session?.questions.length ?? 0) > 0 &&
    state.view !== 'settings' &&
    state.view !== 'history'

  const view = (() => {
    switch (state.view) {
      case 'questions':
        return <QuestionsView />
      case 'queue':
        return <QueueView />
      case 'answers':
        return <AnswersView onExport={() => setExportOpen(true)} />
      case 'history':
        return <HistoryView />
      case 'settings':
        return <SettingsView />
      default:
        return <UploadView />
    }
  })()

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-app text-ink">
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={() => setMenuOpen(true)} onExport={() => setExportOpen(true)} />

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          <main className="min-h-0 min-w-0 flex-1 lg:overflow-y-auto" id="workspace">
            {view}
          </main>
          {showPanel && <AnswerPanel />}
        </div>

        {session && session.questions.length > 0 && <BottomBar />}
      </div>

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      <ToastViewport toasts={state.toasts} dismiss={dismissToast} />
    </div>
  )
}
