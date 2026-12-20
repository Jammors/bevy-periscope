import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  await page.getByRole('tab', { name: 'Entities' }).click()
})

test('pages through entities and inspects one', async ({ page }) => {
  await expect(page.getByText(/^\d+ entities in \d+ms$/)).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(51)

  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText(/^Page 2 of \d+$/)).toBeVisible()

  await page.getByRole('row', { name: /Unit \d+/ }).first().click()

  await expect(page.getByText('Health', { exact: true })).toBeVisible()
  await expect(page.getByText('Faction', { exact: true })).toBeVisible()
  await expect(page.getByText(/^current \d+ · max \d+$/)).toBeVisible()
  await page.getByRole('button', { name: 'Health details' }).click()
  await expect(page.getByText('current', { exact: true })).toBeVisible()
})

test('refreshing keeps the entity table on screen', async ({ page }) => {
  await expect(page.getByRole('row')).toHaveCount(51)

  await page.getByRole('tabpanel', { name: 'Entities' }).getByRole('button', { name: 'Refresh' }).click()

  await expect(page.getByRole('row')).toHaveCount(51)
})

test('shows only resources present in the world', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()

  await expect(page.getByText('GameClock', { exact: true })).toBeVisible()
  await expect(page.getByText('AccessibilityRequested')).toHaveCount(0)
})

test('keeps an expanded component open across entities', async ({ page }) => {
  await page.getByRole('button', { name: 'Next' }).click()
  const units = page.getByRole('row', { name: /Unit \d+/ })

  await units.first().click()
  await page.getByRole('button', { name: 'Health details' }).click()
  await expect(page.getByText('current', { exact: true })).toBeVisible()

  await units.nth(1).click()
  await expect(page.getByRole('button', { name: 'Health details' })).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByText('current', { exact: true })).toBeVisible()
})

test('expands and collapses every component', async ({ page }) => {
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('row', { name: /Unit \d+/ }).first().click()

  await page.getByRole('button', { name: 'Expand all' }).click()
  await expect(page.getByRole('button', { name: 'Health details' })).toHaveAttribute('aria-expanded', 'true')

  await page.getByRole('button', { name: 'Collapse all' }).click()
  await expect(page.getByRole('button', { name: 'Health details' })).toHaveAttribute('aria-expanded', 'false')
})

test('filters a long component list and groups Bevy types', async ({ page }) => {
  await page.getByRole('tab', { name: 'Query' }).click()
  const input = page.getByLabel('Add a component', { exact: true })
  await input.fill('NativeHandle')
  await input.press('Enter')
  await page.getByRole('button', { name: 'With', exact: true }).click()
  await page.getByRole('button', { name: 'Run query' }).click()
  await page.getByRole('row').nth(1).click()

  await expect(page.getByText(/^Bevy · \d+$/).filter({ visible: true })).toBeVisible()
  await page.getByLabel('Filter components').fill('seed')

  await expect(page.getByRole('button', { name: 'Seed details' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Name details' }).filter({ visible: true })).toHaveCount(0)
})

test('scrolls a long component list without squashing rows', async ({ page }) => {
  await page.getByRole('tab', { name: 'Query' }).click()
  const input = page.getByLabel('Add a component', { exact: true })
  await input.fill('NativeHandle')
  await input.press('Enter')
  await page.getByRole('button', { name: 'With', exact: true }).click()
  await page.getByRole('button', { name: 'Run query' }).click()
  await page.getByRole('row').nth(1).click()
  await page.getByRole('button', { name: 'Expand all' }).click()
  await page.getByRole('button', { name: 'Collapse all' }).click()

  const row = await page.getByRole('button', { name: 'Health details' }).boundingBox()
  expect(row?.height).toBe(40)

  const reason = page.getByText("Can't be read: this type has no serde support.").filter({ visible: true }).first()
  // The nearest card, since the page's frame is a card too.
  const card = reason.locator('xpath=ancestor::*[@data-slot="card"][1]')
  const [reasonBox, cardBox] = [await reason.boundingBox(), await card.boundingBox()]
  expect(reasonBox!.y + reasonBox!.height).toBeLessThanOrEqual(cardBox!.y + cardBox!.height)
})

test('saves an edit when its component is collapsed', async ({ page }) => {
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('row', { name: /Unit \d+/ }).first().click()
  const details = page.getByRole('button', { name: 'Health details' })
  await details.click()
  await page.getByRole('button', { name: 'max', exact: true }).click()
  await page.getByRole('textbox', { name: 'max', exact: true }).fill('321')

  await details.click()
  await details.click()

  await expect(page.getByRole('button', { name: 'max', exact: true })).toContainText('321')
})

test('keeps field names and values on the same line', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^GameClock/ }).click()
  const key = await page.getByText('tick', { exact: true }).boundingBox()
  const value = await page.getByText('tick', { exact: true }).locator('+ dd [data-value-field]').boundingBox()

  expect(value?.y).toBe(key?.y)
  expect(value?.height).toBe(key?.height)
})

