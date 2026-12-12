import { createContext, useContext } from 'react'

export type Theme = 'light' | 'dark'
export type ThemeState = { theme: Theme }

// Only the theme preference is kept in localStorage; it is independent of the signed-in session.
export const THEME_STORAGE_KEY = 'eventbook.theme'

/** The saved theme, or light when nothing valid is saved or storage is unavailable. */
export function readStoredTheme(): Theme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/** Applies the theme to the whole document, where the CSS theme tokens are keyed. */
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}

export const ThemeContext = createContext<ThemeState | null>(null)

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('ThemeProvider is required')
  return context
}
