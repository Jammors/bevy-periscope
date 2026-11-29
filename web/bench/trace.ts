// Opens one view against the fixture and shows where its load time goes: each kind of BRP
// request with when it started and finished and how much it returned, the browser's long
// tasks, and the app's longest frame. With --profile, it also saves a CPU profile of the page
// that Chrome DevTools can open (Performance panel, "Load profile").
//
// Needs Periscope served at --base (default http://localhost:5173). For another port, such as
// `bunx vite preview --port 4173` while a dev server holds 5173, pass --base and --no-cors:
// the fixture only allows 5173's origin, so Chromium is started without CORS checks.
//
// From web/: bun bench/trace.ts [size] [--view '#/entities'] [--legend] [--runs 2]
//   [--base http://localhost:4173 --no-cors] [--profile out.cpuprofile]

import { chromium } from '@playwright/test'
import { longestFrame, resetLongestFrame, startFixture } from './fixture'
import { waitUntilShown } from './ready'

const args = Bun.argv.slice(2)
const option = (name: string) => {
  const index = args.indexOf(`--${name}`)
  return index === -1 ? undefined : args[index + 1]
}
const size = Number(args.find((arg, i) => /^\d+$/.test(arg) && !args[i - 1]?.startsWith('--')) ?? 50_000)
const hash = option('view') ?? '#/visualize?mode=spatial'
const base = option('base') ?? 'http://localhost:5173'
const runs = Number(option('runs') ?? 2)
const profile = option('profile')
const legend = args.includes('--legend')

/** Text that shows once each view has loaded, as in `views.ts`. */
const READY: [RegExp, RegExp][] = [
  [/^#\/home/, /read in \d+ms/],
  [/^#\/entities/, /^\d+ entities in \d+ms$/],
  [/mode=hierarchy/, /entities in \d+ trees?$/],
  [/mode=archetypes/, /^\d+ archetypes(, estimated from \d+ of \d+ entities)?$/],
  [/mode=spatial/, /^\d+ entities plotted/],
  [/mode=globe/, /^\d+ entities on the globe$/],
]
const ready = READY.find(([route]) => route.test(hash))?.[1]
if (!ready) {
  console.error(`No ready text is known for ${hash}`)
  process.exit(1)
}

/** A large world waits to be asked before reading every entity's types. */
const ask = { text: /^Colour by type$/ }

type Request = { start: number; end?: number; body: string; bytes?: number }

/** Groups requests by method and the shape of their params, with type paths shortened. */
function requestKey(body: string) {
  const { method, params = {} } = JSON.parse(body)
  const shape = JSON.stringify({
    data: params.data,
    filter: params.filter,
    ...(params.entity !== undefined && { entity: 'n' }),
  })
  return `${method} ${shape.replace(/"(?:[a-z_0-9]+::)+/g, '"').slice(0, 140)}`
}

const fixture = await startFixture(size)
const browser = await chromium.launch({ args: args.includes('--no-cors') ? ['--disable-web-security'] : [] })
try {
  // The first runs warm the browser's cache and the app's query caches; only the last is shown.
  for (let run = 0; run < runs; run++) {
    const last = run === runs - 1
    const page = await browser.newPage()
    const requests: Request[] = []
    const open = new Map<unknown, Request>()
    let started = 0
    page.on('request', (request) => {
      if (!request.url().startsWith(fixture.url) || request.method() !== 'POST') return
      const item = { start: performance.now() - started, body: request.postData() ?? '{}' }
      open.set(request, item)
      requests.push(item)
    })
    page.on('requestfinished', async (request) => {
      const item = open.get(request)
      if (!item) return
      item.end = performance.now() - started
      item.bytes = (await request.sizes()).responseBodySize
    })
    // Long tasks are recorded from the page's first script, relative to its time origin.
    await page.addInitScript(() => {
      const tasks: [number, number][] = []
      ;(window as unknown as { __tasks: typeof tasks }).__tasks = tasks
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) tasks.push([entry.startTime, entry.duration])
      }).observe({ type: 'longtask', buffered: true })
    })
    const cdp = last && profile ? await page.context().newCDPSession(page) : undefined
    if (cdp) {
      await cdp.send('Profiler.enable')
      await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
      await cdp.send('Profiler.start')
    }

    await resetLongestFrame(fixture.client)
    started = performance.now()
    await page.goto(`${base}/?app=${fixture.url}${hash}`)
    const shown = await waitUntilShown(page, legend ? [{ testId: 'legend-swatch' }, ask] : [{ text: ready }])
    if (shown === 1) {
      await page.getByRole('button', { name: 'Colour by type' }).click()
      await waitUntilShown(page, [{ testId: 'legend-swatch' }])
    }
    const readyMs = performance.now() - started
    const frame = await longestFrame(fixture.client)

    if (cdp) {
      const { profile: data } = await cdp.send('Profiler.stop')
      await Bun.write(profile!, JSON.stringify(data))
    }
    if (last) {
      const groups = new Map<string, { count: number; first: number; last: number; bytes: number }>()
      for (const item of requests.filter(({ start }) => start < readyMs)) {
        const key = requestKey(item.body)
        const group = groups.get(key) ?? { count: 0, first: Infinity, last: 0, bytes: 0 }
        group.count++
        group.first = Math.min(group.first, item.start)
        group.last = Math.max(group.last, item.end ?? readyMs)
        group.bytes += item.bytes ?? 0
        groups.set(key, group)
      }
      console.log(`${size} entities, ${hash}${legend ? ' (legend)' : ''}`)
      console.log('\nRequests: start → end, count, response size')
      for (const [key, group] of [...groups].toSorted((a, b) => a[1].first - b[1].first)) {
        const span = `${Math.round(group.first)}→${Math.round(group.last)}`.padStart(11)
        console.log(`${span}  x${String(group.count).padEnd(3)} ${String(Math.round(group.bytes / 1024)).padStart(6)}KB  ${key}`)
      }
      // Navigation starts a little before the page's time origin; this is close enough.
      const tasks = await page.evaluate(() => (window as unknown as { __tasks: [number, number][] }).__tasks)
      console.log('\nBrowser long tasks (ms from page start, duration):')
      console.log(tasks.map(([at, length]) => `${Math.round(at)}+${Math.round(length)}`).join('  ') || 'none')
      console.log(`\nReady after ${Math.round(readyMs)}ms. The app's longest frame was ${Math.round(frame)}ms.`)
      if (profile) console.log(`CPU profile written to ${profile}`)
    }
    await page.close()
    await Bun.sleep(300)
  }
} finally {
  await browser.close()
  await fixture.stop()
}