test('shows JSON under its field name, unwrapped, in the Watch panel', async ({ page }) => {
  // Supply's upkeep has no reflection, so it's edited as JSON, among two readable fields.
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^Supply/ }).getByRole('button', { name: 'Watch Supply' }).click()
  const panel = page.getByRole('region', { name: 'Watching' })
  await panel.getByRole('button', { name: 'Show watched values' }).click()
  await panel.getByRole('button', { name: 'Supply value' }).click()

  const depot = await panel.getByText('depot', { exact: true }).boundingBox()
  const depotValue = await panel.getByText('depot', { exact: true }).locator('+ dd').boundingBox()
  const upkeep = await panel.getByText('upkeep', { exact: true }).boundingBox()
  const json = panel.getByText('upkeep', { exact: true }).locator('+ dd [data-value-field] > span').first()
  const upkeepValue = await json.boundingBox()

  // Other values stay beside their names, and the JSON goes under its name, across the row.
  expect(depotValue?.x).toBeGreaterThan(depot!.x + depot!.width)
  expect(upkeepValue?.y).toBeGreaterThan(upkeep!.y + upkeep!.height - 1)
  expect(Math.abs(upkeepValue!.x - upkeep!.x)).toBeLessThan(12)
  await expect(json).toHaveCSS('white-space', 'pre')
})

test('names vector fields instead of showing indexes', async ({ page }) => {
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('row', { name: /Unit \d+/ }).first().click()

  await expect(page.getByRole('button', { name: 'Position details', exact: true })).toContainText(/x -?[\d.]+ · y/)
  await page.getByRole('button', { name: 'Transform details', exact: true }).click()
  await expect(page.getByText('translation').filter({ visible: true })).toBeVisible()
})

test('searches resources by name', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  const search = page.getByLabel('Search resources')

  await search.fill('gameclock')
  await expect(page.getByText('GameClock', { exact: true })).toBeVisible()
  await expect(page.getByText('Difficulty', { exact: true })).toBeHidden()

  await search.fill('nothing here')
  await expect(page.getByText('No resources match this search.')).toBeVisible()

  await search.clear()
  await expect(page.getByText('Difficulty', { exact: true })).toBeVisible()
})

test('opens a resource in the inspector', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  // Scoped to the tab, since Entities' inspector can still be showing for a moment after the switch.
  const inspector = page.getByRole('tabpanel', { name: 'Resources' }).getByRole('complementary', { name: 'Inspector' })
  await expect(inspector).toContainText('Select a resource to inspect it.')

  const row = page.getByRole('row', { name: /^GameClock/ })
  await row.click()

  await expect(row).toHaveAttribute('data-state', 'selected')
  await expect(inspector.getByText(/::GameClock$/)).toBeVisible()
  await expect(inspector.getByRole('button', { name: 'Edit GameClock' })).toBeVisible()
})

test('groups resources by crate with engine crates collapsed', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await expect(page.getByText('GameClock', { exact: true })).toBeVisible()
  await expect(page.getByText('Time<Fixed>', { exact: true })).toBeHidden()

  await page.getByRole('row', { name: /bevy_time/ }).click()

  await expect(page.getByText('Time<Fixed>', { exact: true })).toBeVisible()
})

test('search finds resources in collapsed crates', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()

  await page.getByLabel('Search resources').fill('fixed')

  await expect(page.getByText('Time<Fixed>', { exact: true })).toBeVisible()
  await expect(page.getByText('GameClock', { exact: true })).toBeHidden()
})

test('switching tabs keeps the page and selection', async ({ page }) => {
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('row', { name: /Unit \d+/ }).first().click()
  await expect(page.getByText('Health', { exact: true })).toBeVisible()

  await page.getByRole('tab', { name: 'Resources' }).click()
  await expect(page.getByText('GameClock', { exact: true })).toBeVisible()
  await expect(page.getByText('Health', { exact: true })).toBeHidden()

  await page.getByRole('tab', { name: 'Entities' }).click()
  await expect(page.getByText(/^Page 2 of \d+$/)).toBeVisible()
  await expect(page.getByText('Health', { exact: true })).toBeVisible()
})

