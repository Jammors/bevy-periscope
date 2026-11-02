import { useCallback, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { describeReadError, listResources, type Connection, type ResourceEntry } from '@/brp/world'
import { ValueView } from '@/components/ValueView'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { useLoad } from '@/lib/useLoad'
import { cn } from '@/lib/utils'
import { type CrateGroup, groupByCrate, matchesName, type Registry, shortName } from '@/schema/registry'

type CrateSectionProps = {
  group: CrateGroup<ResourceEntry>
  registry: Registry
  searching: boolean
}

/** Engine crates start collapsed, and a search expands any section with a match. */
function CrateSection({ group, registry, searching }: CrateSectionProps) {
  const [expanded, setExpanded] = useState(!group.engine)
  const open = searching || expanded

  return (
    <Collapsible open={open} onOpenChange={setExpanded} className="flex flex-col gap-2">
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="self-start" />}>
        <ChevronRight className={cn('size-4 transition-transform', open && 'rotate-90')} />
        <span className="font-mono">{group.crate}</span>
        <span className="text-muted-foreground">({group.items.length})</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid items-start gap-3 md:grid-cols-2">
        {group.items.map((resource) => (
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
                <p className="text-xs break-all text-muted-foreground" title={resource.error}>
                  {describeReadError(resource.error)}
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function Resources({ connection }: { connection: Connection }) {
  const { client, registry } = connection
  const load = useCallback(() => listResources(client), [client])
  const resources = useLoad(load)
  const [search, setSearch] = useState('')

  const sorted = useMemo(
    () =>
      (resources.data ?? []).toSorted((a, b) =>
        shortName(registry, a.typePath).localeCompare(shortName(registry, b.typePath)),
      ),
    [resources.data, registry],
  )
  const visible = sorted.filter((resource) => matchesName(registry, resource.typePath, search))
  const groups = groupByCrate(registry, visible)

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
        <p className="shrink-0 text-sm text-muted-foreground">
          {resources.status === 'loading' ? 'Loading…' : `${visible.length} of ${sorted.length}`}
        </p>
        <Input
          aria-label="Search resources"
          className="max-w-sm"
          placeholder="Search resources"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button variant="outline" size="sm" onClick={resources.reload}>
          Refresh
        </Button>
      </div>
      {resources.status !== 'loading' && visible.length === 0 && (
        <p className="text-sm text-muted-foreground">No resources match this search.</p>
      )}
      {groups.map((group) => (
        <CrateSection
          key={group.crate}
          group={group}
          registry={registry}
          searching={search.trim() !== ''}
        />
      ))}
    </div>
  )
}
