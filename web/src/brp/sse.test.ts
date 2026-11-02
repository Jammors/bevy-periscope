import { describe, expect, test } from 'bun:test'
import { BrpError, createBrpClient, createSseParser } from './client'

function collect() {
  const seen: string[] = []
  return { seen, feed: createSseParser((data) => seen.push(data)) }
}

describe('createSseParser', () => {
  test('reads each event', () => {
    const { seen, feed } = collect()
    feed('data: {"a":1}\n\ndata: {"a":2}\n\n')
    expect(seen).toEqual(['{"a":1}', '{"a":2}'])
  })

  test('waits for an event split across chunks', () => {
    const { seen, feed } = collect()
    feed('data: {"a"')
    expect(seen).toEqual([])
    feed(':1}\n')
    feed('\n')
    expect(seen).toEqual(['{"a":1}'])
  })

  test('ignores lines that carry no data', () => {
    const { seen, feed } = collect()
    feed(': keep alive\n\n')
    expect(seen).toEqual([])
  })
})

function streaming(...chunks: string[]) {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(new TextEncoder().encode(chunk))
      }
      controller.close()
    },
  })
  return (async () => new Response(body)) as unknown as typeof fetch
}

describe('watch', () => {
  const never = new AbortController().signal

  test('reports each result', async () => {
    const results: unknown[] = []
    const client = createBrpClient(
      'http://test',
      streaming('data: {"result":1}\n\n', 'data: {"result":2}\n\n'),
    )
    await client.watch('a+watch', {}, (result) => results.push(result), never)
    expect(results).toEqual([1, 2])
  })

  test('stops at an error, like an entity that no longer exists', async () => {
    const client = createBrpClient(
      'http://test',
      streaming('data: {"error":{"code":1,"message":"gone"}}\n\n'),
    )
    expect(client.watch('a+watch', {}, () => {}, never)).rejects.toBeInstanceOf(BrpError)
  })
})
