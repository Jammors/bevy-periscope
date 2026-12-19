import { expect, type Locator, type Page, test } from '@playwright/test'
import { choose } from './choose'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

/** Opens an entity with the given component in the inspector, in edit mode. */
async function inspect(page: Page, component: string) {
  await page.getByRole('tab', { name: 'Query' }).click()
  const input = page.getByLabel('Add a component', { exact: true })
  await input.fill(component)
  await input.press('Enter')
  await page.getByRole('button', { name: 'With', exact: true }).click()
  await page.getByRole('button', { name: 'Run query' }).click()
  await page.getByRole('row').nth(1).click()
  await page.getByRole('button', { name: `${component} details` }).click()
  await page.getByRole('button', { name: `Edit ${component}` }).click()
}

function card(page: Page, title: string) {
  const cardTitle = page.locator('[data-slot=card-title]', { hasText: new RegExp(`^${title}$`) })
  // The innermost card, since the page's frame is a card too.
  return page.locator('[data-slot=card]:not(:has([data-slot=card]))').filter({ has: cardTitle }).filter({ visible: true })
}

/** Opens a value's editor by clicking its box, and returns the input. */
async function field(scope: Locator, label: string) {
  await scope.getByRole('button', { name: label, exact: true }).click()
  return scope.getByRole('textbox', { name: label, exact: true })
}

/** Opens an enum's dropdown by clicking its box, which opens its list, and picks a variant. */
async function pickVariant(scope: Locator, name: string) {
  await scope.getByRole('button', { name: 'Variant', exact: true }).click()
  await scope.page().getByRole('option', { name, exact: true }).click()
}

test('edits a number field, saving on Enter', async ({ page }) => {
  const max = 200 + (Date.now() % 700)
  await inspect(page, 'Health')
  const health = card(page, 'Health')

  await (await field(health, 'max')).fill(String(max))
  await page.keyboard.press('Enter')

  await expect(health.getByRole('textbox', { name: 'max' })).toHaveCount(0)
  await expect(health.getByRole('button', { name: 'max', exact: true })).toContainText(String(max))
})

test('holds a value the app changes every frame still while it is edited', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^GameClock/ }).click()
  const clock = card(page, 'GameClock')

  const tick = await field(clock, 'tick')
  const started = await tick.inputValue()
  // Until two live updates have arrived, which used to replace the value under the caret.
  let reads = countReads(page, 'GameClock')
  await expect.poll(reads).toBeGreaterThanOrEqual(2)
  await expect(tick).toHaveValue(started)

  const target = 1_000_000_000 + (Date.now() % 1_000_000)
  await tick.fill(String(target))
  reads = countReads(page, 'GameClock')
  await expect.poll(reads).toBeGreaterThanOrEqual(2)
  await expect(tick).toHaveValue(String(target))
  await page.keyboard.press('Enter')

  // The app carries on counting from the saved value.
  const shown = clock.getByRole('button', { name: 'tick', exact: true })
  await expect(clock.getByRole('textbox', { name: 'tick' })).toHaveCount(0)
  await expect.poll(async () => Number(await shown.innerText())).toBeGreaterThanOrEqual(target)
})

/**
 * Holds back the live watch, and once `hold` is called, the reads after it too, so only what
 * was saved can put a new value on screen.
 */
async function holdReads(page: Page) {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let holding = false
  await page.route('http://127.0.0.1:15702/**', async (route) => {
    const method: string = route.request().postDataJSON()?.method ?? ''
    if (method.endsWith('+watch') || (holding && method.startsWith('world.get'))) await held
    await route.fallback()
  })
  return { hold: () => (holding = true), release }
}

/** Counts the app's answers to reads that mention `text`, such as a resource's name, from now on. */
function countReads(page: Page, text: string) {
  let count = 0
  page.on('response', (response) => {
    const body = response.request().postData() ?? ''
    if (body.includes('world.get') && body.includes(text)) count += 1
  })
  return () => count
}

