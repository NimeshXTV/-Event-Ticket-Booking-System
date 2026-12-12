// Customer journey screenshots. The customer password is read from a local file and never printed.
import { readFileSync, mkdirSync } from 'node:fs'
import { launch, openPage, helpers, sleep } from './cdp.mjs'

const [passwordFile, outDir] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })
const password = readFileSync(passwordFile, 'utf8').trim()
const base = 'http://localhost:5173'
const log = (...a) => console.log(new Date().toISOString(), ...a)
const imagesLoaded = `[...document.images].every(i => i.complete)`

const chrome = await launch(9334, '/tmp/claude-1000/s/143952612205/scratchpad/chrome-customer-profile')
try {
  const page = await openPage(9334)
  await page.viewport(1440, 900)
  await page.goto(`${base}/login`); await page.eval(helpers)
  await page.eval(`__set(__byLabel('Email'), 'priya.demo@example.com'); __set(__byLabel('Password'), ${JSON.stringify(password)}); document.querySelector('form').requestSubmit(); true`)
  await page.waitFor(`document.querySelector('nav[aria-label="Main navigation"]')`)
  await sleep(800)
  await page.shot(`${outDir}/03-customer-home.png`); log('home')

  await page.eval(`__click('Discover'); true`)
  await page.waitFor(`document.querySelector('[aria-label="Book tickets for Neon Skyline Live"]')`)
  await page.waitFor(imagesLoaded, 15000)
  await page.shot(`${outDir}/04-event-catalog.png`); log('catalog')

  await page.eval(`__set(__byLabel('Category'), 'Music'); __set(__byLabel('Maximum price'), '1500'); true`)
  await page.eval(`__click('Search events'); true`)
  await page.waitFor(`!document.querySelector('[aria-label="Book tickets for Neon Skyline Live"]') && document.querySelector('[aria-label="Book tickets for Indie Night Sessions"]')`)
  await page.waitFor(imagesLoaded, 15000)
  await page.shot(`${outDir}/05-event-search.png`); log('search: Music up to 1500')
  await page.eval(`__click('Clear filters'); true`)
  await page.waitFor(`document.querySelector('[aria-label="Book tickets for Neon Skyline Live"]')`)

  await page.eval(`__click('View details for Neon Skyline Live'); true`)
  await page.waitFor(`document.querySelector('h1')?.textContent === 'Neon Skyline Live'`)
  await page.waitFor(imagesLoaded, 15000)
  await page.shot(`${outDir}/06-event-details.png`); log('details')

  await page.eval(`__click('Book tickets'); true`)
  await page.waitFor(`document.querySelector('[role=dialog]')`)
  await page.eval(`__set(document.querySelector('[role=dialog] input'), '2'); true`)
  await page.shot(`${outDir}/07-booking-review.png`); log('booking review')
  await page.eval(`__click('Confirm booking'); true`)
  await page.waitFor(`document.querySelector('.booking-confirmation')`)
  await page.eval(`scrollTo(0, 0); true`)
  await page.shot(`${outDir}/08-booking-confirmed.png`); log('booking confirmed')

  const bookFromCatalog = async (name, tickets) => {
    await page.eval(`__click('Discover'); true`)
    await page.waitFor(`document.querySelector('[aria-label="Book tickets for ${name}"]')`)
    await page.eval(`__click('Book tickets for ${name}'); true`)
    await page.waitFor(`document.querySelector('[role=dialog]')`)
    await page.eval(`__set(document.querySelector('[role=dialog] input'), '${tickets}'); __click('Confirm booking'); true`)
    await page.waitFor(`document.querySelector('.booking-confirmation')`)
    log('booked', tickets, name)
  }
  await bookFromCatalog('Indie Night Sessions', 2)
  await bookFromCatalog('Stand-up Saturday', 1)
  await bookFromCatalog('Product Design Workshop', 1)

  await page.eval(`__click('Discover'); true`)
  await page.waitFor(`document.querySelector('[aria-label="Book tickets for Indie Night Sessions"]')?.disabled`)
  await page.eval(`document.querySelector('[aria-label="Book tickets for Indie Night Sessions"]').closest('article').scrollIntoView({ block: 'center' }); true`)
  await page.waitFor(imagesLoaded, 15000)
  await page.shot(`${outDir}/09-sold-out.png`); log('sold out card')

  await page.eval(`__click('My Bookings'); true`)
  await page.waitFor(`document.querySelectorAll('article').length >= 4`)
  const standup = await page.eval(`[...document.querySelectorAll('article')].find(a => a.textContent.includes('Stand-up Saturday')).querySelector('button[aria-label^="Cancel booking"]').getAttribute('aria-label')`)
  await page.eval(`__click(${JSON.stringify(standup)}); true`)
  await page.waitFor(`document.querySelector('[role=dialog]')`)
  await page.shot(`${outDir}/13-cancel-dialog.png`); log('cancel dialog')
  await page.eval(`__click('Confirm cancellation'); true`)
  await page.waitFor(`!document.querySelector('[role=dialog]') && document.body.textContent.includes('has been cancelled')`)
  await sleep(1200)
  await page.eval(`scrollTo(0, 0); true`)
  await page.shot(`${outDir}/14-my-bookings.png`); log('my bookings')

  await page.viewport(390, 844, 3, true)
  await page.eval(`__click('Toggle menu'); true`).catch(() => {})
  await page.eval(`__click('Discover'); true`)
  await page.waitFor(`document.querySelector('[aria-label="Book tickets for Neon Skyline Live"]')`)
  await page.eval(`scrollTo(0, 0); true`); await page.waitFor(imagesLoaded, 15000)
  await page.shot(`${outDir}/15-mobile-catalog.png`); log('mobile catalog')
  await page.eval(`document.querySelector('[aria-label="Book tickets for Neon Skyline Live"]').closest('article').scrollIntoView({ block: 'start' }); true`)
  await page.shot(`${outDir}/16-mobile-event-card.png`); log('mobile event card')
  await page.eval(`scrollTo(0, 0); __click('Toggle menu'); true`)
  await page.waitFor(`document.querySelector('nav[aria-label="Mobile navigation"]')`)
  await page.shot(`${outDir}/17-mobile-menu.png`); log('mobile menu')
  await page.eval(`__click('My Bookings', document.querySelector('nav[aria-label="Mobile navigation"]')); true`)
  await page.waitFor(`document.querySelectorAll('article').length >= 4`)
  await page.eval(`scrollTo(0, 0); true`)
  await page.shot(`${outDir}/18-mobile-bookings.png`); log('mobile bookings')
  page.close()
} finally {
  chrome.kill()
}
