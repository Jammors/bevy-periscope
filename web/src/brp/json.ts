// BRP sends u64 values, such as entity IDs, as bare JSON numbers. Those above
// 2^53 would silently lose precision, so they are kept as bigints instead.

/** An integer of 16 or more digits. Text inside strings may also match, which is harmless. */
const LONG_INTEGER = /(^|[:,[])\s*-?\d{16,}\s*($|[,\]}])/
const INTEGER = /^-?\d+$/

type ParseContext = { source?: string }

function reviveLargeInteger(_key: string, value: unknown, context: ParseContext) {
  const isLarge = typeof value === 'number' && !Number.isSafeInteger(value)
  return isLarge && context.source && INTEGER.test(context.source) ? BigInt(context.source) : value
}

type JsonWithRaw = { rawJSON(text: string): unknown }

function replaceBigInt(_key: string, value: unknown) {
  return typeof value === 'bigint'
    ? (JSON as unknown as JsonWithRaw).rawJSON(value.toString())
    : value
}

export function parseJson(text: string): unknown {
  // The reviver is about 5x slower, so large responses only pay for it when needed.
  return LONG_INTEGER.test(text)
    ? JSON.parse(text, reviveLargeInteger as Parameters<typeof JSON.parse>[1])
    : JSON.parse(text)
}

export function stringifyJson(value: unknown, indent?: number) {
  return JSON.stringify(value, replaceBigInt, indent)
}
