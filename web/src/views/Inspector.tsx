import { useCallback } from 'react'
import { describeReadError, entityLabel, inspectEntity, type Connection, type EntityId } from '@/brp/world'
import { ValueView } from '@/components/ValueView'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useLoad } from '@/lib/useLoad'
import { shortName } from '@/schema/registry'

type InspectorProps = { connection: Connection; entity: EntityId }

export function Inspector({ connection, entity }: InspectorProps) {
  const { client, registry } = connection
  const load = useCallback(() => inspectEntity(client, entity), [client, entity])
  const details = useLoad(load)

  if (details.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {details.error}
      </p>
    )
  }
  if (!details.data) {
    return <p className="text-sm text-muted-foreground">Loading…</p>
  }

  const { components, errors } = details.data
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-sm">{entityLabel(entity)}</p>
        <Button variant="outline" size="sm" onClick={details.reload}>
          Refresh
        </Button>
      </div>
      {Object.entries(components)
        .sort(([a], [b]) => shortName(registry, a).localeCompare(shortName(registry, b)))
        .map(([typePath, value]) => (
          <Card key={typePath} size="sm">
            <CardHeader>
              <CardTitle title={typePath}>{shortName(registry, typePath)}</CardTitle>
            </CardHeader>
            <CardContent>
              <ValueView value={value} />
            </CardContent>
          </Card>
        ))}
      {Object.entries(errors).map(([typePath, error]) => (
        <Card key={typePath} size="sm">
          <CardHeader>
            <CardTitle title={typePath}>{shortName(registry, typePath)}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs break-all text-muted-foreground" title={error.message}>
              {describeReadError(error.message)}
            </p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
