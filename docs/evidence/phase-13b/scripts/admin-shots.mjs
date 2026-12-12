// Signed-out pages, admin sign-in, demo event creation through the admin form, admin screenshots.
// Credentials are read from local files and never printed.
import { readFileSync, mkdirSync } from 'node:fs'
import { launch, openPage, helpers, sleep } from './cdp.mjs'

const [envFile, outDir] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })
const env = Object.fromEntries(readFileSync(envFile, 'utf8').split('\n')
  .filter(l => /^[A-Z_]+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')] }))
const base = 'http://localhost:5173'
const img = id => `https://images.unsplash.com/photo-${id}?w=1200&q=80&auto=format&fit=crop`
const events = [
  ['NSL-2026', 'Neon Skyline Live', 'Harbourline Arena, Mumbai', 'Music', '2026-12-19T14:30', '2499', '500', img('1459749411175-04bf5292ceea')],
  ['SSF-2026', 'Sunset Sound Festival', 'Palm Grove Grounds, Goa', 'Festival', '2026-12-27T11:00', '3999', '1200', img('1470229722913-7c0e2dbbafd3')],
  ['MND-2027', "A Midsummer Night's Dream", 'Lantern Street Playhouse, Pune', 'Theatre', '2027-01-09T13:30', '899', '180', img('1503095396549-807759245b35')],
  ['FFS-2027', 'Frontend Futures Summit', 'Riverside Convention Centre, Bengaluru', 'Conference', '2027-01-16T04:00', '4500', '400', img('1505373877841-8d25f7d46678')],
  ['IND-2027', 'Indie Night Sessions', 'The Basement Room, Delhi', 'Music', '2027-01-22T15:00', '1299', '2', img('1516450360452-9312f5e86fc7')],
  ['ACU-2027', 'Acoustic Evenings: Unplugged', 'Courtyard Cafe Stage, Chennai', 'Music', '2027-01-30T13:00', '699', '120', img('1507676184212-d03ab07a01bf')],
  ['SUS-2027', 'Stand-up Saturday', 'Laugh Lane Studio, Hyderabad', 'Comedy', '2027-02-06T14:30', '599', '250', img('1585699324551-f6c309eedeca')],
  ['PDW-2027', 'Product Design Workshop', 'Brickyard Co-working, Kolkata', 'Workshop', '2027-02-13T05:00', '1999', '40', img('1556761175-5973dc0f32e7')],
]
const log = (...a) => console.log(new Date().toISOString(), ...a)

const chrome = await launch(9333, '/tmp/claude-1000/s/143952612205/scratchpad/chrome-admin-profile')
try {
  const page = await openPage(9333)
  await page.viewport(1440, 900)
  await page.goto(`${base}/login`); await page.eval(helpers)
  await page.shot(`${outDir}/01-login.png`); log('login page')
  await page.goto(`${base}/register`); await page.eval(helpers)
  await page.shot(`${outDir}/02-register.png`); log('register page')

  await page.goto(`${base}/login`); await page.eval(helpers)
  await page.eval(`__set(__byLabel('Email'), ${JSON.stringify(env.ADMIN_EMAIL)}); __set(__byLabel('Password'), ${JSON.stringify(env.ADMIN_PASSWORD)}); document.querySelector('form').requestSubmit(); true`)
  await page.waitFor(`document.querySelector('nav[aria-label="Main navigation"]')`)
  await page.eval(`[...document.querySelectorAll('a')].find(a => a.textContent.trim() === 'Admin')?.click() || (history.pushState({}, '', '/admin'), dispatchEvent(new PopStateEvent('popstate'))); true`)
  await page.waitFor(`document.querySelector('h1')?.textContent === 'Event management'`)
  log('admin signed in and on /admin')

  for (const [i, [code, name, venue, category, startsAt, price, capacity, cover]] of events.entries()) {
    const exists = await page.eval(`!!document.querySelector('[aria-label="Delete ${code}"]')`)
    if (exists) { log('exists', code); continue }
    await page.eval(`__click('New event'); true`)
    await page.waitFor(`document.querySelector('[aria-labelledby="admin-form-title"]')`)
    await page.eval(`__set(__byLabel('Event code'), ${JSON.stringify(code)}); __set(__byLabel('Event name'), ${JSON.stringify(name)});
      __set(__byLabel('Venue'), ${JSON.stringify(venue)}); __set(__byLabel('Category'), ${JSON.stringify(category)});
      __set(__byLabel('Starts at (UTC)'), ${JSON.stringify(startsAt)}); __set(__byLabel('Ticket price (INR)'), ${JSON.stringify(price)});
      __set(__byLabel('Initial capacity'), ${JSON.stringify(capacity)}); __set(__byLabel('Cover image URL'), ${JSON.stringify(cover)}); true`)
    if (i === 0) {
      await page.eval(`document.querySelector('[aria-labelledby="admin-form-title"]').scrollIntoView({ block: 'center' }); true`)
      await page.shot(`${outDir}/10-admin-create-event.png`); log('create form screenshot')
    }
    await page.eval(`__click('Create event', document.querySelector('[aria-labelledby="admin-form-title"]')); true`)
    await page.waitFor(`document.querySelector('[aria-live="polite"]')?.textContent.includes('Event ${code} created.')`)
    log('created', code)
  }
  await page.eval(`scrollTo(0, 0); true`); await sleep(2500)
  await page.shot(`${outDir}/11-admin-dashboard.png`); log('admin dashboard')

  await page.eval(`__click('Edit ACU-2027'); true`).catch(async () => {
    await page.eval(`[...document.querySelectorAll('article')].find(a => a.textContent.includes('ACU-2027')).querySelector('button').click(); true`)
  })
  await page.waitFor(`document.querySelector('[aria-labelledby="admin-form-title"]')`)
  await page.eval(`document.querySelector('[aria-labelledby="admin-form-title"]').scrollIntoView({ block: 'center' }); true`)
  await page.shot(`${outDir}/12-admin-edit-event.png`); log('edit form screenshot (not saved)')
  await page.eval(`__click('Cancel', document.querySelector('[aria-labelledby="admin-form-title"]')); true`).catch(() => log('no cancel button found'))
  page.close()
} finally {
  chrome.kill()
}
