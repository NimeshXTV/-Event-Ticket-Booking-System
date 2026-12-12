// Minimal Chrome DevTools Protocol driver (Node 22 built-in WebSocket, no dependencies).
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'

export async function launch(port, profileDir) {
  mkdirSync(profileDir, { recursive: true })
  const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore' })
  for (let i = 0; i < 50; i++) {
    try { await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); return chrome } catch { await sleep(200) }
  }
  throw new Error('Chrome did not start')
}

export const sleep = ms => new Promise(r => setTimeout(r, ms))

export async function openPage(port) {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = msg => {
    const data = JSON.parse(msg.data)
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id); pending.delete(data.id)
      data.error ? reject(new Error(data.error.message)) : resolve(data.result)
    }
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params }))
  })
  await send('Page.enable'); await send('Runtime.enable')
  const page = {
    send,
    async viewport(width, height, scale = 2, mobile = false) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile })
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile })
    },
    async goto(url) { await send('Page.navigate', { url }); await sleep(1500) },
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
      return r.result.value
    },
    async waitFor(expression, timeout = 10000) {
      const end = Date.now() + timeout
      while (Date.now() < end) { if (await page.eval(`!!(${expression})`)) return; await sleep(150) }
      throw new Error('Timed out waiting for: ' + expression)
    },
    async shot(path, fullPage = false) {
      await sleep(600)
      const params = { format: 'png' }
      if (fullPage) {
        const h = await page.eval('document.documentElement.scrollHeight')
        const w = await page.eval('document.documentElement.clientWidth')
        params.clip = { x: 0, y: 0, width: w, height: h, scale: 1 }; params.captureBeyondViewport = true
      }
      const { data } = await send('Page.captureScreenshot', params)
      writeFileSync(path, Buffer.from(data, 'base64'))
    },
    close() { ws.close() },
  }
  return page
}

// Browser-side helpers, injected as source text.
export const helpers = `
window.__byLabel = text => { const l = [...document.querySelectorAll('label')].find(x => x.textContent.trim().startsWith(text));
  if (!l) throw new Error('label ' + text); return l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input,select,textarea') };
window.__set = (el, v) => { const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })) };
window.__button = (text, root = document) => { const b = [...root.querySelectorAll('button,a')].find(x => (x.getAttribute('aria-label') || x.textContent).trim() === text);
  if (!b) throw new Error('button ' + text); return b };
window.__click = (text, root) => { __button(text, root).click(); return true };
true`
