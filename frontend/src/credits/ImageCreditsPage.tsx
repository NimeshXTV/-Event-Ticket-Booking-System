import { Link } from 'react-router-dom'
import { ThemeToggle } from '../components/ThemeToggle'
import { IMAGE_CREDITS, MODIFICATIONS } from './imageCredits'

const external = { target: '_blank', rel: 'noopener noreferrer' }

/** Public attribution for the bundled cover photographs; it needs no sign-in and makes no API calls. */
export function ImageCreditsPage() {
  return <div className="credits-shell">
    <header className="credits-header">
      <Link to="/app" className="brand"><span className="brand-mark">✦</span> EventBook</Link>
      <ThemeToggle />
    </header>
    <main className="credits-page">
      <span className="overline">ATTRIBUTION</span>
      <h1>Image credits</h1>
      <p className="credits-intro">EventBook shows these photographs on events that have no image of their own. All come from{' '}
        <a href="https://commons.wikimedia.org" {...external}>Wikimedia Commons</a>. Images that administrators add to their own
        events are not covered here.</p>
      <ol className="credits-list">
        {IMAGE_CREDITS.map(credit => <li key={credit.file} className="credits-item">
          <h2>{credit.category}</h2>
          <dl>
            <dt>Photograph</dt><dd><a href={credit.sourceUrl} {...external}>{credit.title}</a></dd>
            <dt>Creator</dt><dd>{credit.creator}</dd>
            <dt>Licence</dt><dd>{credit.licenseUrl
              ? <a href={credit.licenseUrl} {...external}>{credit.license}</a>
              : <span>{credit.license}</span>}</dd>
            <dt>Changes</dt><dd>{MODIFICATIONS}{credit.shareAlike && ` This adapted version is licensed under ${credit.license}.`}</dd>
          </dl>
          {!credit.attributionRequired && <p className="credits-note">No attribution is required; credited as a courtesy.</p>}
        </li>)}
      </ol>
      <Link className="event-back" to="/app">← Back to EventBook</Link>
    </main>
  </div>
}
