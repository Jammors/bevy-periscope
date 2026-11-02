import { describe, expect, test } from 'bun:test'
import { bestPlane, fitView, nearestPoint, project, readPosition, toScreen, zoomAt, type SpatialEntity } from './spatial'

const entity = (position: [number, number, number]): SpatialEntity => ({ key: '1', id: 1, position })

describe('readPosition', () => {
  test('takes the last three values of the matrix', () => {
    expect(readPosition([1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 8, 9])).toEqual([7, 8, 9])
  })

  test('rejects anything else', () => {
    expect(readPosition([1, 2, 3])).toBeUndefined()
    expect(readPosition(undefined)).toBeUndefined()
  })
})

describe('planes', () => {
  test('uses XY for a flat 2D world', () => {
    expect(bestPlane([entity([0, -5, 0]), entity([1, 5, 0])])).toBe('xy')
  })

  test('uses XZ for a ground plane', () => {
    expect(bestPlane([entity([0, 0, -5]), entity([1, 0, 5])])).toBe('xz')
  })

  test('flips Y so that up stays up', () => {
    expect(project(entity([1, 2, 3]), 'xy')).toEqual({ x: 1, y: -2 })
    expect(project(entity([1, 2, 3]), 'xz')).toEqual({ x: 1, y: 3 })
  })
})

describe('fitView', () => {
  const points = [
    { x: -10, y: 0 },
    { x: 10, y: 0 },
  ]

  test('fits points inside the padded area, centred', () => {
    const view = fitView(points, 240, 240, 20)

    expect(toScreen(points[0], view)).toEqual({ x: 20, y: 120 })
    expect(toScreen(points[1], view)).toEqual({ x: 220, y: 120 })
  })

  test('survives a single point and an empty world', () => {
    expect(toScreen({ x: 5, y: 5 }, fitView([{ x: 5, y: 5 }], 100, 100)).x).toBe(50)
    expect(fitView([], 100, 100)).toEqual({ scale: 1, offsetX: 50, offsetY: 50 })
  })

  test('handles very large worlds', () => {
    const many = Array.from({ length: 200_000 }, (_, i) => ({ x: i, y: i }))

    expect(fitView(many, 100, 100).scale).toBeGreaterThan(0)
  })
})

describe('zoomAt', () => {
  test('keeps the point under the cursor in place', () => {
    const view = { scale: 2, offsetX: 10, offsetY: 20 }
    const at = { x: 50, y: 60 }
    const world = { x: (at.x - view.offsetX) / view.scale, y: (at.y - view.offsetY) / view.scale }

    expect(toScreen(world, zoomAt(view, 3, at))).toEqual(at)
  })
})

describe('nearestPoint', () => {
  const view = { scale: 1, offsetX: 0, offsetY: 0 }
  const points = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]

  test('finds the closest point in range', () => {
    expect(nearestPoint(points, view, { x: 8, y: 0 })).toBe(1)
  })

  test('finds nothing out of range', () => {
    expect(nearestPoint(points, view, { x: 100, y: 100 })).toBeUndefined()
  })
})
