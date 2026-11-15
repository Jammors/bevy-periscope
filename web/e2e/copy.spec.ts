import { expect, type Page, test } from '@playwright/test'

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

function clipboard(page: Page) {
  return page.evaluate(() => navigator.clipboard.readText())
}

async function searchMessHall(page: Page) {
  await page.getByRole('tab', { name: 'Entities' }).click()
  const search = page.getByRole('searchbox', { name: 'Search entities by name' })
  await search.fill('Mess Hall')
  return search
}

test('copies a component from its button', async ({ page }) => {
  await searchMessHall(page)
  await page.getByRole('row', { name: /Mess Hall/ }).click()

  await page.getByRole('button', { name: 'Copy Name' }).filter({ visible: true }).click()

  await expect(page.getByText('Copied Name as JSON')).toBeVisible()
  expect(await clipboard(page)).toBe('"Mess Hall"')
})

test('y copies a whole entity from its row', async ({ page }) => {
  const search = await searchMessHall(page)
  await search.press('ArrowDown')

  await page.keyboard.press('y')

  await expect(page.getByText('Copied Mess Hall as JSON')).toBeVisible()
  const copied = JSON.parse(await clipboard(page))
  expect(copied['bevy_ecs::name::Name']).toBe('Mess Hall')
  expect(copied).toHaveProperty(['bevy_transform::components::transform::Transform'])
})

test('copies a resource', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^GameClock/ }).click()

  await page.getByRole('button', { name: 'Copy GameClock' }).click()

  await expect(page.getByText('Copied GameClock as JSON')).toBeVisible()
  const copied = JSON.parse(await clipboard(page))
  expect(typeof copied.tick).toBe('number')
  expect(typeof copied.paused).toBe('boolean')
})

test('duplicates an entity and opens the copy', async ({ page }) => {
  await page.getByRole('tab', { name: 'Entities' }).click()
  await page.getByRole('button', { name: 'Spawn entity' }).click()
  const name = page.getByRole('button', { name: 'Name details' }).filter({ visible: true })
  await expect(name).toContainText('New entity')

  await page.getByRole('button', { name: 'Duplicate' }).click()

  await expect(page.getByText(/^Duplicated New entity as \d+v\d+$/)).toBeVisible()
  await expect(name).toContainText('New entity (copy)')

  // Tidy up both, going Back from the copy to the original.
  for (const entity of ['New entity (copy)', 'New entity']) {
    await expect(name).toContainText(entity)
    await page.getByRole('button', { name: 'Despawn' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Despawn' }).click()
    await expect(page.getByText('Select an entity to inspect it.').filter({ visible: true })).toBeVisible()
    await page.goBack()
  }
})