test('shows a saved value straight away, before the app reads it back', async ({ page }) => {
  const reads = await holdReads(page)
  const max = 200 + (Date.now() % 700)
  await inspect(page, 'Health')
  const health = card(page, 'Health')

  await (await field(health, 'max')).fill(String(max))
  reads.hold()
  await page.keyboard.press('Enter')

  await expect(health.getByRole('button', { name: 'max', exact: true })).toContainText(String(max))
  reads.release()
})

test('shows a saved checkbox straight away, before the app reads it back', async ({ page }) => {
  const reads = await holdReads(page)
  await inspect(page, 'Inventory')
  const locked = card(page, 'Inventory').getByRole('checkbox', { name: 'locked' })
  const wasChecked = await locked.isChecked()

  reads.hold()
  await locked.click()

  await expect(locked).toBeChecked({ checked: !wasChecked })
  reads.release()
})

test('shows a saved enum variant straight away, before the app reads it back', async ({ page }) => {
  const reads = await holdReads(page)
  await inspect(page, 'Faction')
  const faction = card(page, 'Faction')
  const variant = faction.getByRole('button', { name: 'Variant', exact: true })
  // Whichever isn't current, since other tests change it too.
  const next = (await variant.innerText()).includes('Neutral') ? 'Allies' : 'Neutral'

  reads.hold()
  await pickVariant(faction, next)

  await expect(variant).toContainText(next)
  reads.release()
})

test('shows an added list item straight away, before the app reads it back', async ({ page }) => {
  const reads = await holdReads(page)
  await inspect(page, 'Inventory')
  const inventory = card(page, 'Inventory')
  await expect(inventory.getByRole('button', { name: 'Add to items' })).toBeVisible()
  const added = `items.${await inventory.getByRole('button', { name: /^items\.\d+$/ }).count()}`

  reads.hold()
  await inventory.getByRole('button', { name: 'Add to items' }).click()

  await expect(inventory.getByRole('button', { name: added, exact: true })).toBeVisible()
  reads.release()
  // Leaves the shared fixture as it was.
  await inventory.getByRole('button', { name: `Remove ${added}`, exact: true }).click()
  await expect(inventory.getByRole('button', { name: added, exact: true })).toHaveCount(0)
})

test('rejects text in a number field without writing', async ({ page }) => {
  await inspect(page, 'Health')
  const health = card(page, 'Health')

  await (await field(health, 'max')).fill('abc')
  await page.keyboard.press('Enter')

  await expect(health.getByRole('alert')).toHaveText('Enter a number.')
})

test('Escape puts a value back without writing it', async ({ page }) => {
  await inspect(page, 'Health')
  const health = card(page, 'Health')

  await (await field(health, 'max')).fill('987654')
  await page.keyboard.press('Escape')

  await expect(health.getByRole('textbox', { name: 'max' })).toHaveCount(0)
  await expect(health.getByRole('button', { name: 'max', exact: true })).toBeFocused()
  await expect(health).not.toContainText('987654')
})

test('a click anywhere on a row edits its value', async ({ page }) => {
  await inspect(page, 'Health')
  const health = card(page, 'Health')

  await health.locator('dt', { hasText: /^max$/ }).click()

  await expect(health.getByRole('textbox', { name: 'max', exact: true })).toBeFocused()
  await expect(health.getByRole('textbox', { name: 'current', exact: true })).toHaveCount(0)
})

