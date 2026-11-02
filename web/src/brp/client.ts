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

type RpcResponse<T> =
  | { result: T; error?: undefined }
  | { error: { code: number; message: string } }

type Discovery = { methods: { name: string }[] }

export type BrpClient = {
  call<T>(method: string, params?: unknown): Promise<T>
}

export function createBrpClient(url: string, fetchFn: typeof fetch = fetch): BrpClient {
  let nextId = 1

  return {
    async call<T>(method: string, params?: unknown) {
      const response = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      const body = (await response.json()) as RpcResponse<T>
      if (body.error) {
        throw new BrpError(body.error.code, body.error.message)
      }
      return body.result
    },
  }
}

export type Connection = {
  methods: Set<string>
  resources: string[]
}

/** Confirms a BRP server is reachable and reports what it supports. */
export async function connect(client: BrpClient): Promise<Connection> {
  const [discovery, resources] = await Promise.all([
    client.call<Discovery>('rpc.discover'),
    client.call<string[]>('world.list_resources'),
  ])
  return { methods: new Set(discovery.methods.map((method) => method.name)), resources }
}
