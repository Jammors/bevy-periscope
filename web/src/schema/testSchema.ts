import type { Registry, SchemaType } from './registry'

/** A small registry shaped like the one BRP sends, for the schema tests. */
export const ref = (typePath: string) => ({ type: { $ref: `#/$defs/${typePath}` } })

export function primitive(typePath: string, type: string): SchemaType {
  return { typePath, shortPath: typePath, kind: 'Value', type }
}

export function struct(typePath: string, properties: SchemaType['properties']): SchemaType {
  return { typePath, shortPath: typePath, kind: 'Struct', properties }
}

export function tuple(typePath: string, prefixItems: SchemaType['prefixItems'], reflectTypes: string[] = []) {
  return { typePath, shortPath: typePath, kind: 'TupleStruct', prefixItems, reflectTypes }
}

export const registry: Registry = {
  f32: primitive('f32', 'float'),
  u32: primitive('u32', 'uint'),
  i32: primitive('i32', 'int'),
  bool: primitive('bool', 'boolean'),
  String: primitive('String', 'string'),
  Vec3: struct('Vec3', { x: ref('f32'), y: ref('f32'), z: ref('f32') }),
  Health: struct('Health', { current: ref('f32'), max: ref('f32') }),
  Nested: struct('Nested', { health: ref('Health'), active: ref('bool') }),
  Renamed: struct('Renamed', { primary_weapon: ref('String'), hidden_ticks: ref('u32') }),
  Unmatched: struct('Unmatched', { ammo_count: ref('u32'), armor: ref('f32') }),
  Skipped: struct('Skipped', {
    ammo_count: ref('u32'),
    armor: ref('f32'),
    hidden_ticks: ref('u32'),
  }),
  Position: tuple('Position', [ref('Vec3')]),
  Wrapper: tuple('Wrapper', [ref('f32')]),
  Pair: tuple('Pair', [ref('f32'), ref('String')]),
  Name: tuple('Name', [ref('String')], ['Serialize']),
  Inventory: struct('Inventory', { items: ref('Items') }),
  Items: { typePath: 'Items', shortPath: 'Items', kind: 'List' },
  Faction: {
    typePath: 'Faction',
    shortPath: 'Faction',
    kind: 'Enum',
    oneOf: [
      { shortPath: 'Neutral' },
      { shortPath: 'Player', kind: 'Struct', properties: { team: ref('u32') } },
      { shortPath: 'Enemy', kind: 'Tuple', prefixItems: [ref('String')] },
    ],
  },
  Stance: {
    typePath: 'Stance',
    shortPath: 'Stance',
    kind: 'Enum',
    reflectTypes: ['Serialize'],
    oneOf: [
      { shortPath: 'OnGuard' },
      { shortPath: 'Attacking', kind: 'Struct', properties: { target_id: ref('u32') } },
    ],
  },
  'core::option::Option<u32>': {
    typePath: 'core::option::Option<u32>',
    shortPath: 'Option<u32>',
    kind: 'Enum',
    reflectTypes: ['Serialize'],
    oneOf: [{ shortPath: 'None' }, { shortPath: 'Some', kind: 'Tuple', prefixItems: [ref('u32')] }],
  },
}
