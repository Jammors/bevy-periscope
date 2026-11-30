import { type ReactNode, useCallback } from 'react'
import type { CallResult } from '@/brp/client'
import { formatWatched } from '@/brp/events'
import {
  type Connection,
  entityLabel,
  NAME_COMPONENT,
  type QueryRow,
  readResource,
} from '@/brp/world'
import { Tag } from '@/components/Console'
import { LoadingText } from '@/components/Loading'
import { ValuePreview } from '@/components/ValuePreview'
import { Button } from '@/components/ui/button'
import { useRoute } from '@/lib/route'
import { useLoad } from '@/lib/useLoad'
import { type Flow, systemLabel } from '@/map/dataflow'
import { formatTypeList } from '@/map/spatial'
import { encodeQuery, entitiesWith } from '@/query/model'
import { canSerialize, kindLabel, shortName } from '@/schema/registry'
import { ROLE_LABELS, scheduleUses, type TypePart, type TypeRole, typeShape } from '@/schema/typeInfo'

/** How many of a component's entities are named on its page. */
const SAMPLE_ENTITIES = 5

type TypePanelProps = {
  connection: Connection
  typePath: string
  roles: TypeRole[]
  /** Every schedule's data flow, or undefined while it loads or when the app can't say. */
  flows: { schedule: string; flow: Flow }[] | undefined
  /** Opens another type's page, for the types its fields hold. */
  onOpenType: (typePath: string) => void
}