test('disconnects back to the connect screen', async ({ page }) => {
  await page.getByRole('button', { name: 'Disconnect' }).click()

  await expect(page.getByLabel('BRP URL')).toBeVisible()
})

test('searches entities by name as you type', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search entities by name' })
  await expect(page.getByRole('row')).toHaveCount(51)
  await page.keyboard.press('/')
  await expect(search).toBeFocused()
  await page.keyboard.type('mess')
  await expect(page.getByRole('row')).toHaveCount(2)
  await expect(page.getByRole('row', { name: 'Mess Hall' })).toBeVisible()
  await expect(page.getByText(/^1 of \d+ entities in \d+ms$/)).toBeVisible()

  await search.fill('no such entity')
  await expect(page.getByText('No entity names contain “no such entity”.')).toBeVisible()

  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(search).toHaveValue('')
  await expect(page.getByRole('row')).toHaveCount(51)

  await search.fill('drone')
  await search.press('Escape')
  await expect(search).toHaveValue('')
})

test('waits for the whole list before saying no name matches', async ({ page }) => {
  // Holds back the entity list until the search is typed.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('http://127.0.0.1:15702/**', async (route) => {
    if (route.request().postDataJSON()?.method === 'world.query') await held
    await route.fallback()
  })
  await page.reload()

  await page.getByRole('searchbox', { name: 'Search entities by name' }).fill('Mess Hall')
  await expect(page.getByText('Listing entities…')).toBeVisible()
  await expect(page.getByText(/^No entity names contain/)).toHaveCount(0)
  release()
  await expect(page.getByRole('row', { name: /^\d+v\d+ Mess Hall/ })).toBeVisible()
  await expect(page.getByText(/^No entity names contain/)).toHaveCount(0)
})

test('sorts entities by name', async ({ page }) => {
  const sort = page.getByRole('button', { name: 'Sort by name' })
  const header = page.getByRole('columnheader', { name: 'Sort by name' })
  const names = () => page.getByRole('row').locator('td:nth-child(2)').allTextContents()
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  await expect(page.getByRole('row')).toHaveCount(51)

  await sort.click()
  await expect(header).toHaveAttribute('aria-sort', 'ascending')
  const ascending = await names()
  expect(ascending).toEqual(ascending.toSorted(collator.compare))

  await sort.click()
  await expect(header).toHaveAttribute('aria-sort', 'descending')
  const descending = await names()
  expect(descending).toEqual(descending.toSorted((a, b) => collator.compare(b, a)))

  await sort.click()
  await expect(header).not.toHaveAttribute('aria-sort')
})

test('refreshes the entity table live', async ({ page }) => {
  let lists = 0
  page.on('request', (request) => {
    if (request.postData()?.includes('world.query')) lists += 1
  })
  const live = page.getByRole('button', { name: 'Live', exact: true })
  await expect(live).toHaveAttribute('aria-pressed', 'false')

  await live.click()

  await expect(live).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => lists, { timeout: 5000 }).toBeGreaterThanOrEqual(2)
})

test('follows the open resource live', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^GameClock/ }).click()
  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await expect(inspector.getByText('LIVE', { exact: true })).toBeVisible()

  const before = await inspector.innerText()
  await expect.poll(() => inspector.innerText(), { timeout: 5000 }).not.toBe(before)
})

test('pins values to the Watch panel, which stays across tabs', async ({ page }) => {
  const panel = page.getByRole('region', { name: 'Watching' })
  // Closed, the sidebar is a strip showing how many values are pinned.
  await expect(panel.getByRole('button', { name: 'Show watched values' })).toHaveText('0')

  // Units come after the first page, so search for one.
  await page.getByRole('searchbox', { name: 'Search entities by name' }).fill('Unit')
  await page.getByRole('row', { name: /Unit \d+/ }).first().click()
  const pin = page.getByRole('button', { name: /^Watch Unit \d+ · Health$/ })
  await pin.click()
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByRole('button', { name: 'Show watched values' })).toHaveText('1')
  await panel.getByRole('button', { name: 'Show watched values' }).click()
  await expect(panel.getByText(/^Unit \d+ · Health$/)).toBeVisible()

  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^GameClock/ }).click()
  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await inspector.getByRole('button', { name: 'Watch GameClock' }).click()
  await page.getByRole('tab', { name: 'Query' }).click()
  await expect(panel.getByText('GameClock', { exact: true })).toBeVisible()

  const clock = panel.getByRole('button', { name: 'GameClock value' })
  const before = await clock.textContent()
  await expect.poll(() => clock.textContent(), { timeout: 5000 }).not.toBe(before)

  await panel.getByRole('button', { name: 'Stop watching GameClock' }).click()
  await expect(panel.getByText('GameClock', { exact: true })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Clear all' }).click()
  await expect(panel).toContainText('Nothing pinned yet')
})

