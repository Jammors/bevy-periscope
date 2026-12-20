import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import { choose } from './choose'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('tab', { name: 'Query' }).click()
})

async function pick(page: Page, component: string) {
  const input = page.getByLabel('Add a component', { exact: true })
  await input.fill(component)
  await input.press('Enter')
}

async function add(page: Page, list: 'With' | 'Without', component: string) {
  await pick(page, component)
  await page.getByRole('button', { name: list, exact: true }).click()
}

async function addFilter(page: Page, component: string, path: string, operator: string, value: string) {
  await pick(page, component)
  await page.getByRole('button', { name: 'Filter on a field…' }).click()
  await page.getByLabel('Filter field').fill(path)
  await choose(page.getByLabel('Filter operator'), operator)
  await page.getByLabel('Filter value').fill(value)
  await page.getByRole('button', { name: 'Add filter' }).click()
}

async function run(page: Page) {
  await page.getByRole('button', { name: 'Run query' }).click()
}

test('filters on component presence, with a column for each value but not for markers', async ({ page }) => {
  await add(page, 'With', 'Health')
  await add(page, 'With', 'Boss')
  await run(page)

  await expect(page.getByText(/^2 matches/)).toBeVisible()
  await expect(page.getByRole('cell', { name: /^current 51 · max / })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Health' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Boss' })).toHaveCount(0)
})

test('excludes components', async ({ page }) => {
  await add(page, 'With', 'Health')
  await add(page, 'Without', 'Boss')
  await run(page)

  await expect(page.getByText(/^98 matches/)).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Boss' })).toHaveCount(0)
})

test('filters on values', async ({ page }) => {
  await add(page, 'With', 'Name')
  await addFilter(page, 'Health', 'current', '<', '10')
  await run(page)

  await expect(page.getByText(/^9 matches/)).toBeVisible()
})

test('sorts on a value', async ({ page }) => {
  await add(page, 'With', 'Health')
  await pick(page, 'Health')
  await page.getByRole('button', { name: 'Sort by a field…' }).click()
  await page.getByLabel('Sort field').fill('current')
  await choose(page.getByLabel('Sort direction'), 'Descending')
  await page.getByRole('button', { name: 'Sort by this' }).click()
  await run(page)

  await expect(page.getByRole('row').nth(1)).toContainText('current 100')
})

test('pages through results and inspects a row', async ({ page }) => {
  await add(page, 'With', 'Health')
  await run(page)

  await expect(page.getByText(/^100 matches/)).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Page 2 of 2')).toBeVisible()

  await page.getByRole('row', { name: /Unit \d+/ }).first().click()
  await expect(page.getByRole('heading', { name: 'Position' }).or(page.getByText('Position', { exact: true }))).toBeVisible()
})

test('hides the inspector, and brings it back when a row is chosen', async ({ page }) => {
  await add(page, 'With', 'Health')
  await run(page)
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  await expect(inspector).toBeVisible()

  await page.getByRole('button', { name: 'Hide inspector' }).click()
  await expect(inspector).toHaveCount(0)
  // Remembered across a reload.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Show inspector' })).toBeVisible()
  await expect(inspector).toHaveCount(0)

  await page.getByRole('row', { name: /Unit \d+/ }).first().click()
  await expect(inspector).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hide inspector' })).toBeVisible()
})

test('live refresh updates values and pauses on other tabs', async ({ page }) => {
  await add(page, 'With', 'Position')
  await add(page, 'With', 'Boss')
  await run(page)
  await page.getByRole('button', { name: 'Live' }).click()
  await expect(page.getByRole('button', { name: 'Live' })).toHaveAttribute('aria-pressed', 'true')

  const cell = page.getByRole('cell', { name: /^x -?[\d.]+ · y / }).first()
  await expect(cell).toBeVisible()
  const first = await cell.textContent()
  await expect.poll(() => cell.textContent(), { timeout: 5000 }).not.toBe(first)

  await page.getByRole('tab', { name: 'Resources' }).click()
  let requests = 0
  // Only this query's requests, since Resources reads the world itself the first time it opens.
  page.on('request', (request) => {
    const body = request.postData() ?? ''
    if (body.includes('world.query') && body.includes('::Boss')) requests += 1
  })
  await page.waitForTimeout(2500)
  expect(requests).toBe(0)
})

