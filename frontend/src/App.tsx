import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useNavigate } from 'react-router-dom'
import { AuthProvider } from './auth/AuthContext'
import { useAuth } from './auth/auth-state'
import { LoginPage, RegisterPage } from './auth/AuthPages'
import { EventCatalogPage, EventDetailPage } from './catalog/EventCatalogPage'

function Protected({ admin = false }: { admin?: boolean }) {
  const { identity } = useAuth()
  if (!identity) return <Navigate to="/login" replace />
  if (admin && identity.role !== 'ADMIN') return <Navigate to="/app" replace />
  return <Outlet />
}

function AppShell() {
  const { identity, logout } = useAuth()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const signOut = () => { logout(); navigate('/login', { replace: true }) }
  const nav = <>
    <NavLink to="/app" onClick={() => setMenuOpen(false)}>Home</NavLink>
    <NavLink to="/events" onClick={() => setMenuOpen(false)}>Discover</NavLink>
    <NavLink to="/bookings" onClick={() => setMenuOpen(false)}>My Bookings</NavLink>
    {identity?.role === 'ADMIN' && <NavLink to="/admin" onClick={() => setMenuOpen(false)}>Admin</NavLink>}
  </>
  return <div className="app-shell">
    <header className="site-header"><div className="header-inner">
      <Link to="/app" className="brand"><span className="brand-mark">✦</span> EventBook</Link>
      <nav aria-label="Main navigation" className="desktop-nav">{nav}</nav>
      <div className="header-actions"><span className="role-badge">{identity?.role === 'ADMIN' ? 'Admin' : 'Member'}</span>
        <button className="text-button" onClick={signOut}>Log out</button>
        <button className="menu-button" aria-label="Toggle menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>☰</button>
      </div>
    </div>{menuOpen && <nav aria-label="Mobile navigation" className="mobile-nav">{nav}</nav>}</header>
    <main className="app-content"><Outlet /></main>
    <footer className="site-footer"><span>✦ EventBook</span><span>Find your next moment.</span></footer>
  </div>
}

function Landing({ admin = false }: { admin?: boolean }) {
  return <>
    <section className="landing-hero"><div className="landing-copy"><span className="eyebrow">WELCOME TO EVENTBOOK</span>
      <h1>{admin ? 'Your event workspace.' : 'The best moments start here.'}</h1>
      <p>{admin ? 'Your secure admin space is ready. Event management tools arrive in a later phase.' : 'A home for experiences worth showing up for. Event discovery opens in the next phase.'}</p>
      <Link className="hero-link" to={admin ? '/app' : '/events'}>{admin ? 'View member space' : 'Explore what is next'} <span aria-hidden="true">↗</span></Link>
    </div><div className="hero-art" aria-hidden="true"><div className="art-circle art-one"/><div className="art-circle art-two"/><span>✳</span></div></section>
    <section className="roadmap"><div><span className="overline">A LOOK AHEAD</span><h2>More to experience</h2></div>
      <div className="roadmap-grid"><article><span className="card-icon">✦</span><h3>Discover events</h3><p>Find experiences that make the calendar feel exciting.</p><span className="coming-label">COMING NEXT</span></article>
        <article><span className="card-icon">◇</span><h3>My Bookings</h3><p>All your memorable moments, together in one place.</p><span className="coming-label">COMING LATER</span></article>
        <article><span className="card-icon">✳</span><h3>Seamless booking</h3><p>From discovery to confirmed seat in a few steps.</p><span className="coming-label">COMING LATER</span></article></div>
    </section>
  </>
}

function FuturePage({ title, phase }: { title: string; phase: string }) {
  return <section className="future-page"><span className="overline">UPCOMING FEATURE · {phase}</span><h1>{title}</h1>
    <p>This area is planned for a later phase. Your account and secure navigation are ready.</p><Link to="/app">Back to home →</Link></section>
}

function AppRoutes() {
  return <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route element={<Protected />}><Route element={<AppShell />}>
      <Route path="/app" element={<Landing />} />
      <Route path="/events" element={<EventCatalogPage />} />
      <Route path="/events/:id" element={<EventDetailPage />} />
      <Route path="/bookings" element={<FuturePage title="My Bookings" phase="later" />} />
      <Route element={<Protected admin />}><Route path="/admin" element={<Landing admin />} /></Route>
    </Route></Route>
    <Route path="*" element={<Navigate to="/app" replace />} />
  </Routes>
}

function App() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  return <QueryClientProvider client={queryClient}><AuthProvider><BrowserRouter><AppRoutes /></BrowserRouter></AuthProvider></QueryClientProvider>
}

export default App
