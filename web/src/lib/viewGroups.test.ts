import { expect, test } from 'bun:test'
import { TABS } from '@/lib/route'
import { VIEW_GROUPS } from '@/lib/viewGroups'

test('puts every view in exactly one group, in the order the number keys follow', () => {
  expect(VIEW_GROUPS.flatMap(({ views }) => views)).toEqual([...TABS])
})
