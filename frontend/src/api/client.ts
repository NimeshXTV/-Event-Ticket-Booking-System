export type ProblemDetail = { type?: string; title?: string; status?: number; detail?: string; errors?: Record<string, string> }

export class ApiError extends Error {
  status: number
  problem: ProblemDetail
  constructor(status: number, problem: ProblemDetail) {
    super(problem.detail || problem.title || `Request failed (${status})`)
    this.status = status
    this.problem = problem
  }
}

type SessionAccess = { token: () => string | null; expired: () => void }
const baseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

export async function apiRequest<T>(path: string, init: RequestInit = {}, session?: SessionAccess): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (init.body) headers.set('Content-Type', 'application/json')
  const token = session?.token()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  let response: Response
  try {
    response = await fetch(`${baseUrl}${path}`, { ...init, headers })
  } catch {
    throw new ApiError(0, { detail: 'Unable to reach the server. Please try again.' })
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({})) as ProblemDetail
    if (response.status === 401 && token) session?.expired()
    throw new ApiError(response.status, problem)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
