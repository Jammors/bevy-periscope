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
