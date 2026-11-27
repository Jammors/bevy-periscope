import { afterEach, describe, expect, test } from 'bun:test'
import { applyDelta, chat, contextSize, DEFAULT_SETTINGS, type Reply, splitEvents, splitThinking } from './llm'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

describe('splitEvents', () => {
  test('takes data lines, and keeps a partial last line for later', () => {
    expect(splitEvents('data: {"a":1}\n\ndata: [DONE]\ndata: {"b"')).toEqual({
      events: ['{"a":1}', '[DONE]'],
      rest: 'data: {"b"',
    })
  })
})

describe('applyDelta', () => {
  test('joins text, thinking and tool calls that arrive in pieces', () => {
    let reply: Reply = { content: '', reasoning: '', toolCalls: [] }
    for (const delta of [
      { reasoning_content: 'Look ' },
      { reasoning: 'it up.' },
      { tool_calls: [{ index: 0, id: 'a', function: { name: 'find_', arguments: '{"na' } }] },
      { tool_calls: [{ index: 0, function: { name: 'entities', arguments: 'me":"x"}' } }] },
      { tool_calls: [{ index: 1, id: 'b', function: { name: 'get_entity', arguments: '{}' } }] },
      { content: 'Done.' },
    ]) {
      reply = applyDelta(reply, delta)
    }
    expect(reply).toEqual({
      content: 'Done.',
      reasoning: 'Look it up.',
      toolCalls: [
        { id: 'a', name: 'find_entities', arguments: '{"name":"x"}' },
        { id: 'b', name: 'get_entity', arguments: '{}' },
      ],
    })
  })
})

describe('splitThinking', () => {
  test('takes a think block out of the answer', () => {
    expect(splitThinking('<think>\nCount them.\n</think>\n\nHealth, 100.')).toEqual({
      reasoning: 'Count them.',
      text: 'Health, 100.',
      thinking: false,
    })
  })

  test('knows a block is still open while it streams', () => {
    expect(splitThinking('<think>Count th')).toEqual({ reasoning: 'Count th', text: '', thinking: true })
  })

  test('takes a closing tag alone, for templates that open the block in the prompt', () => {
    expect(splitThinking('Count them.</think>Health.')).toEqual({ reasoning: 'Count them.', text: 'Health.', thinking: false })
  })

  test('leaves an answer without thinking alone', () => {
    expect(splitThinking('Health.')).toEqual({ reasoning: '', text: 'Health.', thinking: false })
  })
})

describe('contextSize', () => {
  test('is unknown when the lookup fails, rather than kept from before', async () => {
    globalThis.fetch = (async () => new Response('down', { status: 503 })) as unknown as typeof fetch
    expect(await contextSize(DEFAULT_SETTINGS)).toBeUndefined()
  })
})

describe('chat', () => {
  test('names the new model after the server switches, without a reload', async () => {
    let serving = 'model-a'
    const named: string[] = []
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      if (!init?.body) {
        return new Response(JSON.stringify({ data: [{ id: serving }] }))
      }
      const { model } = JSON.parse(String(init.body))
      named.push(model)
      if (model !== serving) {
        return new Response(JSON.stringify({ error: { message: `The model \`${model}\` does not exist.` } }), { status: 404 })
      }
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Hi.' } }] })}\n\ndata: [DONE]\n\n`)
    }) as unknown as typeof fetch
    const settings = { ...DEFAULT_SETTINGS, baseUrl: 'http://localhost:8000/v1' }

    await chat(settings, [], [], () => {})
    serving = 'model-b'
    const reply = await chat(settings, [], [], () => {})
    expect(reply.content).toBe('Hi.')
    expect(named.at(-1)).toBe('model-b')
  })
})
