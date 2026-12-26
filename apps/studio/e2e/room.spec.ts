import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test as base } from '@playwright/test'
import { fakeTauri } from './fake-tauri.ts'

/** Tries everything a song has no business with, and says what worked. */
const nosySong = (address: string): string => `
const works = []
const attempt = (name, act) => { try { act(); works.push(name) } catch {} }
attempt('window', () => window.document)
attempt('Tauri', () => __TAURI_INTERNALS__.invoke('save_song'))
attempt('eval', () => (0, eval)('1'))
attempt('Function', () => new Function('return 1')())
attempt('request', () => { const r = new XMLHttpRequest(); r.open('GET', '${address}/', false); r.send() })
attempt('importScripts', () => importScripts('${address}/a.js'))
attempt('storage', () => localStorage.setItem('a', 'b'))
fetch('${address}/fetched').then(() => 0, () => 0)
import('${address}/imported.js').then(() => 0, () => 0)
throw new Error('worked: ' + (works.join() || 'nothing'))
`

base('a song reaches no file, no network and nothing of the app', async ({ page }) => {
  const asked: string[] = []
  const server = createServer((request, response) => {
    asked.push(request.url ?? '')
    response.writeHead(200, { 'access-control-allow-origin': '*', 'content-type': 'text/javascript' }).end()
  })
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done) })
  const address = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
  await page.addInitScript(fakeTauri)
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Song' }).focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(nosySong(address))
  await page.keyboard.press('Control+Enter')

  await expect(page.getByRole('region', { name: 'Problem' })).toContainText('worked: nothing')
  // It is there, for somebody who may ask it.
  await page.request.get(`${address}/by-the-test`)
  expect(asked).toEqual(['/by-the-test'])
  server.close()
  expect(await page.evaluate(() => window.world.calls.map(({ command }) => command))).not.toContain('save_song')
})

base('the window itself runs no code from memory', async ({ page }) => {
  await page.addInitScript(fakeTauri)
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Song' })).toBeVisible()
  const works = await page.evaluate(async () => {
    const imported = await import(URL.createObjectURL(new Blob(['export default 1'], { type: 'text/javascript' }))).then(() => true, () => false)
    const script = document.createElement('script')
    script.textContent = 'window.ranInline = true'
    document.body.append(script)
    return [imported, 'ranInline' in window]
  })
  expect(works).toEqual([false, false])
})
