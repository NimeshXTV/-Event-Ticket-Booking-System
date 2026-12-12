import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { ApiError } from '../api/client'
import { Button } from '../components/Button'
import { FormField } from '../components/FormField'
import { ThemeToggle } from '../components/ThemeToggle'
import { useAuth } from './auth-state'
import type { RegistrationRequest } from './auth-state'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const passwordBytes = (value: string) => new TextEncoder().encode(value).length

function AuthFrame({ children, title, subtitle }: { children: ReactNode; title: string; subtitle: string }) {
  return <div className="auth-page">
    <section className="auth-story" aria-label="EventBook introduction">
      <Link to="/login" className="brand brand-light"><span className="brand-mark">✦</span> EventBook</Link>
      <div className="story-copy"><span className="eyebrow">YOUR NEXT MOMENT STARTS HERE</span>
        <h1>Make room for<br /><em>the remarkable.</em></h1>
        <p>Discover what moves you. Save your place. Show up for the moments you will remember.</p>
      </div>
      <div className="story-footer"><span className="story-orbit">✺</span><span>Curated experiences, made effortless.</span></div>
    </section>
    <main className="auth-main"><div className="auth-theme"><ThemeToggle /></div><div className="auth-mobile-brand"><Link to="/login" className="brand"><span className="brand-mark">✦</span> EventBook</Link></div>
      <div className="auth-card"><div className="auth-card-top"><span className="overline">EVENTBOOK ACCOUNT</span><h2>{title}</h2><p>{subtitle}</p></div>{children}</div>
      <div className="auth-footnote">A little less planning. A lot more living. <Link className="credits-link" to="/credits">Image credits</Link></div>
    </main>
  </div>
}

export function RegisterPage() {
  const navigate = useNavigate()
  const { register } = useAuth()
  const { register: field, handleSubmit, formState: { errors, isSubmitting } } = useForm<RegistrationRequest>({ mode: 'onChange' })
  const [serverError, setServerError] = useState('')
  const submit = handleSubmit(async values => {
    setServerError('')
    try {
      await register(values)
      navigate('/login', { replace: true, state: { registered: true } })
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : 'Could not create your account. Please try again.')
    }
  })
  return <AuthFrame title="Create your account" subtitle="Your ticket to extraordinary starts here.">
    <form onSubmit={submit} noValidate>
      <FormField label="Name" autoComplete="name" placeholder="Your full name" error={errors.name?.message}
        {...field('name', { required: 'Name is required', maxLength: { value: 200, message: 'Name must be at most 200 characters' }, validate: v => !!v.trim() || 'Name is required' })} />
      <FormField label="Email" type="email" autoComplete="email" placeholder="you@example.com" error={errors.email?.message}
        {...field('email', { required: 'Email is required', maxLength: { value: 320, message: 'Email must be at most 320 characters' }, pattern: { value: emailPattern, message: 'Enter a valid email address' } })} />
      <FormField label="Password" type="password" autoComplete="new-password" placeholder="At least 8 characters" error={errors.password?.message}
        {...field('password', { required: 'Password is required', minLength: { value: 8, message: 'Use at least 8 characters' }, maxLength: { value: 72, message: 'Password must be at most 72 characters' }, validate: v => passwordBytes(v) <= 72 || 'Password must be at most 72 UTF-8 bytes' })} />
      <p className="form-hint">Use 8–72 characters. Passwords have a 72-byte limit.</p>
      {serverError && <p role="alert" className="form-alert">{serverError}</p>}
      <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Creating account…' : 'Create account'} <span aria-hidden="true">→</span></Button>
    </form>
    <p className="auth-switch">Already have an account? <Link to="/login">Sign in</Link></p>
  </AuthFrame>
}

type LoginFields = { email: string; password: string }
export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { identity, login, notice } = useAuth()
  const { register: field, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginFields>()
  const [serverError, setServerError] = useState('')
  const submit = handleSubmit(async values => {
    setServerError('')
    try {
      const role = await login(values.email, values.password)
      navigate(role === 'ADMIN' ? '/admin' : '/app', { replace: true })
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'Sign in failed. Please try again.')
    }
  })
  if (identity) return <Navigate to={identity.role === 'ADMIN' ? '/admin' : '/app'} replace />
  return <AuthFrame title="Welcome back" subtitle="Sign in to continue your story.">
    {location.state?.registered && <p role="status" className="success-note">Account created. Please sign in.</p>}
    {notice && <p role="status" className="form-alert">{notice}</p>}
    <form onSubmit={submit} noValidate>
      <FormField label="Email" type="email" autoComplete="email" placeholder="you@example.com" error={errors.email?.message}
        {...field('email', { required: 'Email is required', maxLength: { value: 320, message: 'Email must be at most 320 characters' }, pattern: { value: emailPattern, message: 'Enter a valid email address' } })} />
      <FormField label="Password" type="password" autoComplete="current-password" placeholder="Your password" error={errors.password?.message}
        {...field('password', { required: 'Password is required', maxLength: { value: 72, message: 'Password must be at most 72 characters' }, validate: v => passwordBytes(v) <= 72 || 'Password must be at most 72 UTF-8 bytes' })} />
      {serverError && <p role="alert" className="form-alert">{serverError}</p>}
      <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in'} <span aria-hidden="true">→</span></Button>
    </form>
    <p className="auth-switch">New to EventBook? <Link to="/register">Create an account</Link></p>
  </AuthFrame>
}