test('rejects an unknown component', async ({ page }) => {
  await pick(page, 'Nope')

  await expect(page.getByRole('alert')).toContainText('No component is called Nope.')
  await expect(page.getByRole('button', { name: 'With', exact: true })).toHaveCount(0)
})

test('groups the picker by crate, with the app first', async ({ page }) => {
  await page.getByLabel('Add a component', { exact: true }).focus()

  const groups = page.getByRole('listbox').getByRole('group')
  await expect(groups.first()).toHaveAttribute('aria-label', 'periscope_fixture')
  await expect(page.getByRole('option', { name: 'Health', exact: true })).toBeVisible()
})

test('picks a component from the list with the mouse', async ({ page }) => {
  await page.getByLabel('Add a component', { exact: true }).fill('Bos')
  await page.getByRole('option', { name: 'Boss', exact: true }).click()
  await page.getByRole('button', { name: 'With', exact: true }).click()

  await expect(page.getByRole('button', { name: 'Remove Boss from With' })).toBeVisible()
  await expect(page.getByLabel('Add a component', { exact: true })).toHaveValue('')
})

test('picks a component with the keyboard', async ({ page }) => {
  const input = page.getByLabel('Add a component', { exact: true })
  await input.fill('Inven')
  await input.press('ArrowDown')
  await input.press('Enter')
  // The first choice has focus, and Without is the second.
  await expect(page.getByRole('button', { name: 'With', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')

  await expect(page.getByRole('button', { name: 'Remove Inventory from Without' })).toBeVisible()
})

test('closes the picker with Escape', async ({ page }) => {
  const input = page.getByLabel('Add a component', { exact: true })
  await input.focus()
  await expect(page.getByRole('listbox')).toBeVisible()

  await input.press('Escape')

  await expect(page.getByRole('listbox')).toHaveCount(0)
})

test('suggests field names for a filter', async ({ page }) => {
  await pick(page, 'Health')
  await page.getByRole('button', { name: 'Filter on a field…' }).click()

  await expect(page.getByLabel('Filter field')).toBeFocused()
  await page.getByLabel('Filter field').fill('cur')
  await page.getByRole('option', { name: 'current' }).click()
  await expect(page.getByLabel('Filter field')).toHaveValue('current')
})

test('adds a filter with Enter, and shows it as a chip', async ({ page }) => {
  await pick(page, 'Health')
  await page.getByRole('button', { name: 'Filter on a field…' }).click()
  await page.getByLabel('Filter field').fill('current')
  await choose(page.getByLabel('Filter operator'), '<')
  await page.getByLabel('Filter value').fill('10')
  await page.getByLabel('Filter value').press('Enter')

  await expect(page.getByRole('button', { name: 'Remove Health.current < 10 from Where' })).toBeVisible()
  await expect(page.getByText(/^\d+ matches/)).toHaveCount(0)
})

test('shows the picker above the results below it', async ({ page }) => {
  await add(page, 'With', 'Boss')
  await run(page)
  await expect(page.getByText(/^2 matches/)).toBeVisible()

  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Add a component', { exact: true }).focus()

  await page.getByRole('option', { name: 'Stance', exact: true }).click()
  await page.getByRole('button', { name: 'With', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove Stance from With' })).toBeVisible()
})

test('folds the builder into a summary after running', async ({ page }) => {
  await add(page, 'With', 'Health')
  await add(page, 'With', 'Boss')
  await run(page)

  await expect(page.getByLabel('Add a component', { exact: true })).toBeHidden()
  await expect(page.getByText('Health', { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByLabel('Add a component', { exact: true })).toBeVisible()
  await expect(page.getByText('Boss', { exact: true }).filter({ visible: true }).first()).toBeVisible()
})

test('shows and sorts by entity name', async ({ page }) => {
  await add(page, 'With', 'Health')
  await run(page)
  await expect(page.getByRole('columnheader', { name: 'Sort by name' })).toBeVisible()
  const names = () => page.getByRole('row').locator('td:nth-child(2)').allTextContents()
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

  await page.getByRole('button', { name: 'Sort by name' }).click()
  await expect(page.getByRole('columnheader', { name: 'Sort by name' })).toHaveAttribute('aria-sort', 'ascending')
  // The header changes before the sorted rows arrive, so wait for the rows.
  await expect(async () => {
    const ascending = await names()
    expect(ascending).toEqual(ascending.toSorted(collator.compare))
  }).toPass()
})

/** Clicks an export button, and returns the downloaded file's name and text. */
async function exportAs(page: Page, format: 'JSON' | 'CSV') {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: `Export as ${format}` }).click(),
  ])
  return { name: file.suggestedFilename(), text: await readFile((await file.path())!, 'utf8') }
}

test('exports every match, not just the page shown', async ({ page }) => {
  await add(page, 'With', 'Health')
  await run(page)
  await expect(page.getByText(/^100 matches/)).toBeVisible()

  const csv = await exportAs(page, 'CSV')
  expect(csv.name).toMatch(/^periscope-query-.*\.csv$/)
  const lines = csv.text.trimEnd().split('\r\n')
  expect(lines[0]).toBe('Entity,Name,Health')
  expect(lines).toHaveLength(101)
  await expect(page.getByText('Exported 100 matches as CSV')).toBeVisible()

  const json = JSON.parse((await exportAs(page, 'JSON')).text)
  expect(json).toHaveLength(100)
  expect(json[0].components['periscope_fixture::Health']).toHaveProperty('current')
})

test.describe('copying as Rust', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText())

  test('copies the query as a Bevy Query type, from Query and from the palette', async ({ page }) => {
    await add(page, 'With', 'Health')
    await add(page, 'Without', 'Boss')
    await addFilter(page, 'Health', 'current', '<', '50')
    await run(page)
    await expect(page.getByText(/^\d+ matches/)).toBeVisible()

    const expected = 'Query<(Entity, &Health), Without<Boss>>\n// then keep Health.current < 50'
    await page.getByRole('button', { name: 'Copy as Rust' }).click()
    await expect(page.getByText('Copied the query as Rust')).toBeVisible()
    expect(await clipboard(page)).toBe(expected)

    await page.evaluate(() => navigator.clipboard.writeText(''))
    await page.getByRole('tab', { name: 'Home' }).click()
    await page.keyboard.press('ControlOrMeta+k')
    await page.getByRole('combobox').fill('copy the query as rust')
    await page.getByRole('option', { name: /^Copy the query as Rust/ }).click()
    await expect.poll(() => clipboard(page)).toBe(expected)
  })
})

test('totals the columns over every match', async ({ page }) => {
  await add(page, 'With', 'Health')
  await add(page, 'With', 'Faction')
  await run(page)
  await expect(page.getByText(/^100 matches/)).toBeVisible()

  await page.getByRole('button', { name: 'Totals' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Totals for 100 matches')).toBeVisible()
  await expect(dialog.getByText('Health.current', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/^min [\d.,-]+ · max [\d.,-]+ · average [\d.,-]+$/).first()).toBeVisible()
  const faction = dialog.getByRole('list', { name: 'Faction values' })
  await expect(faction.getByText(/^Allies \d+$/)).toBeVisible()
  await expect(faction.getByText(/^Axis \d+$/)).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('has nothing to total without a column', async ({ page }) => {
  // Boss is a marker, so it has no column.
  await add(page, 'With', 'Boss')
  await run(page)
  await expect(page.getByRole('button', { name: 'Totals' })).toBeDisabled()
})

test('lights up rows whose values change, while Live is on', async ({ page }) => {
  await add(page, 'With', 'Position')
  await add(page, 'With', 'Boss')
  await run(page)
  const changed = page.locator('tbody tr').and(page.locator('.ps-changed, .ps-changed-again'))
  await expect(page.getByRole('cell', { name: /^x -?[\d.]+ · y / }).first()).toBeVisible()
  // Only live refreshes are compared, so nothing lights up while Live is off.
  await page.waitForTimeout(2500)
  await expect(changed).toHaveCount(0)

  await page.getByRole('button', { name: 'Live' }).click()
  // Two refreshes have to finish before anything can light up, and CI's are slower.
  await expect.poll(() => changed.count(), { timeout: 15_000 }).toBeGreaterThan(0)
})
