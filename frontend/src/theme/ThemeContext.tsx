import { useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { ThemeContext, applyTheme, readStoredTheme } from './theme-state'

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme] = useState(readStoredTheme)
  // Layout effect: the theme is in place before the first paint of the React tree.
  useLayoutEffect(() => applyTheme(theme), [theme])
  const value = useMemo(() => ({ theme }), [theme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
