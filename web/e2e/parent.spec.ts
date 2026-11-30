import { expect, type Page, test } from '@playwright/test'

const BRP_URL = 'http://127.0.0.1:15702'
const NAME = 'bevy_ecs::name::Name'

async function brp(page: Page, method: string, params: unknown) {
  const response = await page.request.post(BRP_URL, { data: { jsonrpc: '2.0', id: 1, method, params } })
  return (await response.json()).result
}

// Two entities of this test's own, so the fixture's hierarchy, which other tests rely on, stays
// as it is. Names are unique to the run, since other tests list entities at the same time.
let names: { parent: string; child: string }
let spawned: number[] = []

test.beforeEach(async ({ page }) => {
  const run = `${Date.now() % 1_000_000}-${Math.floor(Math.random() * 10_000)}`
  names = { parent: `Parent test ${run}`, child: `Child test ${run}` }
  spawned = []
  for (const name of [names.parent, names.child]) {
    spawned.push((await brp(page, 'world.spawn_entity', { components: { [NAME]: name } })).entity)
  }
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

test.afterEach(async ({ page }) => {
  for (const entity of spawned) await brp(page, 'world.despawn_entity', { entity })
})

async function open(page: Page, name: string) {
  await page.getByRole('tab', { name: 'Entities' }).click()
  await page.getByRole('searchbox', { name: 'Search entities by name' }).fill(name)
  await page.getByRole('row', { name: new RegExp(name) }).click()
  await expect(page.getByRole('button', { name: 'Name details' }).filter({ visible: true })).toContainText(name)
}

async function pickParent(page: Page, name: string) {
  await page.getByRole('button', { name: /^(Set|Change) parent$/ }).filter({ visible: true }).click()
  await page.getByLabel('New parent').filter({ visible: true }).fill(name)
  await page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true }).click()
}

test('sets, follows and removes a parent, picked by name', async ({ page }) => {
  await open(page, names.child)
  await pickParent(page, names.parent)

  const link = page.getByRole('button', { name: new RegExp(names.parent) }).filter({ visible: true })
  await expect(link).toBeVisible()
  // ChildOf, which Bevy adds for the new parent, shows with the other components.
  await expect(page.getByRole('button', { name: 'ChildOf details' }).filter({ visible: true })).toBeVisible()

  await link.click()
  await expect(page.getByRole('button', { name: 'Name details' }).filter({ visible: true })).toContainText(names.parent)

  await open(page, names.child)
  await page.getByRole('button', { name: 'Remove parent' }).filter({ visible: true }).click()
  await expect(page.getByRole('button', { name: 'Set parent' }).filter({ visible: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'ChildOf details' }).filter({ visible: true })).toBeHidden()
})

test("refuses one of the entity's own descendants as its parent", async ({ page }) => {
  await brp(page, 'world.reparent_entities', { entities: [spawned[1]], parent: spawned[0] })
  await open(page, names.parent)

  await pickParent(page, names.child)

  await expect(page.getByRole('alert').filter({ hasText: 'descendants' })).toBeVisible()
  const childOf = await brp(page, 'world.get_components', { entity: spawned[0], components: ['bevy_ecs::hierarchy::ChildOf'] })
  expect(childOf.components).toEqual({})
})
