import { Fragment } from 'react'
import { NO_SERDE, readFailure } from '@/brp/world'
import { fieldOutline, type Registry, shortName } from '@/schema/registry'

/** How many fields at fault are named before the rest are counted. */
const NAMED_PARTS = 3

const WHOLE = 'and BRP can only read a value whole.'

type UnreadableValueProps = {
  registry: Registry
  typePath: string
  /** BRP's error, if it sent one. Without it, the registry alone explains. */
  message?: string
}

/** Says why a value can't be read, and shows its fields' names and types, without values. */
export function UnreadableValue({ registry, typePath, message }: UnreadableValueProps) {
  const failure = readFailure(registry, typePath, message)
  if (failure.kind === 'other') {
    return (
      <p className="text-xs break-all text-muted-foreground" title={failure.message}>
        {failure.message}
      </p>
    )
  }
  if (failure.kind === 'unregistered') {
    return (
      <p className="text-xs text-muted-foreground" title={message}>
        Can't be read: the app hasn't registered this type for reflection, which BRP needs to read it.
      </p>
    )
  }
  if (failure.kind === 'self') {
    return (
      <p className="text-xs text-muted-foreground" title={message}>
        {NO_SERDE}
      </p>
    )
  }
  if (failure.kind === 'contains') {
    return (
      <p className="text-xs text-muted-foreground" title={message}>
        Can't be read: it holds a value of type <Code>{shortName(registry, failure.typePath)}</Code>, which has no serde
        support, {WHOLE}
      </p>
    )
  }

  const named = failure.parts.slice(0, NAMED_PARTS)
  const more = failure.parts.length - named.length
  const outline = fieldOutline(registry, typePath)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground" title={message}>
        Can't be read: {failure.parts.length === 1 ? 'field' : 'fields'}{' '}
        {named.map(({ field, typePath: part }, i) => (
          <Fragment key={field}>
            {i > 0 && (i === named.length - 1 && more === 0 ? ' and ' : ', ')}
            <Code>{field}</Code> ({shortName(registry, part)})
          </Fragment>
        ))}
        {more > 0 && ` and ${more} more`} {failure.parts.length === 1 ? 'has' : 'have'} no serde support, {WHOLE}
      </p>
      {outline.length > 0 && (
        <dl aria-label="Fields" className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono text-[11px]">
          {outline.map(({ name, typePath: fieldType, readable }) => (
            <Fragment key={name}>
              <dt className="text-text-secondary">{name}</dt>
              <dd className="min-w-0 truncate text-text-tertiary" title={fieldType}>
                {fieldType ? shortName(registry, fieldType) : '?'}
                {!readable && <span className="text-warning"> · no serde</span>}
              </dd>
            </Fragment>
          ))}
        </dl>
      )}
    </div>
  )
}

function Code({ children }: { children: string }) {
  return <code className="font-mono text-[11px] text-text-secondary">{children}</code>
}
