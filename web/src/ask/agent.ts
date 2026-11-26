import type { Connection } from '@/brp/world'
import { type ChatMessage, chat, type LlmSettings, type Reply, splitThinking, type ToolDefinition, type Usage } from '@/ask/llm'
import { parseJson, stringifyJson } from '@/brp/json'
import { isOwnType } from '@/lib/overview'
import { componentTypes } from '@/schema/registry'

/** What the conversation shows: questions, answers as they stream, and each tool the model used. */
export type Step =
  /** `messageIndex` is where the question sits in the messages, so Retry can go back to it. */
  | { kind: 'question'; text: string; messageIndex: number }
  | {
      kind: 'answer'
      text: string
      reasoning: string
      streaming: boolean
      /** When the model started on it, from `performance.now()`, for a thinking clock. */
      startedAt: number
      /** How long the model thought, once it has finished. */
      thoughtMs?: number
    }
  | {
      kind: 'tool'
      id: string
      name: string
      args: Record<string, unknown>
      /** Set for a change, which waits for the user before it runs. */
      change?: string
      status: 'waiting' | 'running' | 'done' | 'failed' | 'declined' | 'stopped'
      /** For a stopped step, what it was doing then, which says whether a change may have run. */
      stoppedWhile?: 'waiting' | 'running'
      result?: unknown
      error?: string
    }

export type ToolStep = Extract<Step, { kind: 'tool' }>

/**
 * What a stopped question leaves, made whole. Stop ends `ask` where it is, so a tool can be
 * left waiting or running, and its call without a reply, which servers refuse on the next
 * question. Those steps are marked stopped, and each unanswered call gets a reply saying so.
 */
export function afterStop(messages: ChatMessage[], steps: Step[]) {
  const stopped = steps.map((step) =>
    step.kind === 'tool' && (step.status === 'waiting' || step.status === 'running')
      ? { ...step, status: 'stopped' as const, stoppedWhile: step.status }
      : step,
  )
  const replied = new Set(messages.flatMap((message) => (message.role === 'tool' ? [message.tool_call_id] : [])))
  const calls = messages.flatMap((message) => (message.role === 'assistant' ? (message.tool_calls ?? []) : []))
  const replies = calls
    .filter(({ id }) => !replied.has(id))
    .map(({ id }): ChatMessage => {
      const step = stopped.find((candidate) => candidate.kind === 'tool' && candidate.id === id)
      const note =
        step?.kind === 'tool' && step.stoppedWhile === 'running'
          ? 'The user stopped this while it ran, so it may or may not have finished.'
          : "The user stopped before this ran, so it didn't."
      return { role: 'tool', tool_call_id: id, content: stringifyJson({ stopped: true, note }) }
    })
  return { messages: replies.length > 0 ? [...messages, ...replies] : messages, steps: stopped }
}

/**
 * A tool the model can call, in the shape MCP gives tools, so an MCP server's tools can be
 * passed in as they are. Periscope has none of its own: they're for an MCP server to provide.
 */
export type Tool = {
  name: string
  description: string
  /** JSON Schema for the arguments, as MCP's `inputSchema`. */
  inputSchema: Record<string, unknown>
  /** MCP's hints. Anything not marked read-only waits for the user before it runs. */
  annotations?: { title?: string; readOnlyHint?: boolean }
  call: (args: Record<string, unknown>) => Promise<unknown>
}

/** Enough rounds for a few lookups and a change, and a stop for a model that loops. */
const MAX_ROUNDS = 12
// Enough of the app to name its types, without crowding a small context.
const PROMPT_TYPES = 60

/**
 * Tells the model what it's helping with, and the names of the game's own types, which come
 * from the registry Periscope already has. Without tools it can't see values, so it's told to
 * say so rather than guess.
 */
export function systemPrompt(connection: Connection, hasTools: boolean) {
  const { registry } = connection
  const own = componentTypes(registry)
    .filter(({ typePath }) => isOwnType(registry, typePath))
    .map(({ shortPath }) => shortPath)
  const resources = Object.values(registry)
    .filter((type) => type?.reflectTypes?.includes('Resource') && isOwnType(registry, type.typePath))
    .map((type) => type!.shortPath)
    .toSorted()
  const names = (list: string[]) =>
    list.slice(0, PROMPT_TYPES).join(', ') + (list.length > PROMPT_TYPES ? `, and ${list.length - PROMPT_TYPES} more` : '')
  return [
    "You help a developer understand and debug their running Bevy game, through Periscope, which reads the game's ECS world over the Bevy Remote Protocol.",
    hasTools
      ? 'Call the tools yourself to look things up. Never tell the user to use a tool, and never guess an entity, a value or a count: check it. Changes wait for the user to allow them, and may be declined.'
      : "You have no tools, so you can't see the world: no entities, values or counts. When asked about them, say you can't look them up yet, rather than guessing. You can still explain Bevy and ECS ideas.",
    'Entities are written like 37v0. Write them that way in answers, so Periscope can link them.',
    'Answer briefly and directly, in plain sentences or a short list.',
    own.length > 0 && `The game's own components: ${names(own)}.`,
    resources.length > 0 && `The game's own resources: ${names(resources)}.`,
  ]
    .filter(Boolean)
    .join('\n')
}

