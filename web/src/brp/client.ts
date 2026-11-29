import { parseJson, stringifyJson } from '@/brp/json'

/** Long enough for a large query on a slow app, since a dead server fails at once. */
const REQUEST_TIMEOUT_MS = 30_000

export const DEFAULT_BRP_URL = 'http://127.0.0.1:15702'

/** A JSON-RPC error returned by the Bevy app. */
export class BrpError extends Error {
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.name = 'BrpError'
    this.code = code
  }
}

type RpcResponse<T> =
  | { result: T; error?: undefined }
  | { error: { code: number; message: string } }

export type CallResult<T> = { ok: true; value: T } | { ok: false; error: BrpError }

export type BrpClient = {
  call<T>(method: string, params?: unknown): Promise<T>
  /**
   * Calls one method once per params value, with results in the same order.
   * These are separate requests because BRP runs a JSON-RPC batch one item per frame.
   * `onResult` hears each one as it arrives, so a view can show results before the last.
   * `inFlight` caps how many are sent at once. BRP answers every request waiting in a frame
   * within that frame, so many heavy queries sent together make one long pause in the app.
   */
  callAll<T>(
    method: string,
    paramsList: unknown[],
    onResult?: (result: CallResult<T>, index: number) => void,
    inFlight?: number,
  ): Promise<CallResult<T>[]>
  /**
   * Calls a `+watch` method and reports each update until `signal` aborts or the
   * stream ends. This uses `fetch` because `EventSource` can't POST.
   */
  watch<T>(
    method: string,
    params: unknown,
    onResult: (result: T) => void,
    signal: AbortSignal,
  ): Promise<void>
}

/** Splits a server-sent event stream into its data payloads, however it was chunked. */
export function createSseParser(onData: (data: string) => void) {
  let buffer = ''
  return (chunk: string) => {
    buffer += chunk
    const events = buffer.split('\n\n')
    buffer = events.pop() ?? ''
    for (const event of events) {
      const data = event
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice('data:'.length).trim())
        .join('\n')
      if (data !== '') {
        onData(data)
      }
    }
  }
}

function readResult<T>(body: RpcResponse<T>) {
  if (body.error) {
    throw new BrpError(body.error.code, body.error.message)
  }
  return body.result
}

export function createBrpClient(url: string, fetchFn: typeof fetch = fetch): BrpClient {
  let nextId = 1

  function post(method: string, params: unknown, signal: AbortSignal) {
    return fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: stringifyJson({ jsonrpc: '2.0', id: nextId++, method, params }),
      signal,
    })
  }

  async function fetchText(method: string, params?: unknown) {
    const response = await post(method, params, AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    return response.text()
  }

  async function call<T>(method: string, params?: unknown) {
    return readResult<T>(parseJson(await fetchText(method, params)) as RpcResponse<T>)
  }

  return {
    call,

    async watch<T>(
      method: string,
      params: unknown,
      onResult: (result: T) => void,
      signal: AbortSignal,
    ) {
      const response = await post(method, params, signal)
      const feed = createSseParser((data) => {
        onResult(readResult<T>(parseJson(data) as RpcResponse<T>))
      })
      const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader()
      for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) {
        feed(next.value)
      }
    },

    async callAll<T>(
      method: string,
      paramsList: unknown[],
      onResult?: (result: CallResult<T>, index: number) => void,
      inFlight = paramsList.length,
    ) {
      const results: CallResult<T>[] = Array.from({ length: paramsList.length })
      let next = 0
      const take = () => {
        if (next >= paramsList.length) return undefined
        const index = next++
        return { index, text: fetchText(method, paramsList[index]) }
      }
      // Each sender sends its next request as soon as the last one's reply has arrived, then
      // parses that reply. Parsing a large reply takes long enough that waiting for it left the
      // app idle between requests.
      const send = async () => {
        for (let current = take(); current; ) {
          let text: string
          try {
            text = await current.text
          } catch (error) {
            // The server can't be reached, so the rest would fail too.
            next = paramsList.length
            throw error
          }
          const following = take()
          try {
            results[current.index] = { ok: true, value: readResult<T>(parseJson(text) as RpcResponse<T>) }
          } catch (error) {
            if (!(error instanceof BrpError)) {
              next = paramsList.length
              // Its result is no longer wanted, and a failure of it shouldn't go unhandled.
              following?.text.catch(() => {})
              throw error
            }
            results[current.index] = { ok: false, error }
          }
          onResult?.(results[current.index], current.index)
          current = following
        }
      }
      await Promise.all(Array.from({ length: Math.min(inFlight, paramsList.length) }, send))
      return results
    },
  }
}
