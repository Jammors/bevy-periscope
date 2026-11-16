import { expect, test } from 'bun:test'
import { features, sharedBorders, type Topology } from './topojson'

// Two unit squares side by side, sharing the edge at x = 1. Arc 0 is that edge, going up.
const topology: Topology = {
  type: 'Topology',
  transform: { scale: [1, 1], translate: [10, 20] },
  arcs: [
    [[1, 0], [0, 1]],
    [[1, 1], [-1, 0], [0, -1], [1, 0]],
    [[1, 0], [1, 0], [0, 1], [-1, 0]],
  ],
  objects: {
    squares: {
      type: 'GeometryCollection',
      geometries: [
        { type: 'Polygon', arcs: [[0, 1]] },
        { type: 'MultiPolygon', arcs: [[[2, ~0]]] },
        { type: null },
      ],
    },
  },
}

test('features undoes quantization and joins arcs into rings', () => {
  const { features: shapes } = features(topology, topology.objects.squares)
  expect(shapes).toHaveLength(2)
  expect(shapes[0].geometry).toEqual({
    type: 'Polygon',
    coordinates: [[[11, 20], [11, 21], [10, 21], [10, 20], [11, 20]]],
  })
  // The shared edge, reversed, closes the second square.
  expect(shapes[1].geometry).toEqual({
    type: 'MultiPolygon',
    coordinates: [[[[11, 20], [12, 20], [12, 21], [11, 21], [11, 20]]]],
  })
})

test('sharedBorders keeps only the arcs two shapes share', () => {
  expect(sharedBorders(topology, topology.objects.squares)).toEqual({
    type: 'MultiLineString',
    coordinates: [[[11, 20], [11, 21]]],
  })
})
