import { createContext, useContext } from 'react'

export type Role = 'USER' | 'ADMIN'
export type Identity = { id: string; role: Role; expiresAt: number }
export type RegistrationRequest = { name: string; email: string; password: string }
export type RegistrationResponse = { id: number; name: string; email: string; role: Role; createdAt: string }
export type AuthState = {
  identity: Identity | null
  notice: string
  login: (email: string, password: string) => Promise<Role>
  register: (request: RegistrationRequest) => Promise<RegistrationResponse>
  logout: () => void
  request: <T>(path: string, init?: RequestInit) => Promise<T>
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('AuthProvider is required')
  return context
}