type RunOptions = {
  settings: LlmSettings
  /** What the model may call. Periscope passes none until an MCP server provides them. */
  tools: Tool[]
  /** The conversation so far, as the model sees it, starting with the system prompt. */
  messages: ChatMessage[]
  steps: Step[]
  question: string
  /** `usage` is the last request's token count, which is how full the context is. */
  onChange: (state: { messages: ChatMessage[]; steps: Step[]; usage?: Usage }) => void
  /** Asks the user to allow a change, resolving to their answer. */
  confirm: (step: ToolStep) => Promise<boolean>
  /** Called after a change runs, so the views showing it read the world again. */
  onChanged: () => void
  signal: AbortSignal
}

function parseArguments(text: string): Record<string, unknown> {
  if (text.trim() === '') {
    return {}
  }
  // parseJson keeps integers above 2^53, like entity IDs, exact.
  const parsed = parseJson(text)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Arguments must be a JSON object.')
  }
  return parsed as Record<string, unknown>
}

/**
 * Asks one question: sends it, runs the tools the model calls, and sends their results back,
 * until the model answers without calling any. Changes wait for the user.
 */
export async function ask(options: RunOptions) {
  const { settings, tools, signal } = options
  const definitions: ToolDefinition[] = tools.map(({ name, description, inputSchema }) => ({
    type: 'function',
    function: { name, description, parameters: inputSchema },
  }))
  let messages: ChatMessage[] = [...options.messages, { role: 'user', content: options.question }]
  let steps: Step[] = [
    ...options.steps,
    { kind: 'question', text: options.question, messageIndex: options.messages.length },
  ]
  let usage: Usage | undefined
  const publish = () => options.onChange({ messages, steps, usage })
  const replaceStep = (index: number, step: Step) => {
    steps = steps.with(index, step)
    publish()
  }
  publish()

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const answerAt = steps.length
    const started = performance.now()
    steps = [...steps, { kind: 'answer', text: '', reasoning: '', streaming: true, startedAt: started }]
    publish()
    let thoughtMs: number | undefined
    // Thinking may come apart from the answer, or inside it as <think>, depending on the server.
    const parts = (reply: Reply) => {
      const split = splitThinking(reply.content)
      const reasoning = [reply.reasoning, split.reasoning].filter(Boolean).join('\n\n')
      const stillThinking = split.thinking || (split.text === '' && reply.toolCalls.length === 0 && reasoning !== '')
      if (thoughtMs === undefined && reasoning !== '' && !stillThinking) {
        thoughtMs = performance.now() - started
      }
      return { text: split.text, reasoning }
    }
    const reply = await chat(
      settings,
      messages,
      definitions,
      (partial) => replaceStep(answerAt, { kind: 'answer', ...parts(partial), streaming: true, startedAt: started }),
      signal,
    )
    const { text, reasoning } = parts(reply)
    usage = reply.usage ?? usage
    // An answer that only led to tool calls, with nothing to say, isn't worth showing.
    if (text === '' && reasoning === '' && reply.toolCalls.length > 0) {
      steps = steps.toSpliced(answerAt, 1)
    } else {
      steps = steps.with(answerAt, {
        kind: 'answer',
        text,
        reasoning,
        streaming: false,
        startedAt: started,
        thoughtMs: reasoning === '' ? undefined : (thoughtMs ?? performance.now() - started),
      })
    }
    messages = [
      ...messages,
      {
        role: 'assistant',
        // Without the thinking, which the model doesn't need again and would fill a small context.
        content: text,
        ...(reply.toolCalls.length > 0 && {
          tool_calls: reply.toolCalls.map(({ id, name, arguments: args }) => ({
            id,
            type: 'function' as const,
            function: { name, arguments: args },
          })),
        }),
      },
    ]
    publish()
    if (reply.toolCalls.length === 0) {
      return
    }

    for (const call of reply.toolCalls) {
      // Stopping ends the question, so nothing after it runs or reaches the panel.
      signal.throwIfAborted()
      const at = steps.length
      const tool = tools.find(({ name }) => name === call.name)
      let step: ToolStep = { kind: 'tool', id: call.id, name: call.name, args: {}, status: 'running' }
      steps = [...steps, step]
      const finish = (result: unknown, status: ToolStep['status'], error?: string) => {
        step = { ...step, status, result, error }
        replaceStep(at, step)
        // Sent as the tool returned it, since cutting it here would hide what was left out.
        messages = [...messages, { role: 'tool', tool_call_id: call.id, content: stringifyJson(error ? { error } : result) }]
      }
      try {
        if (!tool) {
          throw new Error(`There's no tool called ${call.name}.`)
        }
        step = { ...step, args: parseArguments(call.arguments) }
        const changes = tool.annotations?.readOnlyHint !== true
        if (changes) {
          step = { ...step, change: `${tool.annotations?.title ?? tool.name} ${stringifyJson(step.args)}`, status: 'waiting' }
          replaceStep(at, step)
          const allowed = await options.confirm(step)
          // Stop declines a change that's waiting, but that isn't the user's answer to it.
          signal.throwIfAborted()
          if (!allowed) {
            finish({ declined: true, note: 'The user declined this change. Ask before trying again.' }, 'declined')
            continue
          }
          step = { ...step, status: 'running' }
          replaceStep(at, step)
        }
        const result = await tool.call(step.args)
        if (changes) {
          options.onChanged()
        }
        signal.throwIfAborted()
        finish(result, 'done')
      } catch (error) {
        if (signal.aborted) {
          throw error
        }
        finish(undefined, 'failed', error instanceof Error ? error.message : String(error))
      }
    }
  }
  steps = [
    ...steps,
    {
      kind: 'answer',
      text: `Stopped after ${MAX_ROUNDS} rounds of lookups without an answer.`,
      reasoning: '',
      streaming: false,
      startedAt: performance.now(),
    },
  ]
  publish()
}
