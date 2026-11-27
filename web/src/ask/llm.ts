// Talks to an OpenAI-compatible chat API, such as llama.cpp's llama-server, straight from
// the browser. Nothing goes through a service of Periscope's own.

export type LlmSettings = {
  /** Up to and including `/v1`, like `http://localhost:8080/v1`. */
  baseUrl: string
  /** Empty uses the first model the server lists. llama-server ignores it, but vLLM needs it. */
  model: string
  /** Sent as a bearer token, only if set. */
  apiKey: string
  /**
   * Whether the model may think before answering. Off asks the chat template not to, which
   * Qwen3 and similar models honour and others ignore. Small models answer far faster without.
   */
  thinking: boolean
}

export const DEFAULT_SETTINGS: LlmSettings = {
  baseUrl: 'http://localhost:8080/v1',
  model: '',
  apiKey: '',
  thinking: true,
}

export type ToolCall = { id: string; name: string; arguments: string }

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export type ToolDefinition = {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

/** What the model sent back in one turn: text, any thinking it showed, and tool calls. */
export type Usage = { prompt_tokens: number; completion_tokens: number; total_tokens: number }

/** What the model sent back in one turn. `usage` comes last, from servers that report it. */
export type Reply = { content: string; reasoning: string; toolCalls: ToolCall[]; usage?: Usage }

type Delta = {
  content?: string | null
  // llama.cpp and older vLLM send thinking as reasoning_content, newer vLLM as reasoning.
  reasoning_content?: string | null
  reasoning?: string | null
  tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[]
}

/** Builds up a reply from streamed deltas. Tool calls arrive in pieces, by index. */
export function applyDelta(reply: Reply, delta: Delta): Reply {
  const toolCalls = [...reply.toolCalls]
  for (const piece of delta.tool_calls ?? []) {
    const current = toolCalls[piece.index] ?? { id: '', name: '', arguments: '' }
    toolCalls[piece.index] = {
      id: piece.id ?? current.id,
      name: current.name + (piece.function?.name ?? ''),
      arguments: current.arguments + (piece.function?.arguments ?? ''),
    }
  }
  return {
    ...reply,
    content: reply.content + (delta.content ?? ''),
    reasoning: reply.reasoning + (delta.reasoning_content ?? delta.reasoning ?? ''),
    toolCalls,
  }
}

/** Splits a server-sent event stream into its `data:` payloads, keeping a partial last line. */
export function splitEvents(buffer: string): { events: string[]; rest: string } {
  const lines = buffer.split('\n')
  const rest = lines.pop() ?? ''
  const events = lines
    .map((line) => line.trim())
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).trim())
  return { events, rest }
}

function headers(settings: LlmSettings) {
  return {
    'Content-Type': 'application/json',
    ...(settings.apiKey && { Authorization: `Bearer ${settings.apiKey}` }),
  }
}

function url(settings: LlmSettings, path: string) {
  return `${settings.baseUrl.replace(/\/+$/, '')}${path}`
}

/**
 * Explains a failed request. A browser can't tell a server that's down from one refusing this
 * page's origin, so this names both, and vLLM's flag, since vLLM refuses every origin by default.
 */
function unreachable(settings: LlmSettings) {
  return new Error(
    `Couldn't reach ${settings.baseUrl}. Check the server is running there and allows requests from ${window.location.origin}. vLLM needs --allowed-origins for that.`,
  )
}

async function failure(response: Response) {
  const text = await response.text()
  try {
    const { error } = JSON.parse(text)
    return new Error(typeof error === 'string' ? error : (error?.message ?? text))
  } catch {
    return new Error(text || `The server answered ${response.status}.`)
  }
}

/**
 * Sends the conversation and streams the reply, calling `onUpdate` as it grows, so text
 * shows while a slow local model is still writing.
 */
