import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { apiRequest } from '../api/client'
import { AuthContext } from './auth-state'
import type { AuthState, Identity, RegistrationResponse } from './auth-state'

type LoginResponse = { accessToken: string; tokenType: string; expiresIn: number }

function decodeIdentity(token: string): Identity {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
      sub?: string; role?: string; exp?: number
    }
    if (!payload.sub || !/^[0-9]+$/.test(payload.sub) ||
        (payload.role !== 'USER' && payload.role !== 'ADMIN') ||
        !Number.isFinite(payload.exp) || payload.exp! * 1000 <= Date.now()) throw new Error('Invalid claims')
    return { id: payload.sub, role: payload.role, expiresAt: payload.exp! * 1000 }
  } catch {
    throw new Error('The server returned an invalid session. Please try again.')
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [session, setSession] = useState<{ token: string; identity: Identity } | null>(null)
  const [notice, setNotice] = useState('')
  const logout = useCallback(() => { setSession(null); setNotice(''); queryClient.clear() }, [queryClient])
  const expire = useCallback(() => {
    setSession(null)
    setNotice('Your session expired. Please sign in again.')
    queryClient.clear()
  }, [queryClient])
  useEffect(() => {
    if (!session) return
    const timer = window.setTimeout(expire, Math.max(0, session.identity.expiresAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [session, expire])
  const value = useMemo<AuthState>(() => ({
    identity: session?.identity ?? null, notice, logout,
    async login(email, password) {
      const result = await apiRequest<LoginResponse>('/api/auth/login', {
        method: 'POST', body: JSON.stringify({ email, password }),
      })
      if (result.tokenType !== 'Bearer' || !result.accessToken) throw new Error('The server returned an invalid session. Please try again.')
      const identity = decodeIdentity(result.accessToken)
      queryClient.clear()
      setNotice('')
      setSession({ token: result.accessToken, identity })
      return identity.role
    },
    register: request => apiRequest<RegistrationResponse>('/api/auth/register', {
      method: 'POST', body: JSON.stringify(request),
    }),
    request: (path, init) => apiRequest(path, init, { token: () => session?.token ?? null, expired: expire }),
  }), [session, notice, logout, expire, queryClient])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
