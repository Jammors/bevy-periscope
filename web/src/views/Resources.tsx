import { useCallback, useMemo } from 'react'
import { listResources, type Connection } from '@/brp/world'
import { ValueView } from '@/components/ValueView'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useLoad } from '@/lib/useLoad'
import { shortName } from '@/schema/registry'

export function Resources({ connection }: { connection: Connection }) {
  const { client, registry } = connection
  const load = useCallback(() => listResources(client), [client])
  const resources = useLoad(load)

  const sorted = useMemo(
    () =>
      (resources.data ?? []).toSorted((a, b) =>
        shortName(registry, a.typePath).localeCompare(shortName(registry, b.typePath)),
      ),
    [resources.data, registry],
  )

  if (resources.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {resources.error}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {resources.status === 'loading' ? 'Loading…' : `${sorted.length} resources`}
        </p>
        <Button variant="outline" size="sm" onClick={resources.reload}>
          Refresh
        </Button>
      </div>
      <div className="grid items-start gap-3 md:grid-cols-2">
        {sorted.map((resource) => (
          <Card key={resource.typePath} size="sm">
            <CardHeader>
              <CardTitle title={resource.typePath}>
                {shortName(registry, resource.typePath)}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {resource.error === undefined ? (
                <ValueView value={resource.value} />
              ) : (
                <p className="text-xs break-all text-muted-foreground">{resource.error}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