/** One type's page: what it is, how it's made, where it is in the world, and who uses it. */
export function TypePanel({ connection, typePath, roles, flows, onOpenType }: TypePanelProps) {
  const { registry, methods } = connection
  const known = registry[typePath] !== undefined
  const crate = registry[typePath]?.crateName ?? typePath.split('::')[0]

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold">{shortName(registry, typePath)}</h3>
          {known && <Tag>{kindLabel(registry, typePath)}</Tag>}
          {roles.map((role) => (
            <Tag key={role}>{ROLE_LABELS[role].toUpperCase()}</Tag>
          ))}
        </div>
        <p className="font-mono text-xs break-all text-text-secondary">{typePath}</p>
        <p className="text-xs text-text-tertiary">
          From <span className="font-mono">{crate}</span>
          {!known && '. Bevy uses it, but it isn’t in the type registry, so its fields aren’t known.'}
        </p>
      </div>

      {roles.includes('component') && <ComponentSection connection={connection} typePath={typePath} />}
      {roles.includes('resource') && <ResourceSection connection={connection} typePath={typePath} />}
      {roles.includes('event') && methods.has('world.observe+watch') && (
        <Section title="Events">
          <LinkButton tab="events" params={{ watch: formatWatched([typePath]) ?? '' }}>
            Watch it on Events
          </LinkButton>
        </Section>
      )}
      {roles.includes('message') && (
        <Section title="Messages">
          <LinkButton tab="messages" params={{ message: typePath }}>
            Write one on Messages
          </LinkButton>
        </Section>
      )}

      {known && <ShapeSection connection={connection} typePath={typePath} onOpenType={onOpenType} />}

      {methods.has('schedule.graph') && (
        <Section title="Systems">
          {flows === undefined ? (
            <LoadingText>Reading the schedules…</LoadingText>
          ) : (
            <SystemsList uses={scheduleUses(flows, typePath)} />
          )}
        </Section>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h4 className="font-mono text-[11px] tracking-[0.08em] text-text-tertiary uppercase">{title}</h4>
      {children}
    </section>
  )
}

function LinkButton({ tab, params, children }: { tab: Parameters<ReturnType<typeof useRoute>['go']>[0]; params: Record<string, string>; children: ReactNode }) {
  const { go } = useRoute()
  return (
    <Button variant="outline" size="sm" className="w-fit" onClick={() => go(tab, params)}>
      {children}
    </Button>
  )
}

/** How many entities have the component, a few of them by name, and where to see them all. */
function ComponentSection({ connection, typePath }: { connection: Connection; typePath: string }) {
  const { client, registry } = connection
  const { go } = useRoute()
  const load = useCallback(async () => {
    // Only IDs, which costs the app little even on a large world.
    const ids = await client.call<QueryRow[]>('world.query', { data: {}, filter: { with: [typePath] } })
    const sample = ids.slice(0, SAMPLE_ENTITIES).map(({ entity }) => entity)
    const names = await client.callAll<{ components: Record<string, unknown> }>(
      'world.get_components',
      sample.map((entity) => ({ entity, components: [NAME_COMPONENT] })),
    )
    return {
      count: ids.length,
      sample: sample.map((entity, i) => ({ entity, name: nameFrom(names[i]) })),
    }
  }, [client, typePath])
  const holders = useLoad(load)

  return (
    <Section title="Entities">
      {holders.status === 'failed' ? (
        <p className="text-sm text-destructive">{holders.error}</p>
      ) : holders.data === undefined ? (
        <LoadingText />
      ) : (
        <>
          <p className="text-sm">
            {holders.data.count === 1 ? '1 entity has it.' : `${holders.data.count} entities have it.`}
          </p>
          {holders.data.sample.length > 0 && (
            <ul className="flex flex-col gap-0.5 text-sm">
              {holders.data.sample.map(({ entity, name }) => (
                <li key={String(entity)}>
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto gap-2 p-0"
                    onClick={() => go('entities', { entity: entityLabel(entity) })}
                  >
                    {name ?? 'Unnamed'}
                    <span className="font-mono text-xs text-text-tertiary">{entityLabel(entity)}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            {/* With the type as a filter too, since a column alone shows values without requiring them. */}
            <LinkButton tab="query" params={{ q: encodeQuery(entitiesWith(typePath, canSerialize(registry, typePath))) }}>
              List them in Query
            </LinkButton>
            <LinkButton tab="visualize" params={{ mode: 'spatial', with: formatTypeList([typePath]) ?? '' }}>
              Show them on Spatial
            </LinkButton>
          </div>
        </>
      )}
    </Section>
  )
}

function nameFrom(result: CallResult<{ components: Record<string, unknown> }> | undefined) {
  const name = result?.ok ? result.value.components[NAME_COMPONENT] : undefined
  return typeof name === 'string' ? name : undefined
}

/** The resource's value now, if the app has it and BRP can read it. */
function ResourceSection({ connection, typePath }: { connection: Connection; typePath: string }) {
  const { client, registry } = connection
  const readable = canSerialize(registry, typePath)
  const load = useCallback(
    () => (readable ? readResource(client, typePath) : Promise.resolve(undefined)),
    [client, typePath, readable],
  )
  const value = useLoad(load)

  return (
    <Section title="Value">
      {!readable ? (
        <p className="text-sm text-text-secondary">It can’t be read: it holds a type without serde support.</p>
      ) : value.status === 'failed' ? (
        <p className="text-sm text-text-secondary">The app doesn’t have it now.</p>
      ) : value.data === undefined ? (
        <LoadingText />
      ) : (
        <ValuePreview registry={registry} typePath={typePath} value={value.data} />
      )}
      <LinkButton tab="resources" params={{ resource: typePath }}>
        Open it on Resources
      </LinkButton>
    </Section>
  )
}

/** A type's fields, variants or element types, each linking to its own page if it has one. */
function ShapeSection({ connection, typePath, onOpenType }: { connection: Connection; typePath: string; onOpenType: (typePath: string) => void }) {
  const shape = typeShape(connection.registry, typePath)
  if (shape.kind === 'value') return null
  const parts = (list: TypePart[]) => (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {list.map(({ label, typePath: held }) => (
        <div key={label} className="contents">
          <dt className="font-mono text-text-secondary">{label}</dt>
          <dd className="min-w-0">
            <TypeLink connection={connection} typePath={held} onOpenType={onOpenType} />
          </dd>
        </div>
      ))}
    </dl>
  )

  return (
    <Section title={shape.kind === 'variants' ? 'Variants' : shape.kind === 'items' ? 'Holds' : 'Fields'}>
      {shape.kind === 'fields' && (shape.fields.length > 0 ? parts(shape.fields) : <p className="text-sm text-text-secondary">No fields.</p>)}
      {shape.kind === 'items' && parts(shape.parts)}
      {shape.kind === 'variants' && (
        <ul className="flex flex-col gap-2">
          {shape.variants.map((variant) => (
            <li key={variant.name} className="flex flex-col gap-1">
              <span className="font-mono text-sm">{variant.name}</span>
              {variant.fields.length > 0 && <div className="pl-4">{parts(variant.fields)}</div>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function TypeLink({ connection, typePath, onOpenType }: { connection: Connection; typePath?: string; onOpenType: (typePath: string) => void }) {
  const { registry } = connection
  if (typePath === undefined) return <span className="text-text-tertiary">unknown</span>
  const name = shortName(registry, typePath)
  // Primitives such as f32 have nothing more to show.
  return registry[typePath]?.kind === 'Value' || registry[typePath] === undefined ? (
    <span className="font-mono" title={typePath}>
      {name}
    </span>
  ) : (
    <Button variant="link" size="sm" className="h-auto p-0 font-mono" title={typePath} onClick={() => onOpenType(typePath)}>
      {name}
    </Button>
  )
}

/** The systems that write and read the type, by schedule, each opening it on the Systems tab. */
function SystemsList({ uses }: { uses: ReturnType<typeof scheduleUses> }) {
  const { go } = useRoute()
  if (uses.length === 0) {
    return <p className="text-sm text-text-secondary">No system reads or writes it.</p>
  }
  const names = (systems: string[]) => systems.map(systemLabel).join(', ')
  return (
    <ul className="flex flex-col gap-3">
      {uses.map(({ schedule, node, readers, writers }) => (
        <li key={schedule} className="flex flex-col gap-1 text-sm">
          <div className="flex items-center gap-2">
            <span className="font-medium">{schedule}</span>
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 text-xs"
              onClick={() => go('systems', { schedule, selected: `type:${node}` })}
            >
              Open on Systems
            </Button>
          </div>
          {writers.length > 0 && (
            <p>
              <span className="text-text-secondary">Written by </span>
              {names(writers)}
            </p>
          )}
          {readers.length > 0 && (
            <p>
              <span className="text-text-secondary">Read by </span>
              {names(readers)}
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

