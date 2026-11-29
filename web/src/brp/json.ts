// BRP sends u64 values, such as entity IDs, as bare JSON numbers. Those above
// 2^53 would silently lose precision, so they are kept as bigints instead.

/**
 * The start of a value of 16 or more digits. A long float, or text inside a string, may also
 * match, which only means the slower parse. Without the `^` alternative or a check of what
 * follows, this runs about three times faster over a 12MB response.
 */
const LONG_INTEGER = /[:,[]\s*-?\d{16}/
const LONG_INTEGER_AT_START = /^\s*-?\d{16}/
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
  return LONG_INTEGER.test(text) || LONG_INTEGER_AT_START.test(text)
    ? JSON.parse(text, reviveLargeInteger as Parameters<typeof JSON.parse>[1])
    : JSON.parse(text)
}

export function stringifyJson(value: unknown, indent?: number) {
  return JSON.stringify(value, replaceBigInt, indent)
}
