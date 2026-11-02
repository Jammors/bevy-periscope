const REQUEST_TIMEOUT_MS = 5000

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

type RpcError = { code: number; message: string }

type RpcResponse<T> = { id?: number } & ({ result: T; error?: undefined } | { error: RpcError })

export type BatchResult<T> = { ok: true; value: T } | { ok: false; error: BrpError }

export type BrpClient = {
  call<T>(method: string, params?: unknown): Promise<T>
  /** Calls one method once per params value. Results match the order of `paramsList`. */
  batch<T>(method: string, paramsList: unknown[]): Promise<BatchResult<T>[]>
}

export function createBrpClient(url: string, fetchFn: typeof fetch = fetch): BrpClient {
  let nextId = 1

  function toRequest(method: string, params: unknown) {
    return { jsonrpc: '2.0', id: nextId++, method, params }
  }

  async function post(body: unknown) {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    return response.json()
  }

  return {
    async call<T>(method: string, params?: unknown) {
      const body = (await post(toRequest(method, params))) as RpcResponse<T>
      if (body.error) {
        throw new BrpError(body.error.code, body.error.message)
      }
      return body.result
    },

    async batch<T>(method: string, paramsList: unknown[]) {
      if (paramsList.length === 0) {
        return []
      }
      const requests = paramsList.map((params) => toRequest(method, params))
      const responses = (await post(requests)) as RpcResponse<T>[]
      const byId = new Map(responses.map((response) => [response.id, response]))

      return requests.map((request): BatchResult<T> => {
        const response = byId.get(request.id)
        if (!response) {
          return { ok: false, error: new BrpError(0, `No response for ${method}`) }
        }
        return response.error
          ? { ok: false, error: new BrpError(response.error.code, response.error.message) }
          : { ok: true, value: response.result }
      })
    },
  }
}
