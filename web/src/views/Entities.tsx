import { useCallback, useState } from 'react'
import { entityLabel, type EntityId, listEntities, type Connection } from '@/brp/world'
import { Pager } from '@/components/Pager'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { paginate } from '@/lib/paginate'
import { useLoad } from '@/lib/useLoad'
import { Inspector } from '@/views/Inspector'

export function Entities({ connection }: { connection: Connection }) {
  const { client } = connection
  const load = useCallback(() => listEntities(client), [client])
  const entities = useLoad(load)
  const [requestedPage, setPage] = useState(0)
  const [selected, setSelected] = useState<EntityId>()

  if (entities.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {entities.error}
      </p>
    )
  }

  const all = entities.data ?? []
  const { rows, page, pageCount } = paginate(all, requestedPage)

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {entities.status === 'loading' ? 'Loading…' : `${all.length} entities`}
          </p>
          <Button variant="outline" size="sm" onClick={entities.reload}>
            Refresh
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Entity</TableHead>
              <TableHead>Name</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ id, name }) => (
              <TableRow
                key={String(id)}
                data-state={id === selected ? 'selected' : undefined}
                className="cursor-pointer"
                onClick={() => setSelected(id)}
              >
                <TableCell className="font-mono text-xs">{entityLabel(id)}</TableCell>
                <TableCell>{name ?? <span className="text-muted-foreground">Unnamed</span>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageCount={pageCount} onPageChange={setPage} />
      </section>

      <section className="min-w-0">
        {selected === undefined ? (
          <p className="text-sm text-muted-foreground">Select an entity to inspect it.</p>
        ) : (
          <Inspector connection={connection} entity={selected} />
        )}
      </section>
    </div>
  )
}
