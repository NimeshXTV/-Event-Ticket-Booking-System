import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useNavigate } from 'react-router-dom'
import { AuthProvider } from './auth/AuthContext'
import { useAuth } from './auth/auth-state'
import { LoginPage, RegisterPage } from './auth/AuthPages'
import { EventCatalogPage, EventDetailPage } from './catalog/EventCatalogPage'
import { BookingHistoryPage } from './bookings/BookingHistoryPage'
import { AdminEventsPage } from './admin/AdminEventsPage'
import { ThemeProvider } from './theme/ThemeContext'
import { ThemeToggle } from './components/ThemeToggle'
import { ImageCreditsPage } from './credits/ImageCreditsPage'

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
      <div className="header-actions"><ThemeToggle /><span className="role-badge">{identity?.role === 'ADMIN' ? 'Admin' : 'Member'}</span>
        <button className="text-button" onClick={signOut}>Log out</button>
        <button className="menu-button" aria-label="Toggle menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>☰</button>
      </div>
    </div>{menuOpen && <nav aria-label="Mobile navigation" className="mobile-nav">{nav}</nav>}</header>
    <main className="app-content"><Outlet /></main>
    <footer className="site-footer"><span>✦ EventBook</span><span>Find your next moment. <Link className="credits-link" to="/credits">Image credits</Link></span></footer>
  </div>
}

function Landing() {
  return <>
    <section className="landing-hero"><div className="landing-copy"><span className="eyebrow">WELCOME TO EVENTBOOK</span>
      <h1>The best moments start here.</h1>
      <p>A home for experiences worth showing up for. Discover upcoming events, book seats and manage your bookings.</p>
      <Link className="hero-link" to="/events">Browse upcoming events <span aria-hidden="true">↗</span></Link>
    </div><div className="hero-art" aria-hidden="true"><div className="art-circle art-one"/><div className="art-circle art-two"/><span>✳</span></div></section>
    <section className="roadmap"><div><span className="overline">WHAT YOU CAN DO</span><h2>More to experience</h2></div>
      <div className="roadmap-grid"><article><span className="card-icon">✦</span><h3>Discover events</h3><p>Find experiences that make the calendar feel exciting.</p><Link className="coming-label" to="/events">Find an event</Link></article>
        <article><span className="card-icon">◇</span><h3>My Bookings</h3><p>All your memorable moments, together in one place.</p><Link className="coming-label" to="/bookings">View my bookings</Link></article>
        <article><span className="card-icon">✳</span><h3>Seamless booking</h3><p>From discovery to confirmed seat in a few steps.</p></article></div>
    </section>
  </>
}

function AppRoutes() {
  return <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/credits" element={<ImageCreditsPage />} />
    <Route element={<Protected />}><Route element={<AppShell />}>
      <Route path="/app" element={<Landing />} />
      <Route path="/events" element={<EventCatalogPage />} />
      <Route path="/events/:id" element={<EventDetailPage />} />
      <Route path="/bookings" element={<BookingHistoryPage />} />
      <Route element={<Protected admin />}><Route path="/admin" element={<AdminEventsPage />} /></Route>
    </Route></Route>
    <Route path="*" element={<Navigate to="/app" replace />} />
  </Routes>
}

function App() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  return <ThemeProvider><QueryClientProvider client={queryClient}><AuthProvider><BrowserRouter><AppRoutes /></BrowserRouter></AuthProvider></QueryClientProvider></ThemeProvider>
}

export default App