test('keeps pins after a reload', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('row', { name: /^GameClock/ }).getByRole('button', { name: 'Watch GameClock' }).click()

  // Reloading reconnects by itself, because Periscope remembers the connection.
  await page.reload()

  const panel = page.getByRole('region', { name: 'Watching' })
  await panel.getByRole('button', { name: 'Show watched values' }).click()
  await expect(panel.getByText('GameClock', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'GameClock value' })).toContainText('tick')
})

test('marks search matches, and Enter opens the only one', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search entities by name' })
  await search.fill('mess')
  const row = page.getByRole('row', { name: 'Mess Hall' })
  await expect(row.locator('mark')).toHaveText('Mess')

  await search.press('Enter')

  await expect(row).toHaveAttribute('data-state', 'selected')
  await expect(page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })).toContainText('Name')
})

test('Enter opens the only matching resource', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  const search = page.getByRole('searchbox', { name: 'Search resources' })
  await search.fill('gameclock')
  await expect(page.getByRole('row', { name: /^GameClock/ }).locator('mark')).toHaveText('GameClock')

  await search.press('Enter')

  await expect(page.getByRole('row', { name: /^GameClock/ })).toHaveAttribute('data-state', 'selected')
})

test('pins a whole entity from its row', async ({ page }) => {
  // Mess Hall may not be on the first page, so search for it.
  await page.getByRole('searchbox', { name: 'Search entities by name' }).fill('Mess Hall')
  const row = page.getByRole('row', { name: /Mess Hall/ })
  await row.getByRole('button', { name: 'Watch Mess Hall' }).click()

  // Pinning doesn't select the row.
  await expect(row).not.toHaveAttribute('data-state', 'selected')
  const panel = page.getByRole('region', { name: 'Watching' })
  await panel.getByRole('button', { name: 'Show watched values' }).click()
  const entity = panel.getByRole('button', { name: 'Mess Hall value' })
  await expect(entity).toContainText('ChildOf')

  await entity.click()
  await expect(panel.getByText('Name', { exact: true })).toBeVisible()
  // Exact, since TransformTreeChanged also starts with Transform.
  await expect(panel.getByRole('button', { name: 'Edit Mess Hall · Transform', exact: true })).toBeVisible()
})

test('pins a resource from its row, and marks one that cannot be read', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  const row = page.getByRole('row', { name: /^GameClock/ })
  await row.getByRole('button', { name: 'Watch GameClock' }).click()

  // Pinning doesn't select the row.
  await expect(row).not.toHaveAttribute('data-state', 'selected')
  const panel = page.getByRole('region', { name: 'Watching' })
  await panel.getByRole('button', { name: 'Show watched values' }).click()
  await expect(panel.getByRole('button', { name: 'GameClock value' })).toContainText('tick')

  // A resource without serde support can't be watched, so its row says why instead.
  const opaque = page.getByRole('row', { name: /^NativeContext/ })
  await expect(opaque).toContainText('OPAQUE')
  await expect(opaque.getByRole('button')).toHaveCount(0)
})

test('moves through entities with arrow and Vim keys', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search entities by name' })
  await search.fill('Unit')
  const units = page.getByRole('row', { name: /Unit \d+/ })

  // ↓ leaves the search bar for the first row, and j and k move like ↓ and ↑.
  await search.press('ArrowDown')
  await expect(units.first()).toBeFocused()
  await page.keyboard.press('j')
  await page.keyboard.press('j')
  await page.keyboard.press('k')
  await expect(units.nth(1)).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(units.nth(1)).toHaveAttribute('data-state', 'selected')

  // G goes to the last row on the page, and moving past it turns the page.
  await page.keyboard.press('G')
  await expect(units.last()).toBeFocused()
  await page.keyboard.press('j')
  await expect(page.getByText(/^Page 2 of \d+$/)).toBeVisible()
  await expect(units.first()).toBeFocused()

  // gg goes back to the first row, and moving before it turns back.
  await page.keyboard.press('k')
  await expect(page.getByText(/^Page 1 of \d+$/)).toBeVisible()
  await page.keyboard.press('g')
  await page.keyboard.press('g')
  await expect(units.first()).toBeFocused()
})

