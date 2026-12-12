import { useCallback, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { ThemeContext, applyTheme, readStoredTheme, storeTheme } from './theme-state'

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(readStoredTheme)
  // Layout effect: the theme is in place before the first paint of the React tree.
  useLayoutEffect(() => applyTheme(theme), [theme])
  const toggleTheme = useCallback(() => setTheme(current => {
    const next = current === 'dark' ? 'light' : 'dark'
    storeTheme(next)
    return next
  }), [])
  const value = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
