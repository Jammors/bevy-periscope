// Times how long each view takes to show its content in a real browser, opened straight from
// a link, against the fixture at several world sizes. Unlike `loaders.ts`, this includes the
// browser's limit of about six requests at once per server, other views loading at the same
// time, and rendering. It also counts the BRP requests sent before the view was ready.
//
// Needs Periscope served at http://localhost:5173 (`bun run dev`, or `bun run preview` after a
// build for production timings), since the fixture only allows that origin.
//
// From web/: bun bench/views.ts [sizes...] [--runs 3] [--only Archetypes,Home] [--out file.json]

import { chromium, type Locator, type Page } from '@playwright/test'
import { longestFrame, median, parseArgs, resetLongestFrame, startFixture } from './fixture'

const BASE = 'http://localhost:5173'
/** A view that takes longer than this is reported as timed out. */
const TIMEOUT_MS = 60_000

/**
 * Each view's link, and text that only shows once its data has loaded, or a `locate` for
 * something that text can't pick out.
 */
const VIEWS: {
  name: string
  hash: string
  ready?: RegExp
  testId?: string
  locate?: (page: Page) => Locator
}[] = [
  // The first numbers, then everything read.
  {
    name: 'Home first',
    hash: '#/home',
    locate: (page) => page.getByText('Your entities', { exact: true }).locator('..').getByText(/^\d+$/),
  },
  { name: 'Home', hash: '#/home', ready: /read in \d+ms/ },
  { name: 'Entities', hash: '#/entities', ready: /^\d+ entities in \d+ms$/ },
  { name: 'Resources', hash: '#/resources', ready: /^\d+ of \d+ in \d+ms$/ },
  { name: 'Systems', hash: '#/systems', ready: /\d+ systems, \d+ types/ },
  { name: 'Hierarchy', hash: '#/visualize?mode=hierarchy', ready: /entities in \d+ trees?$/ },
  // The first blocks, which may still be sampling, then the finished map.
  { name: 'Archetypes', hash: '#/visualize?mode=archetypes', ready: /^\d+ archetypes/ },
  {
    name: 'Archetypes done',
    hash: '#/visualize?mode=archetypes',
    ready: /^\d+ archetypes(, estimated from \d+ of \d+ entities)?$/,
  },
  { name: 'Spatial', hash: '#/visualize?mode=spatial', ready: /^\d+ entities plotted$/ },
  {
    name: 'Spatial legend',
    hash: '#/visualize?mode=spatial',
    ready: /^\d+ entities plotted$/,
    testId: 'legend-swatch',
  },
]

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
const views = VIEWS.filter(({ name }) => !only || only.includes(name))

try {
  await fetch(BASE)
} catch {
  console.error(`Nothing is serving Periscope at ${BASE}. Start it with \`bun run dev\` first.`)
  process.exit(1)
}

const browser = await chromium.launch()
const results: Result[] = []

/** Opens a view from a link and times it, from navigation to its content showing. */
async function measure(page: Page, url: string, view: (typeof VIEWS)[number]) {
  let requests = 0
  const count = (request: { url: () => string }) => {
    if (request.url().startsWith(url)) requests++
  }
  page.on('request', count)
  const started = performance.now()
  await page.goto(`${BASE}/?app=${url}${view.hash}`)
  await page.getByRole('button', { name: 'Disconnect' }).waitFor({ timeout: 60_000 })
  const connectMs = performance.now() - started
  const ready = view.locate
    ? view.locate(page).first()
    : view.testId
      ? page.getByTestId(view.testId).first()
      : page.getByText(view.ready!).filter({ visible: true }).first()
  // A large world waits to be asked before reading every entity's types, so ask, as a user would.
  const ask = page.getByRole('button', { name: 'Colour by type' })
  await ready.or(ask).first().waitFor({ timeout: TIMEOUT_MS })
  if (view.testId && (await ask.isVisible())) {
    await ask.click()
    await ready.waitFor({ timeout: TIMEOUT_MS })
  }
  const readyMs = performance.now() - started
  page.off('request', count)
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
        const timing = await measure(page, fixture.url, view).catch(() => ({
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

console.log(`\nMedian of ${runs} runs: time from opening the link until the view shows its data`)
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