test('opens and closes resource crates with Vim keys', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByRole('searchbox', { name: 'Search resources' }).press('ArrowDown')
  const crate = page.getByRole('row', { name: /periscope_fixture/ })
  await expect(crate).toBeFocused()

  // The fixture's resources are sorted A to Z, so Difficulty comes first. l opens it.
  await page.keyboard.press('j')
  const difficulty = page.getByRole('row', { name: /^Difficulty/ })
  await expect(difficulty).toBeFocused()
  await page.keyboard.press('l')
  await expect(difficulty).toHaveAttribute('data-state', 'selected')

  // h backs up to the crate, and h again closes it.
  await page.keyboard.press('h')
  await expect(crate).toBeFocused()
  await page.keyboard.press('h')
  await expect(crate).toHaveAttribute('aria-expanded', 'false')
  await expect(difficulty).toHaveCount(0)

  // Engine crates start closed, and l on the last one opens it.
  await page.keyboard.press('G')
  const time = page.getByRole('row', { name: /bevy_time/ })
  await expect(time).toBeFocused()
  await page.keyboard.press('l')
  await expect(page.getByText('Time<Fixed>', { exact: true })).toBeVisible()
})

test('? lists the shortcuts, and number keys switch tabs', async ({ page }) => {
  await page.keyboard.press('?')
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(dialog).toContainText('Pin the row to the Watch panel')
  // Shortcuts are off once focus is in the list, which can trail its showing on a slow machine.
  await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  // Shortcuts are off while the list is open. The page behind it is hidden from the
  // accessibility tree, so the tab is checked once the list closes.
  await page.keyboard.press('2')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Entities' })).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('2')
  await expect(page.getByRole('tab', { name: 'Resources' })).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  await expect(dialog).toBeVisible()
})

test('pins the focused row with p, and turns pages with brackets', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search entities by name' })
  await search.fill('Unit')
  await search.press('ArrowDown')
  const first = page.getByRole('row', { name: /Unit \d+/ }).first()
  await expect(first).toBeFocused()

  await page.keyboard.press('p')
  await expect(first.getByRole('button', { name: /^Watch Unit \d+$/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('region', { name: 'Watching' })).toBeVisible()

  await page.keyboard.press(']')
  await expect(page.getByText(/^Page 2 of \d+$/)).toBeVisible()
  await expect(first).toBeFocused()
  await page.keyboard.press('[')
  await expect(page.getByText(/^Page 1 of \d+$/)).toBeVisible()
})

test("lists your entities apart from Bevy's own", async ({ page }) => {
  const owner = page.getByRole('group', { name: 'Whose entities' })
  const search = page.getByRole('searchbox', { name: 'Search entities by name' })
  // An entity's row, not the one saying nothing matched.
  const messHall = page.getByRole('row', { name: /^\d+v\d+ Mess Hall/ })
  await expect(owner.getByRole('button', { name: /^Yours/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('RESOURCE', { exact: true })).toHaveCount(0)
  // Searched for, since there are more of your entities than fit on a page.
  await search.fill('Mess Hall')
  await expect(messHall).toBeVisible()

  // Esc clears the search, then leaves it, so b reaches the page.
  await search.press('Escape')
  await search.press('Escape')
  await expect(search).not.toBeFocused()
  // b switches to Bevy's: resource holders, then systems and observers BRP can't see into.
  await page.keyboard.press('b')
  await expect(owner.getByRole('button', { name: /^Bevy/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('RESOURCE', { exact: true }).first()).toBeVisible()
  await search.fill('Mess Hall')
  await expect(messHall).toHaveCount(0)

  await owner.getByRole('button', { name: /^Yours/ }).click()
  await expect(messHall).toBeVisible()
})

test('pinning keeps the page still, and w opens the Watch sidebar', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  const row = page.getByRole('row', { name: /^GameClock/ })
  const before = await row.boundingBox()

  // The closed sidebar is always there, so the first pin doesn't move the page.
  await row.getByRole('button', { name: 'Watch GameClock' }).click()
  const panel = page.getByRole('region', { name: 'Watching' })
  await expect(panel.getByRole('button', { name: 'Show watched values' })).toHaveText('1')
  expect(await row.boundingBox()).toEqual(before)

  await page.keyboard.press('w')
  await expect(panel.getByRole('button', { name: 'GameClock value' })).toBeVisible()
  await page.keyboard.press('w')
  await expect(panel.getByRole('button', { name: 'GameClock value' })).toHaveCount(0)
})