export async function chat(
  settings: LlmSettings,
  messages: ChatMessage[],
  tools: ToolDefinition[],
  onUpdate: (reply: Reply) => void,
  signal?: AbortSignal,
): Promise<Reply> {
  async function send(model: string | undefined) {
    try {
      return await fetch(url(settings, '/chat/completions'), {
        method: 'POST',
        headers: headers(settings),
        signal,
        body: JSON.stringify({
          ...(model && { model }),
          messages,
          // Left out when there are none, since some servers refuse an empty list.
          ...(tools.length > 0 && { tools }),
          stream: true,
          // Asks for token counts in the last chunk, so the panel can show how full the context is.
          stream_options: { include_usage: true },
          ...(!settings.thinking && { chat_template_kwargs: { enable_thinking: false } }),
        }),
      })
    } catch (error) {
      if (signal?.aborted) {
        throw error
      }
      throw unreachable(settings)
    }
  }

  const model = settings.model || (await defaultModel(settings))
  let response = await send(model)
  if (!response.ok && !settings.model && model !== undefined) {
    // The server may have been restarted with another model since this one was looked up.
    defaults.delete(settings.baseUrl)
    const current = await defaultModel(settings)
    if (current !== model) {
      response = await send(current)
    }
  }
  if (!response.ok || !response.body) {
    throw await failure(response)
  }

  let reply: Reply = { content: '', reasoning: '', toolCalls: [] }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) {
      break
    }
    const { events, rest } = splitEvents(buffer + value)
    buffer = rest
    for (const event of events) {
      if (event === '[DONE]') {
        continue
      }
      const chunk = JSON.parse(event)
      const delta = chunk.choices?.[0]?.delta
      if (delta) {
        reply = applyDelta(reply, delta)
      }
      if (chunk.usage) {
        reply = { ...reply, usage: chunk.usage }
      }
      onUpdate(reply)
    }
  }
  return reply
}

// Looked up once per server, rather than before every request.
const defaults = new Map<string, string | undefined>()

/**
 * The first model the server lists, for settings that name none. vLLM refuses a request
 * without one. A server that can't list them gets none, and may still answer. A failed
 * lookup isn't kept, since the server may only have been starting up.
 */
async function defaultModel(settings: LlmSettings) {
  if (!defaults.has(settings.baseUrl)) {
    try {
      defaults.set(settings.baseUrl, (await listModels(settings))[0])
    } catch {
      return undefined
    }
  }
  return defaults.get(settings.baseUrl)
}

/**
 * Separates thinking a model wrote into its answer, as `<think>…</think>`, which happens when
 * the server doesn't split it out itself. Some templates open the block in the prompt, so a
 * lone `</think>` ends thinking too. `thinking` is true while a block is still open.
 */
export function splitThinking(content: string): { reasoning: string; text: string; thinking: boolean } {
  const open = content.indexOf('<think>')
  const close = content.indexOf('</think>')
  if (open === -1 && close === -1) {
    return { reasoning: '', text: content, thinking: false }
  }
  const start = open === -1 ? 0 : open + '<think>'.length
  if (close === -1) {
    return { reasoning: content.slice(start).trim(), text: content.slice(0, Math.max(open, 0)).trim(), thinking: true }
  }
  return {
    reasoning: content.slice(start, close).trim(),
    text: (content.slice(0, Math.max(open, 0)) + content.slice(close + '</think>'.length)).trim(),
    thinking: false,
  }
}

/** The models the server offers, and the context size of the first, if the server says. */
export async function describeModels(settings: LlmSettings): Promise<{ models: string[]; contextTokens?: number }> {
  let response: Response
  try {
    response = await fetch(url(settings, '/models'), { headers: headers(settings) })
  } catch {
    throw unreachable(settings)
  }
  if (!response.ok) {
    throw await failure(response)
  }
  // vLLM says max_model_len. llama-server says n_ctx under meta, or its training size.
  const { data } = (await response.json()) as {
    data?: { id: string; max_model_len?: number; meta?: { n_ctx?: number; n_ctx_train?: number } }[]
  }
  const first = data?.[0]
  return {
    models: (data ?? []).map(({ id }) => id),
    contextTokens: first?.max_model_len ?? first?.meta?.n_ctx ?? first?.meta?.n_ctx_train,
  }
}

/** The context size the server reports, for the context meter. Unknown if the lookup fails. */
export async function contextSize(settings: LlmSettings): Promise<number | undefined> {
  try {
    return (await describeModels(settings)).contextTokens
  } catch {
    return undefined
  }
}

/** The models the server offers. llama-server lists the one it loaded. */
export async function listModels(settings: LlmSettings): Promise<string[]> {
  return (await describeModels(settings)).models
}
