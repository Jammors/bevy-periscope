import { expect, test } from 'bun:test'
import { TABS } from '@/lib/route'
import { VIEW_GROUPS } from '@/lib/viewGroups'

test('puts every view in exactly one group', () => {
  expect(VIEW_GROUPS.flatMap(({ views }) => views).toSorted()).toEqual([...TABS].toSorted())
})
