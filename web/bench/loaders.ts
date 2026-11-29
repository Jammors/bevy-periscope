// Times each view's loader against the fixture at several world sizes, and how long it
// stalls the app, read from the fixture's longest frame. It calls the same functions the
// views do, so it measures requests and parsing but not rendering; `views.ts` covers that.
//
// From web/: bun bench/loaders.ts [sizes...] [--runs 5] [--only Archetypes,Home] [--out file.json]

import { connect, type Connection, listEntities, listHierarchy, loadResources } from '@/brp/world'
import { loadOverview } from '@/lib/overview'
import { listArchetypes } from '@/map/archetypes'
import { DEFAULT_SOURCE, detectSources, GLOBAL_TRANSFORM } from '@/map/positionSource'
import { listEntityTypes, listSpatial } from '@/map/spatial'
import { longestFrame, median, parseArgs, resetLongestFrame, startFixture } from './fixture'

const LOADERS: { name: string; load: (connection: Connection, size: number) => Promise<unknown> }[] = [
  { name: 'Home', load: ({ client, registry }) => loadOverview(client, registry, []) },
  { name: 'Entities', load: ({ client, registry }) => listEntities(client, registry) },
  { name: 'Resources', load: ({ client }) => loadResources(client) },
  { name: 'Hierarchy', load: ({ client, registry }) => listHierarchy(client, registry) },
  { name: 'Archetypes', load: ({ client }) => listArchetypes(client) },
  { name: 'Spatial', load: ({ client, registry }) => listSpatial(client, registry, DEFAULT_SOURCE) },
  {
    name: 'Spatial types',
    load: ({ client, registry }, size) => listEntityTypes(client, registry, GLOBAL_TRANSFORM, undefined, size),
  },
  { name: 'Position sources', load: ({ client }) => detectSources(client) },
]

type Result = { size: number; loader: string; totalMs: number; longestFrameMs: number }

const { sizes, runs, out, only } = parseArgs(Bun.argv.slice(2), {
  sizes: [1000, 10_000, 50_000],
  runs: 5,
})
const loaders = LOADERS.filter(({ name }) => !only || only.includes(name))
const results: Result[] = []

for (const size of sizes) {
  const fixture = await startFixture(size)
  try {
    const connection = await connect(fixture.client, fixture.url)
    for (const { name, load } of loaders) {
      const times: number[] = []
      const frames: number[] = []
      // The first run warms up the connection and the app's query caches, and isn't counted.
      for (let run = 0; run <= runs; run++) {
        await resetLongestFrame(fixture.client)
        const started = performance.now()
        await load(connection, size)
        const elapsed = performance.now() - started
        // Two frames, so the frame that ran the last request has been recorded.
        await Bun.sleep(40)
        const frame = await longestFrame(fixture.client)
        if (run > 0) {
          times.push(elapsed)
          frames.push(frame)
        }
      }
      const result = { size, loader: name, totalMs: median(times), longestFrameMs: median(frames) }
      results.push(result)
      console.error(`${size} ${name}: ${Math.round(result.totalMs)}ms, longest frame ${Math.round(result.longestFrameMs)}ms`)
    }
  } finally {
    await fixture.stop()
  }
}

const header = `| View | ${sizes.map((size) => `${size.toLocaleString('en')} entities`).join(' | ')} |`
console.log(`\nMedian of ${runs} runs: load time / the app's longest frame (idle is ~16ms)\n`)
console.log(header)
console.log(`| --- |${sizes.map(() => ' --- |').join('')}`)
for (const { name } of loaders) {
  const cells = sizes.map((size) => {
    const result = results.find((item) => item.size === size && item.loader === name)
    return result ? `${Math.round(result.totalMs)}ms / ${Math.round(result.longestFrameMs)}ms` : '–'
  })
  console.log(`| ${name} | ${cells.join(' | ')} |`)
}

if (out) {
  await Bun.write(out, JSON.stringify({ date: new Date().toISOString(), runs, results }, null, 2))
}
