// Times how long each view takes to show its content in a real browser, opened straight from
// a link, against the fixture at several world sizes. Unlike `loaders.ts`, this includes the
// browser's limit of about six requests at once per server, other views loading at the same
// time, and rendering. It also counts the BRP requests sent before the view was ready.
//
// Needs Periscope served at http://localhost:15700 (`bun run dev`, or `bun run preview` after a
// build for production timings), since the fixture only allows that origin.
//
// From web/: bun bench/views.ts [sizes...] [--runs 3] [--only Archetypes,Home] [--out file.json] [--gpu]

import { chromium, type Page } from '@playwright/test'
import { type Fixture, launchOptions, longestFrame, median, parseArgs, resetLongestFrame, startFixture } from './fixture'
import { type Shown, waitUntilShown } from './ready'

/** A view that takes longer than this is reported as timed out. */
const TIMEOUT_MS = 60_000

/** Each view's link, and what only shows once its data has loaded. */
const VIEWS: { name: string; hash: string; ready: Shown; askForTypes?: boolean }[] = [
  // The first numbers, then everything read.
  { name: 'Home first', hash: '#/home', ready: { near: 'Your entities', text: /^\d+$/ } },
  { name: 'Home', hash: '#/home', ready: { text: /read in \d+ms/ } },
  // The first rows, which on a large world arrive in parts, then all of them.
  { name: 'Entities first', hash: '#/entities', ready: { text: /^\d+ entities (so far…|in \d+ms)$/ } },
  { name: 'Entities', hash: '#/entities', ready: { text: /^\d+ entities in \d+ms$/ } },
  { name: 'Resources', hash: '#/resources', ready: { text: /^\d+ of \d+ in \d+ms$/ } },
  { name: 'Systems', hash: '#/systems', ready: { text: /\d+ systems, \d+ types/ } },
  { name: 'Hierarchy first', hash: '#/visualize?mode=hierarchy', ready: { text: /^\d+ entities (so far…|in \d+ trees?)$/ } },
  { name: 'Hierarchy', hash: '#/visualize?mode=hierarchy', ready: { text: /entities in \d+ trees?$/ } },
  // The first blocks, which may still be sampling, then the finished map.
  { name: 'Archetypes', hash: '#/visualize?mode=archetypes', ready: { text: /^\d+ archetypes/ } },
  {
    name: 'Archetypes done',
    hash: '#/visualize?mode=archetypes',
    ready: { text: /^\d+ archetypes(, estimated from \d+ of \d+ entities)?$/ },
  },
  // The first points, which on a large world arrive in parts, then all of them.
  { name: 'Spatial first', hash: '#/visualize?mode=spatial', ready: { text: /^\d+ entities (so far…|plotted)/ } },
  // Every position read. Names and parent links can still be arriving.
  { name: 'Spatial', hash: '#/visualize?mode=spatial', ready: { text: /^\d+ entities plotted/ } },
  // The types alone, asked for once Spatial has finished reading, as a user would, and timed
  // from the click. Asked for at once, they shared the app's frames with the names still
  // arriving, which made those frames longer than either makes alone.
  {
    name: 'Spatial legend',
    hash: '#/visualize?mode=spatial',
    ready: { testId: 'legend-swatch' },
    askForTypes: true,
  },
]

/** How long Periscope must send nothing to the app before a load counts as finished. */
const QUIET_MS = 300

type Result = {
  size: number
  view: string
  connectMs: number
  readyMs: number
  requests: number
  longestFrameMs: number
}

const { sizes, runs, out, only } = parseArgs(Bun.argv.slice(2), {
  sizes: [1000, 10_000, 50_000],
  runs: 3,
})
const BASE = 'http://localhost:15700'
const views = VIEWS.filter(({ name }) => !only || only.includes(name))

try {
  await fetch(BASE)
} catch {
  console.error(`Nothing is serving Periscope at ${BASE}. Start it with \`bun run dev\` first.`)
  process.exit(1)
}

const browser = await chromium.launch(launchOptions(Bun.argv.slice(2)))
const results: Result[] = []