test('arrow keys move between values, and Enter edits one', async ({ page }) => {
  await inspect(page, 'Health')
  const health = card(page, 'Health')

  await health.getByRole('button', { name: 'current', exact: true }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(health.getByRole('button', { name: 'max', exact: true })).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(health.getByRole('textbox', { name: 'max', exact: true })).toBeFocused()
})

test('edits a boolean field', async ({ page }) => {
  await inspect(page, 'Inventory')
  const locked = page.getByRole('checkbox', { name: 'locked' })
  const wasChecked = await locked.isChecked()

  await locked.click()

  await expect(page.getByRole('checkbox', { name: 'locked' })).toBeChecked({ checked: !wasChecked })
  // Still so once the app's live update arrives, since a click that also reached the row once
  // wrote the old value back straight after, and the checkbox showed the new one for a moment.
  await page.waitForTimeout(1500)
  await expect(page.getByRole('checkbox', { name: 'locked' })).toBeChecked({ checked: !wasChecked })
})

// The fixture is shared, so these change only an item they add, and leave the rest as they were.
test('adds, changes and removes a list item', async ({ page }) => {
  await inspect(page, 'Inventory')
  const inventory = card(page, 'Inventory')
  const items = inventory.getByRole('button', { name: /^items\.\d+$/ })
  // Counted once the tree is drawn, which the Add button shows.
  await expect(inventory.getByRole('button', { name: 'Add to items' })).toBeVisible()
  const before = await items.count()
  const added = `items.${before}`

  await inventory.getByRole('button', { name: 'Add to items' }).click()
  await (await field(inventory, added)).fill('Torch')
  await page.keyboard.press('Enter')
  await expect(inventory.getByRole('button', { name: added, exact: true })).toContainText('Torch')

  // BRP merges lists, so this only works if the whole component was replaced.
  await inventory.getByRole('button', { name: `Remove ${added}`, exact: true }).click()
  await expect(items).toHaveCount(before)
  await expect(inventory).not.toContainText('Torch')
})

test('adds, renames, changes and removes a map entry', async ({ page }) => {
  await inspect(page, 'Inventory')
  const inventory = card(page, 'Inventory')

  await inventory.getByRole('button', { name: 'Add to stats' }).click()
  await inventory.getByLabel(/^stats\.key\d+ key$/).fill('luck')
  await page.keyboard.press('Enter')
  await (await field(inventory, 'stats.luck')).fill('7')
  await page.keyboard.press('Enter')
  await expect(inventory.getByRole('button', { name: 'stats.luck', exact: true })).toContainText('7')

  await inventory.getByRole('button', { name: 'Remove stats.luck', exact: true }).click()

  await expect(inventory.getByRole('button', { name: 'stats.luck', exact: true })).toHaveCount(0)
  await expect(inventory.getByRole('button', { name: /^stats\./ }).first()).toBeVisible()
})

test('points at a bad map value instead of writing it', async ({ page }) => {
  await inspect(page, 'Inventory')
  const inventory = card(page, 'Inventory')
  const entry = await inventory.getByRole('button', { name: /^stats\./ }).first().getAttribute('aria-label')

  await (await field(inventory, entry!)).fill('lots')
  await page.keyboard.press('Enter')

  await expect(inventory.getByRole('alert')).toContainText('Enter a number')
})

test('asks before a write that resets a field serde skips', async ({ page }) => {
  await inspect(page, 'Loadout')
  const loadout = card(page, 'Loadout')
  const json = await field(loadout, 'Value')

  await json.fill(`${await json.inputValue()} `)
  await page.keyboard.press('Control+Enter')
  await expect(loadout).toContainText('resets any fields hidden from serde')
  await expect(card(page, 'CooldownReadout')).toContainText('3')

  await loadout.getByRole('button', { name: 'Confirm' }).click()
  await page.getByRole('button', { name: 'Refresh' }).last().click()

  await expect(card(page, 'CooldownReadout')).toContainText('0')
})

test('changes an enum variant from a dropdown, then its data', async ({ page }) => {
  await inspect(page, 'Faction')
  const faction = card(page, 'Faction')

  await pickVariant(faction, 'Axis')
  await (await field(faction, '0')).fill('Orcs')
  await page.keyboard.press('Enter')

  await expect(faction).toContainText('"Orcs"')
})

test('changes a resource enum from a dropdown', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^Difficulty/ }).click()
  const difficulty = card(page, 'Difficulty')

  await pickVariant(difficulty, 'Easy')

  await expect(difficulty.getByRole('button', { name: 'Variant' })).toContainText('Easy')
})

