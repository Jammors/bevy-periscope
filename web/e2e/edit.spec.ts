import { expect, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

/** Opens an entity with the given component in the inspector. */
async function inspect(page: Page, component: string) {
  await page.getByRole('tab', { name: 'Query' }).click()
  const input = page.getByLabel('With', { exact: true })
  await input.fill(component)
  await input.press('Enter')
  await page.getByRole('button', { name: 'Run query' }).click()
  await page.getByRole('row').nth(1).click()
  await page.getByRole('button', { name: `${component} details` }).click()
  await page.getByRole('button', { name: `Edit ${component}` }).click()
}

function card(page: Page, title: string) {
  const cardTitle = page.locator('[data-slot=card-title]', { hasText: new RegExp(`^${title}$`) })
  return page.locator('[data-slot=card]').filter({ has: cardTitle }).filter({ visible: true })
}

test('edits a number field', async ({ page }) => {
  const max = 200 + (Date.now() % 700)
  await inspect(page, 'Health')

  await page.getByLabel('max').fill(String(max))
  await card(page, 'Health').getByRole('button', { name: 'Save' }).nth(1).click()

  await page.getByRole('button', { name: 'Stop editing Health' }).click()
  await expect(card(page, 'Health')).toContainText(String(max))
})

test('rejects text in a number field without writing', async ({ page }) => {
  await inspect(page, 'Health')

  await page.getByLabel('max').fill('abc')
  await card(page, 'Health').getByRole('button', { name: 'Save' }).nth(1).click()

  await expect(card(page, 'Health').getByRole('alert')).toHaveText('Enter a number.')
})

test('edits a boolean field', async ({ page }) => {
  await inspect(page, 'Inventory')
  const locked = page.getByRole('checkbox', { name: 'locked' })
  const wasChecked = await locked.isChecked()

  await locked.click()

  await expect(page.getByRole('checkbox', { name: 'locked' })).toBeChecked({ checked: !wasChecked })
})

test('edits a list as JSON at its own path', async ({ page }) => {
  await inspect(page, 'Inventory')

  await page.getByLabel('items').fill('["Axe", "Rope", "Torch"]')
  const form = page.locator('form').filter({ has: page.getByLabel('items') })
  await form.getByRole('button', { name: 'Save' }).click()

  await page.getByRole('button', { name: 'Stop editing Inventory' }).click()
  await expect(card(page, 'Inventory')).toContainText('"Torch"')
})

test('asks before a write that resets a field serde skips', async ({ page }) => {
  await inspect(page, 'Loadout')
  const loadout = card(page, 'Loadout')
  await expect(loadout).toContainText('resets any fields hidden from serde')

  await loadout.getByRole('button', { name: 'Save' }).click()
  await expect(card(page, 'CooldownReadout')).toContainText('3')

  await loadout.getByRole('button', { name: 'Confirm' }).click()
  await page.getByRole('button', { name: 'Refresh' }).last().click()

  await expect(card(page, 'CooldownReadout')).toContainText('0')
})

test('changes an enum variant from a dropdown', async ({ page }) => {
  await inspect(page, 'Faction')
  const faction = card(page, 'Faction')

  await faction.getByLabel('Variant').selectOption('Enemy')
  await faction.getByLabel('Enemy data').fill('"Orcs"')
  await faction.getByRole('button', { name: 'Save' }).click()

  await page.getByRole('button', { name: 'Stop editing Faction' }).click()
  await expect(faction).toContainText('"Orcs"')
})

test('changes a resource enum from a dropdown', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('button', { name: 'Edit Difficulty' }).click()
  const difficulty = card(page, 'Difficulty')

  await difficulty.getByLabel('Variant').selectOption('Easy')
  await difficulty.getByRole('button', { name: 'Save' }).click()

  await page.getByRole('button', { name: 'Stop editing Difficulty' }).click()
  await expect(difficulty).toContainText('"Easy"')
})

test('learns renamed enum variants from the rejected write', async ({ page }) => {
  await inspect(page, 'Stance')
  const stance = card(page, 'Stance')

  await stance.getByLabel('Variant').selectOption('Stunned')
  await stance.getByRole('button', { name: 'Save' }).click()
  await expect(stance.getByRole('alert')).toContainText('renames its variants')

  await stance.getByLabel('Variant').selectOption('stunned')
  await stance.getByLabel('stunned data').fill('5')
  await stance.getByRole('button', { name: 'Save' }).click()

  await page.getByRole('button', { name: 'Stop editing Stance' }).click()
  await expect(stance).toContainText('stunned')
})

test('edits a resource with renamed fields as a whole', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('button', { name: 'Edit ServerConfig' }).click()
  const config = card(page, 'ServerConfig')

  await config.getByRole('textbox').fill('{"host": "0.0.0.0", "maxPlayers": 16}')
  await config.getByRole('button', { name: 'Save' }).click()

  await page.getByRole('button', { name: 'Stop editing ServerConfig' }).click()
  await expect(config).toContainText('0.0.0.0')
})

test('spawns an entity, changes its components and despawns it', async ({ page }) => {
  await page.getByRole('tab', { name: 'Entities' }).click()
  await page.getByRole('button', { name: 'Spawn entity' }).click()
  await expect(page.getByRole('button', { name: 'Despawn' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Name details' })).toContainText('New entity')

  await page.getByLabel('Add component', { exact: true }).fill('Session')
  await page.getByLabel('Add component value').fill('{"id": 77}')
  await page.getByRole('button', { name: 'Add component' }).click()
  const session = page.getByRole('button', { name: 'Session details' })
  await expect(session).toContainText('id 77')

  await session.click()
  await page.getByRole('button', { name: 'Remove Session' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('Remove Session?')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove Session' }).click()
  await expect(session).toHaveCount(0)

  await page.getByRole('button', { name: 'Despawn' }).click()
  await expect(page.getByRole('alertdialog')).toContainText("It can't be undone")
  await page.getByRole('alertdialog').getByRole('button', { name: 'Despawn' }).click()
  await expect(page.getByText('Select an entity to inspect it.').filter({ visible: true })).toBeVisible()
})

test('cancelling a despawn keeps the entity', async ({ page }) => {
  await page.getByRole('tab', { name: 'Entities' }).click()
  await page.getByRole('button', { name: 'Spawn entity' }).click()
  await page.getByRole('button', { name: 'Despawn' }).click()

  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()

  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Name details' })).toBeVisible()
})

test('shows an app error when adding a bad component', async ({ page }) => {
  await page.getByRole('tab', { name: 'Entities' }).click()
  await page.getByRole('button', { name: 'Spawn entity' }).click()

  await page.getByLabel('Add component', { exact: true }).fill('Session')
  await page.getByLabel('Add component value').fill('{"id": "not a number"}')
  await page.getByRole('button', { name: 'Add component' }).click()

  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('invalid')
})

test('adds and removes a resource', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()

  await page.getByLabel('Add resource', { exact: true }).fill('Weather')
  await page.getByLabel('Add resource value').fill('{"wind": 3.5}')
  await page.getByRole('button', { name: 'Add resource' }).click()
  const weather = card(page, 'Weather')
  await expect(weather).toContainText('3.5')

  await weather.getByRole('button', { name: 'Remove Weather' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove Weather' }).click()

  await expect(weather).toHaveCount(0)
})

test('explains why a resource the app never used cannot be added', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()

  await page.getByLabel('Add resource', { exact: true }).fill('Season')
  await page.getByRole('button', { name: 'Add resource' }).click()

  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('never used')
})
