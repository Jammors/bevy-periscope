import { useCallback, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import {
  describeAddError,
  describeReadError,
  insertResource,
  loadResources,
  removeResource,
  type Connection,
  type ResourceEntry,
} from '@/brp/world'
import { AddValueForm } from '@/components/AddValueForm'
import { ConfirmButton } from '@/components/ConfirmButton'
import { Console } from '@/components/Console'
import { EditableValue } from '@/components/EditableValue'
import { SearchBar } from '@/components/SearchBar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useLoad } from '@/lib/useLoad'
import { defaultValue } from '@/schema/edit'
import { cn } from '@/lib/utils'
import { type CrateGroup, groupByCrate, matchesName, shortName } from '@/schema/registry'

type CrateSectionProps = {
  group: CrateGroup<ResourceEntry>
  connection: Connection
  searching: boolean
  onSaved: () => void
}

/** Engine crates start collapsed, and a search expands any section with a match. */
function CrateSection({ group, connection, searching, onSaved }: CrateSectionProps) {
  const { client, registry, methods } = connection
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
          <Card key={resource.typePath} size="sm" className="bg-muted/50">
            <CardHeader>
              <CardTitle title={resource.typePath}>
                {shortName(registry, resource.typePath)}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {resource.error === undefined ? (
                <EditableValue
                  client={client}
                  registry={registry}
                  target={{ resource: resource.typePath }}
                  typePath={resource.typePath}
                  name={shortName(registry, resource.typePath)}
                  value={resource.value}
                  readOnly={!methods.has('world.mutate_resources')}
                  onSaved={onSaved}
                />
              ) : (
                <p className="text-xs break-all text-muted-foreground" title={resource.error}>
                  {describeReadError(resource.error)}
                </p>
              )}
              {methods.has('world.remove_resources') && (
                <ConfirmButton
                  label={`Remove ${shortName(registry, resource.typePath)}`}
                  title={`Remove ${shortName(registry, resource.typePath)}?`}
                  description="This removes the resource from the running app. Systems that need it may stop working or panic."
                  onConfirm={() => removeResource(client, resource.typePath)}
                  onDone={onSaved}
                />
              )}
            </CardContent>
          </Card>
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function Resources({ connection, active }: { connection: Connection; active: boolean }) {
  const { client, registry, methods } = connection
  const load = useCallback(() => loadResources(client), [client])
  const resources = useLoad(load)
  const [search, setSearch] = useState('')

  const sorted = useMemo(
    () =>
      (resources.data?.entries ?? []).toSorted((a, b) =>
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

  const absent = resources.data?.absent ?? []
  const unreadable = sorted.filter((resource) => resource.error !== undefined).length

  return (
    <div className="flex flex-col gap-6">
    <SearchBar
      label="Search resources"
      placeholder="Search resources…"
      value={search}
      onChange={setSearch}
      shortcut={active}
      className="mx-auto max-w-160"
    />
    <Console
      header={
        <>
          <span className="text-[15px] font-semibold">Resources</span>
          <p className="shrink-0 text-[13px] text-text-secondary">
            {resources.status === 'loading' ? 'Loading…' : `${visible.length} of ${sorted.length}`}
          </p>
          <Button variant="outline" size="sm" className="ml-auto" onClick={resources.reload}>
            Refresh
          </Button>
        </>
      }
      stats={[
        { label: 'In the world', value: sorted.length },
        { label: 'Crates', value: groupByCrate(registry, sorted).length },
        {
          label: "Can't be read",
          value: unreadable,
          note: unreadable > 0 ? 'no serde support' : undefined,
          alert: true,
        },
      ]}
    >
      <div className="flex flex-col gap-3 p-4">
        {resources.status !== 'loading' && visible.length === 0 && (
          <p className="text-sm text-text-secondary">No resources match this search.</p>
        )}
        {groups.map((group) => (
          <CrateSection
            key={group.crate}
            group={group}
            connection={connection}
            searching={search.trim() !== ''}
            onSaved={resources.reload}
          />
        ))}
        {absent.length > 0 && methods.has('world.insert_resources') && (
          <div className="max-w-md pt-2">
            <AddValueForm
              label="Add resource"
              options={absent.map((typePath) => ({
                typePath,
                shortPath: shortName(registry, typePath),
              }))}
              resolve={(text) =>
                absent.find((path) => path === text || shortName(registry, path) === text)
              }
              template={(typePath) => defaultValue(registry, typePath)}
              onAdd={(typePath, value) => insertResource(client, typePath, value)}
              onAdded={resources.reload}
              describeError={describeAddError}
            />
          </div>
        )}
      </div>
    </Console>
    </div>
  )
}
