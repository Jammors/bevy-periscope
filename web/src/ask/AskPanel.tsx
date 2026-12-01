import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  Ban,
  Check,
  ChevronRight,
  CircleAlert,
  Copy,
  Loader2,
  RotateCcw,
  Settings2,
  ShieldQuestion,
  Sparkles,
  Square,
  SquarePen,
  X,
} from 'lucide-react'
import { stringifyJson } from '@/brp/json'
import type { Connection } from '@/brp/world'
import { afterStop, ask, type Step, systemPrompt, type Tool, type ToolStep } from '@/ask/agent'
import { type ChatMessage, contextSize, type LlmSettings, listModels, type Usage } from '@/ask/llm'
import { entitiesIn, Markdown } from '@/ask/Markdown'
import { hasSettings, loadSettings, saveSettings } from '@/ask/settings'
import { Hint } from '@/components/Hint'
import { Suggest } from '@/components/Suggest'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useRoute } from '@/lib/route'
import { useToast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { ANY_TYPE, useNotifyWorldChange } from '@/lib/worldChanges'

/** The arguments on one line, like `name: ogre · with: Health`. */
function argsLine(args: Record<string, unknown>) {
  return Object.entries(args)
    .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : stringifyJson(value)}`)
    .join(' · ')
}

/** A short account of how a tool call went. Its result is in the details. */
function resultLine(step: ToolStep) {
  if (step.error) {
    return step.error
  }
  if (step.status === 'declined') {
    return 'You declined'
  }
  if (step.status === 'stopped') {
    // A change stopped while it ran may have been made, and the user should know to check.
    return step.change && step.stoppedWhile === 'running' ? 'Stopped, may have run' : 'Stopped'
  }
  return step.status === 'done' ? 'Done' : undefined
}

const STATUS_ICONS = {
  running: <Loader2 className="size-3.5 animate-spin text-text-tertiary" />,
  waiting: <ShieldQuestion className="size-3.5 text-warning" />,
  done: <Check className="size-3.5 text-success" />,
  failed: <CircleAlert className="size-3.5 text-destructive" />,
  declined: <Ban className="size-3.5 text-text-tertiary" />,
  stopped: <Square className="size-3.5 text-text-tertiary" />,
}

type ToolRowProps = {
  step: ToolStep
  onAnswer: (allow: boolean) => void
}

/** One tool the model used: a line saying what and how it went, which opens to the details. */
function ToolRow({ step, onAnswer }: ToolRowProps) {
  const [open, setOpen] = useState(false)
  const summary = resultLine(step)

  if (step.status === 'waiting') {
    // Takes the focus, so Enter or y allows and n or Esc declines, like Periscope's other confirmations.
    const handleKeys = (event: KeyboardEvent) => {
      if (event.key === 'y') {
        onAnswer(true)
      } else if (event.key === 'n' || event.key === 'Escape') {
        event.preventDefault()
        onAnswer(false)
      }
    }
    return (
      <div role="alertdialog" aria-label="Allow this change?" className="flex flex-col gap-2.5 rounded-lg border border-warning/40 bg-warning-subtle p-3" onKeyDown={handleKeys}>
        <p className="flex items-center gap-2 text-xs font-medium text-warning">
          {STATUS_ICONS.waiting} Allow this change?
        </p>
        <p className="font-mono text-xs break-all">{step.change}</p>
        <div className="flex gap-2">
          <Button size="sm" autoFocus onClick={() => onAnswer(true)}>
            Allow
          </Button>
          <Button size="sm" variant="outline" onClick={() => onAnswer(false)}>
            Decline
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-lg border bg-muted/30 text-xs">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left hover:bg-surface-hover"
        onClick={() => setOpen(!open)}
      >
        {STATUS_ICONS[step.status]}
        <span className="shrink-0 font-medium">{step.change ?? step.name}</span>
        {!step.change && <span className="min-w-0 flex-1 truncate font-mono text-text-tertiary">{argsLine(step.args)}</span>}
        {step.change && <span className="flex-1" />}
        {summary && (
          <span className={cn('max-w-[45%] shrink-0 truncate', step.status === 'failed' ? 'text-destructive' : 'text-text-secondary')}>
            {summary}
          </span>
        )}
        <ChevronRight aria-hidden className={cn('size-3 shrink-0 text-text-tertiary', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t px-2.5 py-2">
          <pre className="max-h-48 overflow-auto font-mono text-[11px] break-all whitespace-pre-wrap text-text-secondary">
            {stringifyJson({ args: step.args, ...(step.error ? { error: step.error } : { result: step.result }) }, 2)}
          </pre>
        </div>
      )}
    </div>
  )
}

/** Rounds a token count to a short form, like 3.2k. */
function tokens(count: number) {
  return count < 1000 ? String(count) : `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`
}

/** Seconds a model has been thinking, ticking while it does. */
function ThinkingFor({ since }: { since: number }) {
  const [now, setNow] = useState(since)
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <>Thinking… {Math.max(0, Math.round((now - since) / 1000))}s</>
}

type AnswerProps = {
  step: Extract<Step, { kind: 'answer' }>
  known: ReadonlySet<string>
  onEntity: (label: string) => void
  onCopy?: () => void
  onRetry?: () => void
}

/** An answer, with its thinking folded away above it, and Copy and Retry once it's done. */
function Answer({ step, known, onEntity, onCopy, onRetry }: AnswerProps) {
  const thinking = step.streaming && step.reasoning !== '' && step.text === ''
  return (
    <div className="group flex flex-col gap-1.5">
      {step.reasoning !== '' && (
        <Collapsible className="text-xs text-text-tertiary">
          <CollapsibleTrigger className="flex cursor-pointer items-center gap-1.5 select-none hover:text-text-secondary">
            {thinking && <Loader2 aria-hidden className="size-3 animate-spin" />}
            {thinking ? (
              <ThinkingFor since={step.startedAt} />
            ) : (
              `Thought for ${Math.max(1, Math.round((step.thoughtMs ?? 0) / 1000))}s`
            )}
          </CollapsibleTrigger>
          <CollapsibleContent hiddenUntilFound>
            <p className="mt-1.5 max-h-64 overflow-y-auto border-l-2 pl-3 whitespace-pre-wrap">{step.reasoning}</p>
          </CollapsibleContent>
        </Collapsible>
      )}
      {step.text ? (
        <Markdown text={step.text} known={known} onEntity={onEntity} />
      ) : (
        step.streaming &&
        !thinking && (
          <p className="flex items-center gap-2 text-xs text-text-tertiary">
            <Loader2 className="size-3.5 animate-spin" /> Waiting for the model…
          </p>
        )
      )}
      {!step.streaming && step.text !== '' && (onCopy || onRetry) && (
        // Faint until hovered, like most chat tools, so they don't crowd the answer.
        <div className="-ml-1.5 flex gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          {onCopy && (
            <Hint text="Copy answer">
              <Button variant="ghost" size="icon-xs" aria-label="Copy answer" onClick={onCopy}>
                <Copy />
              </Button>
            </Hint>
          )}
          {onRetry && (
            <Hint text="Ask again">
              <Button variant="ghost" size="icon-xs" aria-label="Retry" onClick={onRetry}>
                <RotateCcw />
              </Button>
            </Hint>
          )}
        </div>
      )}
    </div>
  )
}

type SettingsFormProps = { settings: LlmSettings; onSave: (settings: LlmSettings) => void; onCancel?: () => void }

/** Where the model runs. Kept in this browser only. */
function SettingsForm({ settings, onSave, onCancel }: SettingsFormProps) {
  const [draft, setDraft] = useState(settings)
  const [models, setModels] = useState<string[]>([])
  const [test, setTest] = useState<{ ok: boolean; message: string }>()

  async function check() {
    setTest(undefined)
    try {
      const found = await listModels(draft)
      setModels(found)
      setTest({ ok: true, message: found.length > 0 ? `Connected. Serving ${found.join(', ')}.` : 'Connected.' })
    } catch (error) {
      setTest({ ok: false, message: error instanceof Error ? error.message : String(error) })
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    onSave({ ...draft, baseUrl: draft.baseUrl.trim(), model: draft.model.trim() })
  }

  const field = (key: 'baseUrl' | 'model' | 'apiKey') => ({
    value: draft[key],
    onChange: (event: { target: { value: string } }) => {
      setDraft({ ...draft, [key]: event.target.value })
      setTest(undefined)
    },
  })

  return (
    <form className="flex flex-col gap-4 p-4" onSubmit={handleSubmit}>
      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-semibold">Your model</p>
        <p className="text-[13px] text-text-secondary">
          Periscope talks to an OpenAI-compatible server, such as llama.cpp's{' '}
          <code className="font-mono">llama-server</code> or vLLM, straight from this page. The server must let the
          model call tools, and the model must support them.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ask-url">Server</Label>
        <Input id="ask-url" className="font-mono text-xs" placeholder="http://localhost:8080/v1" {...field('baseUrl')} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ask-model">Model</Label>
        <Suggest
          id="ask-model"
          className="font-mono text-xs"
          placeholder="The server's default"
          value={draft.model}
          onValueChange={(model) => field('model').onChange({ target: { value: model } })}
          suggestions={models}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ask-key">API key</Label>
        <Input id="ask-key" type="password" autoComplete="off" placeholder="Only if your server needs one" {...field('apiKey')} />
        <p className="text-xs text-text-tertiary">Kept in this browser, and sent only to the server above.</p>
      </div>
      <div className="flex items-start gap-2">
        <Checkbox
          id="ask-thinking"
          checked={draft.thinking}
          onCheckedChange={(checked) => setDraft({ ...draft, thinking: checked })}
        />
        <div className="flex flex-col gap-0.5">
          <Label htmlFor="ask-thinking">Let the model think first</Label>
          <p className="text-xs text-text-tertiary">
            Thinking can help a model plan its lookups, but takes much longer. Models without a
            thinking mode, or that don't support turning it off, ignore this.
          </p>
        </div>
      </div>
      {test && (
        <p role={test.ok ? 'status' : 'alert'} className={cn('text-xs break-all', test.ok ? 'text-success' : 'text-destructive')}>
          {test.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={draft.baseUrl.trim() === ''}>
          Save
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={check}>
          Test connection
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}

// None yet. They're for an MCP server to provide, as a separate project, and the agent and
// this panel are ready for them: tool calls show as steps, and changes wait for the user.
const TOOLS: Tool[] = []

type AskPanelProps = { connection: Connection; open: boolean; onClose: () => void }

/**
 * Ask questions about the running game in plain words. A model on the user's own server
 * answers, using tools that read the world, and asks before any change. Kept mounted while
 * closed, so the conversation survives. The workspace remounts it for a new connection, since
 * a restarted app is a new world.
 */
export function AskPanel({ connection, open, onClose }: AskPanelProps) {
  const { go } = useRoute()
  const notifyChange = useNotifyWorldChange()
  const [settings, setSettings] = useState(loadSettings)
  // Settings show first, until saved once, since the server's address is a guess.
  const [configuring, setConfiguring] = useState(() => !hasSettings())
  const [steps, setSteps] = useState<Step[]>([])
  // The entities the user and tools have named, which are the ones an answer can link.
  const known = useMemo(
    () =>
      entitiesIn(
        steps.flatMap((step) =>
          step.kind === 'question' ? [step.text] : step.kind === 'tool' ? [stringifyJson(step.args), stringifyJson(step.result ?? null)] : [],
        ),
      ),
    [steps],
  )
  const messages = useRef<ChatMessage[]>([])
  const [question, setQuestion] = useState('')
  const [error, setError] = useState<string>()
  const running = useRef<AbortController>(undefined)
  const [busy, setBusy] = useState(false)
  // Resolves the change waiting for an answer, if there is one.
  const answer = useRef<(allow: boolean) => void>(undefined)
  const bottom = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const toast = useToast()
  // How full the context was at the last request, and how big it is, if the server says.
  const [usage, setUsage] = useState<Usage>()
  const [contextTokens, setContextTokens] = useState<number>()
  // Follows new text only while the reader is at the bottom, so scrolling up to read stays put.
  const following = useRef(true)

  // Closing the workspace, or a reconnection remounting this, stops a question in flight.
  useEffect(() => () => running.current?.abort(), [])

  useEffect(() => {
    if (following.current) {
      bottom.current?.scrollIntoView({ block: 'end' })
    }
  }, [steps, error])

  // The context size, which only the server knows.
  useEffect(() => {
    let cancelled = false
    void contextSize(settings).then((size) => !cancelled && setContextTokens(size))
    return () => {
      cancelled = true
    }
  }, [settings])

  useEffect(() => {
    if (open && !configuring) {
      input.current?.focus()
    }
  }, [open, configuring])

  /** Asks a question after `base`, which is the whole conversation unless retrying. */
  async function send(text: string, base: Step[] = steps) {
    const trimmed = text.trim()
    if (trimmed === '' || busy) {
      return
    }
    setQuestion('')
    setError(undefined)
    setBusy(true)
    following.current = true
    const controller = new AbortController()
    // The steps as last published, which say what a stop interrupted.
    let published = base
    running.current = controller
    if (messages.current.length === 0) {
      messages.current = [{ role: 'system', content: systemPrompt(connection, TOOLS.length > 0) }]
    }
    try {
      await ask({
        settings,
        tools: TOOLS,
        messages: messages.current,
        steps: base,
        question: trimmed,
        signal: controller.signal,
        onChange: (state) => {
          messages.current = state.messages
          published = state.steps
          setSteps(state.steps)
          if (state.usage) {
            setUsage(state.usage)
          }
        },
        confirm: () => new Promise<boolean>((resolve) => (answer.current = resolve)),
        onChanged: () => notifyChange(ANY_TYPE),
      })
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(caught instanceof Error ? caught.message : String(caught))
      }
      // Whatever was streaming stops where it is, and tools left waiting or running are marked
      // stopped. After New chat, both are already empty, so this leaves them so.
      messages.current = afterStop(messages.current, published).messages
      setSteps((current) =>
        afterStop([], current).steps.map((step) => (step.kind === 'answer' && step.streaming ? { ...step, streaming: false } : step)),
      )
    } finally {
      answer.current = undefined
      running.current = undefined
      setBusy(false)
    }
  }

  function stop() {
    answer.current?.(false)
    running.current?.abort()
  }

  function restart() {
    stop()
    messages.current = []
    setSteps([])
    setUsage(undefined)
    setError(undefined)
    input.current?.focus()
  }

  /** Asks the last question again, from where the conversation was before it. */
  function retry() {
    const at = steps.findLastIndex((step) => step.kind === 'question')
    const last = steps[at]
    if (last?.kind !== 'question' || busy) {
      return
    }
    messages.current = messages.current.slice(0, last.messageIndex)
    const base = steps.slice(0, at)
    setSteps(base)
    void send(last.text, base)
  }

  async function copyAnswer(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast('Copied the answer')
    } catch {
      toast("Couldn't copy the answer", { error: true })
    }
  }

  function openEntity(label: string) {
    go('entities', { entity: label })
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void send(question)
    } else if (event.key === 'ArrowUp' && question === '') {
      // Brings back the last question to change or ask again, like a shell's history.
      const last = steps.findLast((step) => step.kind === 'question')
      if (last?.kind === 'question') {
        event.preventDefault()
        setQuestion(last.text)
      }
    } else if (event.key === 'Escape') {
      onClose()
    }
  }

  return (
    // Holds the panel's place, so the page narrows to fit it on wide screens, like Watch.
    <div className={cn('shrink-0', open ? 'lg:w-[26rem]' : 'w-0')}>
      <section
        aria-label="Ask"
        hidden={!open}
        className="fixed inset-y-0 right-0 z-40 flex w-[26rem] max-w-[92vw] flex-col border-l bg-card shadow-lg lg:shadow-none"
      >
        <div className="flex items-center gap-2 border-b py-3 pr-2 pl-4">
          <Sparkles aria-hidden className="size-4 shrink-0 text-primary" />
          <span className="text-[15px] font-semibold">Ask</span>
          <span className="min-w-0 truncate font-mono text-xs text-text-tertiary" title={settings.baseUrl}>
            {settings.model || settings.baseUrl.replace(/^https?:\/\//, '')}
          </span>
          <span className="flex-1" />
          <Hint text="New conversation">
            <Button variant="ghost" size="icon-sm" aria-label="New conversation" onClick={restart}>
              <SquarePen />
            </Button>
          </Hint>
          <Hint text="Model settings">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Model settings"
              aria-pressed={configuring}
              onClick={() => setConfiguring(!configuring)}
            >
              <Settings2 />
            </Button>
          </Hint>
          <Hint text="Close (a)">
            <Button variant="ghost" size="icon-sm" aria-label="Close Ask" onClick={onClose}>
              <X />
            </Button>
          </Hint>
        </div>

        {configuring ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <SettingsForm
              settings={settings}
              onSave={(next) => {
                saveSettings(next)
                setSettings(next)
                setConfiguring(false)
              }}
              onCancel={steps.length > 0 ? () => setConfiguring(false) : undefined}
            />
          </div>
        ) : (
          <>
            <div
              aria-live="polite"
              className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
              onScroll={(event) => {
                const { scrollTop, scrollHeight, clientHeight } = event.currentTarget
                following.current = scrollHeight - scrollTop - clientHeight < 40
              }}
            >
              {steps.length === 0 && !error && (
                <div className="flex flex-col gap-2 py-6 text-sm text-text-secondary">
                  <p>Ask your model about Bevy, ECS, or your game's types, which it knows by name.</p>
                  <p>
                    It has no tools yet, so it can't look at entities or values. Those will come from an
                    MCP server.
                  </p>
                </div>
              )}
              {steps.map((step, i) => {
                if (step.kind === 'question') {
                  return (
                    <p key={i} className="ml-8 self-end rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-sm whitespace-pre-wrap">
                      {step.text}
                    </p>
                  )
                }
                if (step.kind === 'tool') {
                  return (
                    <ToolRow
                      key={i}
                      step={step}
                      onAnswer={(allow) => answer.current?.(allow)}
                    />
                  )
                }
                const last = i === steps.length - 1
                return (
                  <Answer
                    key={i}
                    step={step}
                    known={known}
                    onEntity={openEntity}
                    onCopy={() => void copyAnswer(step.text)}
                    onRetry={last && !busy ? retry : undefined}
                  />
                )
              })}
              {error && (
                <div role="alert" className="flex flex-col items-start gap-2 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
                  <p className="break-all">{error}</p>
                  <Button variant="outline" size="xs" onClick={() => setConfiguring(true)}>
                    Model settings
                  </Button>
                </div>
              )}
              <div ref={bottom} />
            </div>

            {usage && (
              // How much of the context the conversation fills, since a small one runs out quickly.
              <Hint text={`${usage.prompt_tokens} tokens in, ${usage.completion_tokens} out at the last request`}>
                <div className="flex items-center gap-2 border-t px-3 pt-2 text-[11px] text-text-tertiary">
                  <span className="font-mono">
                    {tokens(usage.total_tokens)}
                    {contextTokens ? ` of ${tokens(contextTokens)}` : ''} tokens
                  </span>
                  {contextTokens && (
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                      <span
                        className={cn(
                          'block h-full rounded-full',
                          usage.total_tokens / contextTokens > 0.8 ? 'bg-warning' : 'bg-primary/60',
                        )}
                        style={{ width: `${Math.min(100, (usage.total_tokens / contextTokens) * 100)}%` }}
                      />
                    </span>
                  )}
                  {contextTokens && usage.total_tokens / contextTokens > 0.8 && (
                    <Button variant="link" className="h-auto p-0 align-baseline text-[length:inherit] text-warning" onClick={restart}>
                      Start a new conversation
                    </Button>
                  )}
                </div>
              </Hint>
            )}
            <form
              className={cn('flex items-end gap-2 p-3', !usage && 'border-t')}
              onSubmit={(event) => {
                event.preventDefault()
                void send(question)
              }}
            >
              <Textarea
                ref={input}
                aria-label="Question"
                rows={2}
                placeholder="Ask about your game…"
                className="max-h-40 min-h-0 resize-none text-sm"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={handleKeyDown}
              />
              {busy ? (
                <Button type="button" variant="outline" onClick={stop}>
                  Stop
                </Button>
              ) : (
                <Button type="submit" disabled={question.trim() === ''}>
                  Ask
                </Button>
              )}
            </form>
          </>
        )}
      </section>
    </div>
  )
}
