import { type FormEvent, useState } from 'react'
import { Console, Eyebrow, Pill } from '@/components/Console'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { BrpError, createBrpClient, DEFAULT_BRP_URL } from '@/brp/client'
import { connect, type Connection } from '@/brp/world'

type Status = { kind: 'idle' } | { kind: 'connecting' } | { kind: 'failed'; message: string }

const SETUP_SNIPPET = `RemoteHttpPlugin::default()
    .with_header("Access-Control-Allow-Origin", "${window.location.origin}")
    .with_header("Access-Control-Allow-Headers", "Content-Type")`

export function Connect({ onConnected }: { onConnected: (connection: Connection) => void }) {
  const [url, setUrl] = useState(DEFAULT_BRP_URL)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setStatus({ kind: 'connecting' })
    try {
      onConnected(await connect(createBrpClient(url), url))
    } catch (error) {
      const message =
        error instanceof BrpError
          ? error.message
          : `Could not reach ${url}. Check the app is running and allows this origin.`
      setStatus({ kind: 'failed', message })
    }
  }

  return (
    <main className="relative mx-auto flex min-h-svh max-w-7xl flex-col justify-center gap-10 px-4 py-12 md:px-8">
      <div className="absolute top-4 right-4 md:right-8">
        <ThemeToggle />
      </div>
      <header className="flex max-w-3xl flex-col gap-5">
        <Eyebrow>Bevy Remote Protocol · Local</Eyebrow>
        <h1 className="text-[44px]/[1.02] font-semibold tracking-[-0.035em] md:text-[68px]/[1.02]">
          See your world
          <br />
          while it runs.
        </h1>
        <p className="max-w-xl text-[19px]/7 text-text-secondary">
          Inspect, query and edit the components and resources of a running Bevy app.
        </p>
      </header>

      <Console
        header={
          <>
            <span className="flex-1 text-[15px] font-semibold">Connect to an app</span>
            <Pill>LOCAL</Pill>
          </>
        }
        aside={
          <div className="flex flex-col gap-2 p-5">
            <p className="text-sm font-semibold">Set up your app</p>
            <p className="text-[13px] text-text-secondary">Your Bevy app needs these headers:</p>
            <pre className="rounded-md bg-muted p-3 font-mono text-xs/[18px] break-all whitespace-pre-wrap">
              {SETUP_SNIPPET}
            </pre>
          </div>
        }
      >
        <form className="flex flex-col gap-4 p-5" onSubmit={handleSubmit}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="brp-url">BRP URL</Label>
            <Input
              id="brp-url"
              className="h-12 font-mono"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </div>
          <div>
            <Button type="submit" className="h-12 px-6" disabled={status.kind === 'connecting'}>
              {status.kind === 'connecting' ? 'Connecting…' : 'Connect'}
            </Button>
          </div>
          {status.kind === 'failed' && (
            <p role="alert" className="text-sm text-destructive">
              {status.message}
            </p>
          )}
        </form>
      </Console>
    </main>
  )
}
