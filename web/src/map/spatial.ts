import type { BrpClient } from '@/brp/client'
import type { EntityId, QueryRow } from '@/brp/world'
import { NAME_COMPONENT } from '@/brp/world'

const GLOBAL_TRANSFORM = 'bevy_transform::components::global_transform::GlobalTransform'
const CHILD_OF = 'bevy_ecs::hierarchy::ChildOf'

export type Plane = 'xy' | 'xz'

export type SpatialEntity = {
  key: string
  id: EntityId
  name?: string
  parentKey?: string
  position: [number, number, number]
}

export type Spatial = { entities: SpatialEntity[]; durationMs: number }

export type Point = { x: number; y: number }
export type View = { scale: number; offsetX: number; offsetY: number }

/** GlobalTransform is a 3x4 matrix, with the world position in its last three values. */
export function readPosition(value: unknown): [number, number, number] | undefined {
  if (!Array.isArray(value) || value.length !== 12) {
    return undefined
  }
  const [x, y, z] = value.slice(9) as number[]
  return [x, y, z]
}

export async function listSpatial(client: BrpClient): Promise<Spatial> {
  const started = performance.now()
  const rows = await client.call<QueryRow[]>('world.query', {
    data: { components: [GLOBAL_TRANSFORM], option: [NAME_COMPONENT, CHILD_OF] },
  })
  const durationMs = performance.now() - started

  const entities = rows.flatMap(({ entity, components }): SpatialEntity[] => {
    const position = readPosition(components[GLOBAL_TRANSFORM])
    if (!position) {
      return []
    }
    const name = components[NAME_COMPONENT]
    const parent = components[CHILD_OF]
    return [
      {
        key: String(entity),
        id: entity,
        position,
        ...(typeof name === 'string' && { name }),
        ...(parent !== undefined && { parentKey: String(parent) }),
      },
    ]
  })
  return { entities, durationMs }
}

function bounds(values: number[]) {
  let min = Infinity
  let max = -Infinity
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  return [min, max]
}

function spread(entities: SpatialEntity[], axis: number) {
  const [min, max] = bounds(entities.map(({ position }) => position[axis]))
  return entities.length === 0 ? 0 : max - min
}

/** Picks the top-down plane: flat 2D worlds use XY, and 3D ground planes use XZ. */
export function bestPlane(entities: SpatialEntity[]): Plane {
  return spread(entities, 1) >= spread(entities, 2) ? 'xy' : 'xz'
}

/** Screen Y grows downwards, so world Y is flipped. Z already points towards the viewer. */
export function project({ position: [x, y, z] }: SpatialEntity, plane: Plane): Point {
  return plane === 'xy' ? { x, y: -y } : { x, y: z }
}

export function fitView(points: Point[], width: number, height: number, padding = 32): View {
  if (points.length === 0) {
    return { scale: 1, offsetX: width / 2, offsetY: height / 2 }
  }
  const [minX, maxX] = bounds(points.map(({ x }) => x))
  const [minY, maxY] = bounds(points.map(({ y }) => y))
  const worldWidth = Math.max(maxX - minX, 1)
  const worldHeight = Math.max(maxY - minY, 1)
  const scale = Math.min((width - padding * 2) / worldWidth, (height - padding * 2) / worldHeight)
  return {
    scale,
    offsetX: width / 2 - ((minX + maxX) / 2) * scale,
    offsetY: height / 2 - ((minY + maxY) / 2) * scale,
  }
}

export function toScreen({ x, y }: Point, view: View): Point {
  return { x: x * view.scale + view.offsetX, y: y * view.scale + view.offsetY }
}

/** Zooms around a screen point, so what is under the cursor stays there. */
export function zoomAt(view: View, factor: number, at: Point): View {
  return {
    scale: view.scale * factor,
    offsetX: at.x - (at.x - view.offsetX) * factor,
    offsetY: at.y - (at.y - view.offsetY) * factor,
  }
}

/** The index of the closest point on screen within `radius`, if any. */
export function nearestPoint(points: Point[], view: View, at: Point, radius = 16) {
  let best = -1
  let bestDistance = radius * radius
  points.forEach((point, i) => {
    const screen = toScreen(point, view)
    const distance = (screen.x - at.x) ** 2 + (screen.y - at.y) ** 2
    if (distance <= bestDistance) {
      best = i
      bestDistance = distance
    }
  })
  return best === -1 ? undefined : best
}
