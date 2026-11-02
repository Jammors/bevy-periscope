import { type FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
    <main className="mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-4 p-4">
      <Card>
        <CardHeader>
          <CardTitle>Bevy Periscope</CardTitle>
          <CardDescription>Connect to a running Bevy app.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="brp-url">BRP URL</Label>
              <Input id="brp-url" value={url} onChange={(event) => setUrl(event.target.value)} />
            </div>
            <Button type="submit" disabled={status.kind === 'connecting'}>
              {status.kind === 'connecting' ? 'Connecting…' : 'Connect'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {status.kind === 'failed' && (
        <Card>
          <CardContent className="flex flex-col gap-2">
            <p role="alert" className="text-sm text-destructive">
              {status.message}
            </p>
            <p className="text-sm text-muted-foreground">The app needs these headers:</p>
            <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{SETUP_SNIPPET}</pre>
          </CardContent>
        </Card>
      )}
    </main>
  )
}
