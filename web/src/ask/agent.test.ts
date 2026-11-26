import { afterEach, describe, expect, test } from 'bun:test'
import type { BrpClient } from '@/brp/client'
import type { Connection } from '@/brp/world'
import type { Registry } from '@/schema/registry'
import { afterStop, ask, type Step, systemPrompt, type Tool } from './agent'
import { DEFAULT_SETTINGS } from './llm'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

type Request = { messages: { role: string; content?: string }[]; tools?: { function: { name: string } }[] }

/** Answers each request to the model with the next scripted stream of deltas. */
function scriptModel(replies: object[][]) {
  const requests: Request[] = []
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    if (!init?.body) {
      return new Response(JSON.stringify({ data: [{ id: 'scripted' }] }))
    }
    requests.push(JSON.parse(String(init.body)))
    const deltas = replies.shift() ?? [{ content: 'out of script' }]
    const body = deltas.map((delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`).join('') + 'data: [DONE]\n\n'
    return new Response(body)
  }) as typeof fetch
  return requests
}

const toolCall = (name: string, args: string) => ({
  tool_calls: [{ index: 0, id: `call-${name}`, function: { name, arguments: args } }],
})

/** Tools in MCP's shape, as an MCP server would provide, which record their calls. */
function fakeTools() {
  const calls: [string, unknown][] = []
  const tool = (name: string, readOnly: boolean, result: unknown): Tool => ({
    name,
    description: name,
    inputSchema: { type: 'object' },
    annotations: { readOnlyHint: readOnly },
    call: async (args) => {
      calls.push([name, args])
      return result
    },
  })
  return { calls, tools: [tool('look', true, { found: 1 }), tool('change', false, { done: true })] }
}

async function run(tools: Tool[], confirm: boolean) {
  let last: { steps: Step[] } = { steps: [] }
  let changed = 0
  await ask({
    settings: DEFAULT_SETTINGS,
    tools,
    messages: [{ role: 'system', content: 'prompt' }],
    steps: [],
    question: 'Who is hurt?',
    onChange: (state) => (last = state),
    confirm: async () => confirm,
    onChanged: () => changed++,
    signal: new AbortController().signal,
  })
  return { steps: last.steps, changed }
}

describe('ask', () => {
  test('without tools, sends none and answers directly', async () => {
    const requests = scriptModel([[{ content: "I can't look that up yet." }]])
    const { steps } = await run([], true)

    expect(requests[0].tools).toBeUndefined()
    expect(steps.map((step) => step.kind)).toEqual(['question', 'answer'])
  })

  test('runs a read-only tool at once, and sends back its result', async () => {
    const { calls, tools } = fakeTools()
    const requests = scriptModel([[toolCall('look', '{"for":"ogre"}')], [{ content: 'The Ogre, 37v0.' }]])
    const { steps } = await run(tools, true)

    expect(calls).toEqual([['look', { for: 'ogre' }]])
    expect(steps.map((step) => step.kind)).toEqual(['question', 'tool', 'answer'])
    expect(requests[0].tools?.map(({ function: { name } }) => name)).toEqual(['look', 'change'])
    expect(requests[1].messages.map(({ role }) => role)).toEqual(['system', 'user', 'assistant', 'tool'])
  })

  test('passes integers above 2^53 to tools exactly', async () => {
    const { calls, tools } = fakeTools()
    scriptModel([[toolCall('look', '{"entity":9007199254740993}')], [{ content: 'Done.' }]])
    await run(tools, true)

    expect(calls).toEqual([['look', { entity: 9007199254740993n }]])
  })

  test('asks before a tool not marked read-only, and tells the model when declined', async () => {
    const { calls, tools } = fakeTools()
    const requests = scriptModel([[toolCall('change', '{"to":1}')], [{ content: 'Left it.' }]])
    const { steps, changed } = await run(tools, false)

    expect(steps[1]).toMatchObject({ status: 'declined', change: 'change {"to":1}' })
    expect(calls).toEqual([])
    expect(changed).toBe(0)
    expect(requests[1].messages.at(-1)?.content).toContain('declined')
  })

  test('runs an allowed change, and says the world changed', async () => {
    const { calls, tools } = fakeTools()
    scriptModel([[toolCall('change', '{}')], [{ content: 'Done.' }]])
    const { changed } = await run(tools, true)

    expect(calls).toEqual([['change', {}]])
    expect(changed).toBe(1)
  })

  test('folds thinking written into the answer away, and keeps it out of the history', async () => {
    const { tools } = fakeTools()
    const requests = scriptModel([
      [{ content: '<think>Look it up.</think>' }, toolCall('look', '{}')],
      [{ content: '<think>Found it.</think>The Ogre.' }],
    ])
    const { steps } = await run(tools, true)

    expect(steps.at(-1)).toMatchObject({ kind: 'answer', text: 'The Ogre.', reasoning: 'Found it.', streaming: false })
    expect(steps[1]).toMatchObject({ kind: 'answer', text: '', reasoning: 'Look it up.' })
    expect(JSON.stringify(requests[1].messages)).not.toContain('Look it up.')
  })

  test('stopping while a change waits ends the question, without running or publishing anything more', async () => {
    const { calls, tools } = fakeTools()
    const requests = scriptModel([[toolCall('change', '{}'), { tool_calls: [{ index: 1, id: 'call-2', function: { name: 'change', arguments: '{}' } }] }]])
    const stop = new AbortController()
    let published = 0
    let confirms = 0
    const asked = ask({
      settings: DEFAULT_SETTINGS,
      tools,
      messages: [{ role: 'system', content: 'prompt' }],
      steps: [],
      question: 'Heal them',
      onChange: () => published++,
      confirm: async () => {
        confirms++
        stop.abort()
        published = 0
        return false
      },
      onChanged: () => {},
      signal: stop.signal,
    })

    await expect(asked).rejects.toThrow()
    expect(confirms).toBe(1)
    expect(published).toBe(0)
    expect(calls).toEqual([])
    expect(requests).toHaveLength(1)
  })

  test('reports an unknown tool to the model instead of stopping', async () => {
    scriptModel([[toolCall('nowhere', '{}')], [{ content: 'Sorry.' }]])
    const { steps } = await run([], true)

    expect(steps[1]).toMatchObject({ status: 'failed', error: "There's no tool called nowhere." })
  })
})

describe('systemPrompt', () => {
  const registry = {
    'game::Health': { shortPath: 'Health', typePath: 'game::Health', kind: 'Struct', crateName: 'game', reflectTypes: ['Component'] },
    'game::Clock': { shortPath: 'Clock', typePath: 'game::Clock', kind: 'Struct', crateName: 'game', reflectTypes: ['Resource'] },
  } as unknown as Registry
  const connection = { client: {} as BrpClient, url: '', methods: new Set(), registry, connectedAt: 0 } as Connection

  test("names the game's types, and without tools says not to guess", () => {
    const prompt = systemPrompt(connection, false)
    expect(prompt).toContain('components: Health')
    expect(prompt).toContain('resources: Clock')
    expect(prompt).toContain("You have no tools, so you can't see the world")
  })

  test('with tools, says to call them', () => {
    expect(systemPrompt(connection, true)).toContain('Call the tools yourself')
  })
})

describe('afterStop', () => {
  const call = (id: string) => ({ id, type: 'function' as const, function: { name: 'change', arguments: '{}' } })
  const tool = (id: string, status: 'waiting' | 'running' | 'done'): Step => ({ kind: 'tool', id, name: 'change', args: {}, change: 'change {}', status })

  test('marks tools left waiting or running as stopped, and answers their calls', () => {
    const messages = [
      { role: 'user' as const, content: 'Heal them' },
      { role: 'assistant' as const, content: '', tool_calls: [call('a'), call('b'), call('c')] },
      { role: 'tool' as const, tool_call_id: 'a', content: '{}' },
    ]
    const stopped = afterStop(messages, [tool('a', 'done'), tool('b', 'running'), tool('c', 'waiting')])

    expect(stopped.steps.map((step) => step.kind === 'tool' && [step.status, step.stoppedWhile])).toEqual([
      ['done', undefined],
      ['stopped', 'running'],
      ['stopped', 'waiting'],
    ])
    const replies = stopped.messages.slice(3)
    expect(replies.map((reply) => reply.role === 'tool' && reply.tool_call_id)).toEqual(['b', 'c'])
    expect(replies[0].content).toContain('may or may not have finished')
    expect(replies[1].content).toContain("didn't")
  })

  test('leaves a finished conversation as it is', () => {
    const messages = [{ role: 'user' as const, content: 'Hi' }, { role: 'assistant' as const, content: 'Hello.' }]
    expect(afterStop(messages, []).messages).toBe(messages)
  })
})
