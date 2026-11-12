import { expect, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('tab', { name: 'Query' }).click()
})

async function add(page: Page, list: string, component: string) {
  const input = page.getByLabel(list, { exact: true })
  await input.fill(component)
  await input.press('Enter')
}

async function addFilter(page: Page, component: string, path: string, operator: string, value: string) {
  await page.getByRole('button', { name: 'Add filter' }).click()
  await page.getByLabel('Filter component').last().fill(component)
  await page.getByLabel('Filter field').last().fill(path)
  await page.getByLabel('Filter operator').last().selectOption(operator)
  await page.getByLabel('Filter value').last().fill(value)
}

async function run(page: Page) {
  await page.getByRole('button', { name: 'Run query' }).click()
}

test('filters on component presence', async ({ page }) => {
  await add(page, 'Columns', 'Health')
  await add(page, 'With', 'Boss')
  await run(page)

  await expect(page.getByText(/^2 matches/)).toBeVisible()
  await expect(page.getByRole('cell', { name: '"current":51' })).toBeVisible()
})

test('excludes components and reports optional ones', async ({ page }) => {
  await add(page, 'With', 'Health')
  await add(page, 'Without', 'Boss')
  await add(page, 'Has', 'Inventory')
  await run(page)

  await expect(page.getByText(/^98 matches/)).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Has Inventory' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'No', exact: true }).first()).toBeVisible()

  // BRP groups rows by archetype, so entities with Inventory come later.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('cell', { name: 'Yes' }).first()).toBeVisible()
})

test('filters on values', async ({ page }) => {
  await add(page, 'Columns', 'Name')
  await addFilter(page, 'Health', 'current', '<', '10')
  await run(page)

  await expect(page.getByText(/^9 matches/)).toBeVisible()
})

test('sorts on a value', async ({ page }) => {
  await add(page, 'Columns', 'Health')
  await page.getByLabel('Sort component').fill('Health')
  await page.getByLabel('Sort field').fill('current')
  await page.getByLabel('Sort direction').selectOption('descending')
  await run(page)

  await expect(page.getByRole('row').nth(1)).toContainText('"current":100')
})

test('pages through results and inspects a row', async ({ page }) => {
  await add(page, 'Columns', 'Name')
  await add(page, 'With', 'Health')
  await run(page)

  await expect(page.getByText(/^100 matches/)).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Page 2 of 2')).toBeVisible()

  await page.getByRole('row', { name: /Unit \d+/ }).first().click()
  await expect(page.getByRole('heading', { name: 'Position' }).or(page.getByText('Position', { exact: true }))).toBeVisible()
})

test('live refresh updates values and pauses on other tabs', async ({ page }) => {
  await add(page, 'Columns', 'Position')
  await add(page, 'With', 'Boss')
  await run(page)
  await page.getByLabel('Live refresh').selectOption({ label: 'Live: 1s' })

  const cell = page.getByRole('cell', { name: /\[/ }).first()
  await expect(cell).toBeVisible()
  const first = await cell.textContent()
  await expect.poll(() => cell.textContent(), { timeout: 5000 }).not.toBe(first)

  await page.getByRole('tab', { name: 'Resources' }).click()
  let requests = 0
  page.on('request', (request) => {
    if (request.postData()?.includes('world.query')) requests += 1
  })
  await page.waitForTimeout(2500)
  expect(requests).toBe(0)
})

test('rejects an unknown component', async ({ page }) => {
  await addFilter(page, 'Nope', '', '=', '1')
  await run(page)

  await expect(page.getByRole('alert')).toContainText('Unknown component: Nope')
})

test('groups the picker by crate, with the app first', async ({ page }) => {
  await page.getByLabel('Columns', { exact: true }).focus()

  const groups = page.getByRole('listbox').getByRole('group')
  await expect(groups.first()).toHaveAttribute('aria-label', 'periscope_fixture')
  await expect(page.getByRole('option', { name: 'Health', exact: true })).toBeVisible()
})

test('picks a component from the list with the mouse', async ({ page }) => {
  await page.getByLabel('With', { exact: true }).fill('Bos')
  await page.getByRole('option', { name: 'Boss', exact: true }).click()

  await expect(page.getByRole('button', { name: 'Remove Boss from With' })).toBeVisible()
  await expect(page.getByLabel('With', { exact: true })).toHaveValue('')
})

test('picks a component with the keyboard', async ({ page }) => {
  const input = page.getByLabel('Has', { exact: true })
  await input.fill('Inven')
  await input.press('ArrowDown')
  await input.press('Enter')

  await expect(page.getByRole('button', { name: 'Remove Inventory from Has' })).toBeVisible()
})

test('closes the picker with Escape', async ({ page }) => {
  const input = page.getByLabel('Columns', { exact: true })
  await input.focus()
  await expect(page.getByRole('listbox')).toBeVisible()

  await input.press('Escape')

  await expect(page.getByRole('listbox')).toHaveCount(0)
})

test('picks a filter component into its field', async ({ page }) => {
  await page.getByRole('button', { name: 'Add filter' }).click()
  await page.getByLabel('Filter component').fill('Heal')
  await page.getByRole('option', { name: 'Health', exact: true }).click()

  await expect(page.getByLabel('Filter component')).toHaveValue('Health')
})

test('shows the picker above the results below it', async ({ page }) => {
  await add(page, 'With', 'Boss')
  await run(page)
  await expect(page.getByText(/^2 matches/)).toBeVisible()

  await page.getByLabel('Columns', { exact: true }).focus()

  await page.getByRole('option', { name: 'Stance', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove Stance from Columns' })).toBeVisible()
})

test('folds the builder into a summary after running', async ({ page }) => {
  await add(page, 'Columns', 'Health')
  await add(page, 'With', 'Boss')
  await run(page)

  await expect(page.getByLabel('Columns', { exact: true })).toBeHidden()
  await expect(page.getByText('Health', { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByLabel('With', { exact: true })).toBeVisible()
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
  const ascending = await names()
  expect(ascending).toEqual(ascending.toSorted(collator.compare))
})
