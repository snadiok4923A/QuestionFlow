import { DEFAULT_SETTINGS, FONT_SCALES, type AppSettings, type FontScale } from '../types'

const SETTINGS_KEY = 'questionflow.settings.v1'

function normalizeFontScale(value: unknown): FontScale {
  return FONT_SCALES.includes(value as FontScale) ? (value as FontScale) : DEFAULT_SETTINGS.fontScale
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      fontScale: normalizeFontScale(parsed.fontScale),
      autoRollover: Boolean(parsed.autoRollover),
      notesToThoughtFlow: Boolean(parsed.notesToThoughtFlow),
    }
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

/** Scales text size only. Layout dimensions stay in fixed units. */
export function applyFontScale(scale: FontScale): void {
  const safe = normalizeFontScale(scale)
  document.documentElement.style.setProperty('--qf-font-scale', String(safe / 100))
  document.documentElement.dataset.fontScale = String(safe)
}
