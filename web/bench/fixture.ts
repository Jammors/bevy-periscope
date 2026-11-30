import { spawn, type Subprocess } from 'bun'
import type { Page } from '@playwright/test'
import { createBrpClient, type BrpClient } from '@/brp/client'

const BINARY = new URL('../../fixture/target/debug/periscope_fixture', import.meta.url).pathname
const FRAME_STATS = 'periscope_fixture::FrameStats'
/** Away from 15702, so a fixture left running for development isn't disturbed. */
export const BENCH_PORT = 15710

export type Fixture = { url: string; client: BrpClient; stop: () => Promise<void> }

/**
 * Starts the fixture with `entities` entities and waits until it answers and has
 * spawned them. Build it first with `cargo build` in `fixture/`.
 */
export async function startFixture(entities: number, port = BENCH_PORT): Promise<Fixture> {
  const url = `http://127.0.0.1:${port}`
  const child: Subprocess = spawn([BINARY, String(entities), String(port)], {
    stdout: 'ignore',
    stderr: 'ignore',
  })
  const client = createBrpClient(url)
  const deadline = Date.now() + 60_000
  for (;;) {
    try {
      const rows = await client.call<unknown[]>('world.query', { data: {} })
      if (rows.length >= entities) break
    } catch {
      // Not listening yet.
    }
    if (Date.now() > deadline) {
      child.kill()
      throw new Error(`The fixture on ${url} didn't start within a minute`)
    }
    await Bun.sleep(250)
  }
  // Lets startup work finish, so it isn't counted against the first measurement.
  await Bun.sleep(1000)
  return {
    url,
    client,
    stop: async () => {
      child.kill()
      await child.exited
    },
  }
}

/** Starts a new measurement of the app's longest frame. */
export function resetLongestFrame(client: BrpClient) {
  return client.call('world.mutate_resources', { resource: FRAME_STATS, path: '.max_ms', value: 0 })
}

/** The app's longest frame since the last reset, in ms. An idle frame is about 16ms. */
export async function longestFrame(client: BrpClient) {
  const { value } = await client.call<{ value: { max_ms: number } }>('world.get_resources', {
    resource: FRAME_STATS,
  })
  return value.max_ms
}

export function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Reads `--name value` options and the numbers before them, such as `1000 10000 --runs 5`. */
export function parseArgs(args: string[], defaults: { sizes: number[]; runs: number }) {
  const sizes = args.filter((arg, i) => /^\d+$/.test(arg) && !args[i - 1]?.startsWith('--'))
  const option = (name: string) => {
    const index = args.indexOf(`--${name}`)
    return index === -1 ? undefined : args[index + 1]
  }
  return {
    sizes: sizes.length > 0 ? sizes.map(Number) : defaults.sizes,
    runs: Number(option('runs') ?? defaults.runs),
    out: option('out'),
    only: option('only')?.split(','),
  }
}

/**
 * Chromium's launch options. Headless Chromium draws WebGL on the CPU, which makes the Globe
 * far slower than in a browser people use. With `--gpu` among `args`, it draws on this
 * machine's GPU through OpenGL ES instead.
 */
export function launchOptions(args: string[]) {
  return args.includes('--gpu') ? { args: ['--enable-gpu', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] } : {}
}

/** The WebGL renderer a page gets, so a run says whether it drew on the GPU. */
export function webglRenderer(page: Page) {
  return page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return 'no WebGL 2'
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  })
}
