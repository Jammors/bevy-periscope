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
   */
  callAll<T>(method: string, paramsList: unknown[]): Promise<CallResult<T>[]>
}

export function createBrpClient(url: string, fetchFn: typeof fetch = fetch): BrpClient {
  let nextId = 1

  async function call<T>(method: string, params?: unknown) {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: stringifyJson({ jsonrpc: '2.0', id: nextId++, method, params }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const body = parseJson(await response.text()) as RpcResponse<T>
    if (body.error) {
      throw new BrpError(body.error.code, body.error.message)
    }
    return body.result
  }

  return {
    call,

    callAll<T>(method: string, paramsList: unknown[]) {
      return Promise.all(
        paramsList.map(async (params): Promise<CallResult<T>> => {
          try {
            return { ok: true, value: await call<T>(method, params) }
          } catch (error) {
            if (error instanceof BrpError) {
              return { ok: false, error }
            }
            throw error
          }
        }),
      )
    },
  }
}
