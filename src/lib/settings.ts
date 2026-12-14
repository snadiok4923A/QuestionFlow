import { DEFAULT_SETTINGS, type AppSettings } from '../types'

const SETTINGS_KEY = 'questionflow.settings.v1'

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return { ...DEFAULT_SETTINGS, ...parsed }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Storage can be full or blocked; the app still works for this session.
  }
}

/** The interface is dark only; the stored preference is kept for compatibility. */
export function applyTheme(_theme: AppSettings['theme']): void {
  document.documentElement.dataset.theme = 'dark'
}