test('learns renamed enum variants from the rejected write', async ({ page }) => {
  await inspect(page, 'Stance')
  const stance = card(page, 'Stance')

  await pickVariant(stance, 'Stunned')
  await expect(stance.getByRole('alert')).toContainText('renames its variants')

  await choose(stance.getByRole('combobox', { name: 'Variant' }), 'stunned')
  await (await field(stance, '0')).fill('5')
  await page.keyboard.press('Enter')

  await expect(stance).toContainText('stunned')
})

test('edits a resource with renamed fields as a whole', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^ServerConfig/ }).click()
  const config = card(page, 'ServerConfig')

  await (await field(config, 'Value')).fill('{"host": "0.0.0.0", "maxPlayers": 16}')
  await page.keyboard.press('Control+Enter')

  await expect(config.getByRole('textbox')).toHaveCount(0)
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
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: 'Add resource' }).click()

  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('never used')
})

test('replaces an immutable component without crashing the app', async ({ page }) => {
  await inspect(page, 'GeoPosition')
  const geo = card(page, 'GeoPosition')
  await expect(geo).toContainText('immutable')

  await (await field(geo, 'Value')).fill('{"x": 12.5, "y": 34.5}')
  await page.keyboard.press('Control+Enter')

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
  await pickVariant(panel, 'Easy')

  await expect(panel.getByRole('button', { name: 'Variant' })).toContainText('Easy')
})

test('edits a component from the keyboard, starting in the table', async ({ page }) => {
  await page.getByRole('tab', { name: 'Entities' }).click()
  const search = page.getByRole('searchbox', { name: 'Search entities by name' })
  await search.fill('Unit')
  await search.press('ArrowDown')
  const row = page.getByRole('row', { name: /Unit \d+/ }).first()
  // The tab loads as it opens, so focus reaches the row once it has loaded.
  await expect(row).toBeFocused()

  // Enter opens the row, and Enter again moves into its inspector.
  await page.keyboard.press('Enter')
  await expect(row).toHaveAttribute('data-state', 'selected')
  await expect(page.getByRole('button', { name: 'Health details' })).toBeVisible()
  await page.keyboard.press('Enter')
  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await expect(inspector.locator('[data-row-key]:focus')).toHaveCount(1)

  // e opens the focused component and focuses its first value, which Enter then edits.
  await page.keyboard.press('e')
  await expect(inspector.getByRole('button', { name: /^Edit /, pressed: true })).toBeVisible()
  await expect(inspector.locator('[data-value-field]:focus')).toHaveCount(1)
  await page.keyboard.press('Enter')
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
  // y and n only answer once focus is in the dialog, which can trail its showing on a slow machine.
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('n')
  await expect(dialog).toHaveCount(0)
  await expect(row).toBeVisible()

  await row.focus()
  await page.keyboard.press('d')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('y')
  await expect(row).toHaveCount(0)
})

test('the pencil turns edit mode on and off, and a click edits a value', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^Difficulty/ }).click()
  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  const pencil = inspector.getByRole('button', { name: 'Edit Difficulty' })

  await pencil.click()
  await expect(pencil).toHaveAttribute('aria-pressed', 'true')
  await expect(inspector.getByRole('button', { name: 'Variant' })).toBeFocused()
  await pencil.click()
  await expect(pencil).toHaveAttribute('aria-pressed', 'false')

  // A click edits just that value, without edit mode.
  await inspector.getByRole('button', { name: 'Variant' }).click()
  await expect(page.getByRole('listbox')).toBeVisible()
  await expect(pencil).toHaveAttribute('aria-pressed', 'false')
})
