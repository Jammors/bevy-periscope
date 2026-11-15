import { expect, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

/** Opens an entity with the given component in the inspector. */
async function inspect(page: Page, component: string) {
  await page.getByRole('tab', { name: 'Query' }).click()
  const input = page.getByLabel('Add a component', { exact: true })
  await input.fill(component)
  await input.press('Enter')
  await page.getByRole('button', { name: 'Must have' }).click()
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

test('adds, changes and removes list items', async ({ page }) => {
  await inspect(page, 'Inventory')
  const items = page.getByRole('form', { name: 'items' })

  await items.getByRole('button', { name: 'Add to items' }).click()
  await items.getByLabel('items item 3', { exact: true }).fill('Torch')
  await items.getByRole('button', { name: 'Save' }).click()
  await expect(items.getByLabel('items item 3', { exact: true })).toHaveValue('Torch')
  await expect(items.getByRole('button', { name: 'Save' })).toBeDisabled()

  await items.getByRole('button', { name: 'Remove items item 1' }).click()
  await items.getByRole('button', { name: 'Remove items item 1' }).click()
  await items.getByRole('button', { name: 'Save' }).click()

  // BRP merges lists, so this only works if the whole component was replaced.
  await expect(items.getByRole('textbox')).toHaveCount(1)
  await page.getByRole('button', { name: 'Stop editing Inventory' }).click()
  await expect(card(page, 'Inventory')).toContainText('Torch')
  await expect(card(page, 'Inventory')).not.toContainText('Sword')
})

test('adds and removes map entries', async ({ page }) => {
  await inspect(page, 'Inventory')
  const stats = page.getByRole('form', { name: 'stats' })

  await stats.getByRole('button', { name: 'Add to stats' }).click()
  await stats.getByLabel('stats entry 2 key').fill('luck')
  await stats.getByLabel('stats entry 2', { exact: true }).fill('7')
  await stats.getByRole('button', { name: 'Remove stats entry 1' }).click()
  await stats.getByRole('button', { name: 'Save' }).click()

  await expect(stats.getByRole('textbox')).toHaveCount(2)
  await page.getByRole('button', { name: 'Stop editing Inventory' }).click()
  await expect(card(page, 'Inventory')).toContainText('luck')
  await expect(card(page, 'Inventory')).not.toContainText('strength')
})

test('points at a bad list row instead of writing it', async ({ page }) => {
  await inspect(page, 'Inventory')
  const stats = page.getByRole('form', { name: 'stats' })

  await stats.getByLabel('stats entry 1', { exact: true }).fill('lots')
  await stats.getByRole('button', { name: 'Save' }).click()

  await expect(stats.getByRole('alert')).toContainText('Enter a number')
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
  await page.getByRole('row', { name: /^Difficulty/ }).click()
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
  await page.getByRole('row', { name: /^ServerConfig/ }).click()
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

  await page.getByRole('button', { name: 'New resource' }).click()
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

  await page.getByRole('button', { name: 'New resource' }).click()
  await page.getByLabel('Add resource', { exact: true }).fill('Season')
  await page.getByRole('button', { name: 'Add resource' }).click()

  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('never used')
})

test('replaces an immutable component without crashing the app', async ({ page }) => {
  await inspect(page, 'GeoPosition')
  const geo = card(page, 'GeoPosition')
  await expect(geo).toContainText('immutable')

  await geo.getByRole('textbox').fill('{"x": 12.5, "y": 34.5}')
  await geo.getByRole('button', { name: 'Save' }).click()

  await page.getByRole('button', { name: 'Stop editing GeoPosition' }).click()
  await expect(geo).toContainText('12.5')
  await page.getByRole('button', { name: 'Run query' }).click()
  await expect(page.getByText(/^\d+ matches/)).toBeVisible()
})

test('edits a pinned value from the Watch panel', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^Difficulty/ }).getByRole('button', { name: 'Watch Difficulty' }).click()
  const panel = page.getByRole('region', { name: 'Watching' })
  await panel.getByRole('button', { name: 'Show watched values' }).click()

  await panel.getByRole('button', { name: 'Difficulty value' }).click()
  await panel.getByRole('button', { name: 'Edit Difficulty' }).click()
  await panel.getByLabel('Variant').selectOption('Easy')
  await panel.getByRole('button', { name: 'Save' }).click()
  await panel.getByRole('button', { name: 'Stop editing Difficulty' }).click()

  await expect(panel).toContainText('"Easy"')
})

test('edits a component from the keyboard, starting in the table', async ({ page }) => {
  await page.getByRole('tab', { name: 'Entities' }).click()
  const search = page.getByRole('searchbox', { name: 'Search entities by name' })
  await search.fill('Unit')
  await search.press('ArrowDown')
  const row = page.getByRole('row', { name: /Unit \d+/ }).first()

  // Enter opens the row, and Enter again moves into its inspector.
  await page.keyboard.press('Enter')
  await expect(row).toHaveAttribute('data-state', 'selected')
  await expect(page.getByRole('button', { name: 'Health details' })).toBeVisible()
  await page.keyboard.press('Enter')
  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await expect(inspector.locator('[data-row-key]:focus')).toHaveCount(1)

  // e opens the focused component and puts the cursor in its first field.
  await page.keyboard.press('e')
  await expect(inspector.getByRole('button', { name: /^Stop editing/ })).toBeVisible()
  await expect(inspector.locator('input:focus, textarea:focus, select:focus')).toHaveCount(1)
})

test('d asks before removing a resource, and n or y answer', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('button', { name: 'New resource' }).click()
  await page.getByLabel('Add resource', { exact: true }).fill('Weather')
  await page.getByLabel('Add resource value').fill('{"wind": 1.5}')
  await page.getByRole('button', { name: 'Add resource' }).click()
  const row = page.getByRole('row', { name: /^Weather/ })
  await expect(row).toBeVisible()

  await row.focus()
  await page.keyboard.press('d')
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Remove Weather?')
  await page.keyboard.press('n')
  await expect(dialog).toHaveCount(0)
  await expect(row).toBeVisible()

  await row.focus()
  await page.keyboard.press('d')
  await page.keyboard.press('y')
  await expect(row).toHaveCount(0)
})

test('the pencil beside the pin edits, and so does clicking the value', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^Difficulty/ }).click()
  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  const pencil = inspector.getByRole('button', { name: 'Edit Difficulty' })

  await pencil.click()
  await expect(pencil).toHaveAttribute('aria-pressed', 'true')
  await expect(inspector.getByLabel('Variant')).toBeFocused()
  await pencil.click()
  await expect(inspector.getByLabel('Variant')).toHaveCount(0)

  await inspector.getByTitle('Click to edit Difficulty').click()
  await expect(inspector.getByRole('button', { name: 'Stop editing Difficulty' })).toBeVisible()
})