/** Opens a view from a link and times it, from navigation to its content showing. */
async function measure(page: Page, fixture: Fixture, view: (typeof VIEWS)[number]) {
  const { url } = fixture
  let requests = 0
  let inFlight = 0
  let lastActive = performance.now()
  const count = (request: { url: () => string }) => {
    if (!request.url().startsWith(url)) return
    requests++
    inFlight++
    lastActive = performance.now()
  }
  const done = (request: { url: () => string }) => {
    if (!request.url().startsWith(url)) return
    inFlight--
    lastActive = performance.now()
  }
  page.on('request', count)
  page.on('requestfinished', done)
  page.on('requestfailed', done)
  const started = performance.now()
  await page.goto(`${BASE}/?app=${url}${view.hash}`)
  await waitUntilShown(page, [{ text: /^Disconnect$/ }])
  const connectMs = performance.now() - started
  // A large world waits to be asked before reading every entity's types, so ask, as a user would.
  const ask = { text: /^Colour by type$/ }
  const shown = await waitUntilShown(page, view.askForTypes ? [view.ready, ask] : [view.ready], TIMEOUT_MS)
  let from = started
  if (shown === 1) {
    const deadline = performance.now() + TIMEOUT_MS
    while ((inFlight > 0 || performance.now() - lastActive < QUIET_MS) && performance.now() < deadline) {
      await Bun.sleep(50)
    }
    await resetLongestFrame(fixture.client)
    requests = 0
    from = performance.now()
    await page.getByRole('button', { name: 'Colour by type' }).click()
    await waitUntilShown(page, [view.ready], TIMEOUT_MS)
  }
  const readyMs = performance.now() - from
  page.off('request', count)
  page.off('requestfinished', done)
  page.off('requestfailed', done)
  return { connectMs, readyMs, requests }
}

for (const size of sizes) {
  const fixture = await startFixture(size)
  try {
    for (const view of views) {
      const samples: Omit<Result, 'size' | 'view'>[] = []
      // The first run fills the browser's cache with Periscope's own files, and isn't counted.
      for (let run = 0; run <= runs; run++) {
        const page = await browser.newPage()
        await resetLongestFrame(fixture.client)
        const timing = await measure(page, fixture, view).catch(() => ({
          connectMs: Infinity,
          readyMs: Infinity,
          requests: 0,
        }))
        const frame = await longestFrame(fixture.client)
        await page.close()
        // Lets requests from the closed page drain, so they don't slow the next run.
        await Bun.sleep(300)
        if (run > 0) samples.push({ ...timing, longestFrameMs: frame })
      }
      const pick = (key: keyof (typeof samples)[number]) => median(samples.map((sample) => sample[key]))
      const result: Result = {
        size,
        view: view.name,
        connectMs: pick('connectMs'),
        readyMs: pick('readyMs'),
        requests: pick('requests'),
        longestFrameMs: pick('longestFrameMs'),
      }
      results.push(result)
      console.error(
        `${size} ${view.name}: ready ${Math.round(result.readyMs)}ms (connected ${Math.round(result.connectMs)}ms), ` +
          `${result.requests} requests, longest frame ${Math.round(result.longestFrameMs)}ms`,
      )
    }
  } finally {
    await fixture.stop()
  }
}
await browser.close()

console.log(`\nMedian of ${runs} runs: time from opening the link until the view shows its data, or for the legend, from asking for it`)
console.log(`(requests sent by then, and the app's longest frame; idle is ~16ms)\n`)
console.log(`| View | ${sizes.map((size) => `${size.toLocaleString('en')} entities`).join(' | ')} |`)
console.log(`| --- |${sizes.map(() => ' --- |').join('')}`)
for (const { name } of views) {
  const cells = sizes.map((size) => {
    const result = results.find((item) => item.size === size && item.view === name)
    if (!result) return '–'
    if (!Number.isFinite(result.readyMs)) return `timed out after ${TIMEOUT_MS / 1000}s`
    return `${Math.round(result.readyMs)}ms, ${result.requests} req, ${Math.round(result.longestFrameMs)}ms frame`
  })
  console.log(`| ${name} | ${cells.join(' | ')} |`)
}

if (out) {
  await Bun.write(out, JSON.stringify({ date: new Date().toISOString(), base: BASE, runs, results }, null, 2))
}
