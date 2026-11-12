import { expect, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

async function add(page: Page, list: string, component: string) {
  const input = page.getByLabel(list, { exact: true })
  await input.fill(component)
  await input.press('Enter')
}

async function run(page: Page) {
  await page.getByRole('button', { name: 'Run query' }).click()
}

test('shows renamed serde fields', async ({ page }) => {
  await page.getByRole('tab', { name: 'Query' }).click()
  await add(page, 'Columns', 'Loadout')
  await add(page, 'With', 'Boss')
  await run(page)

  await expect(page.getByRole('cell', { name: /"primaryWeapon":"Crossbow"/ }).first()).toBeVisible()
})

test('labels unreadable components in query results and the inspector', async ({ page }) => {
  await page.getByRole('tab', { name: 'Query' }).click()
  await add(page, 'Columns', 'NativeHandle')
  await add(page, 'Columns', 'Telemetry')
  await add(page, 'Columns', 'Seed')
  await add(page, 'With', 'NativeHandle')
  await run(page)

  await expect(page.getByText(/^4 matches/)).toBeVisible()
  const row = page.getByRole('row').nth(1)
  await expect(row.getByText("Can't be read")).toHaveCount(2)

  await row.click()
  const labels = page.getByText("Can't be read: this type has no serde support.")
  await expect(labels.filter({ visible: true })).toHaveCount(2)
  await expect(page.getByText('Session', { exact: true })).toBeVisible()
})

test('refuses to filter on an unreadable component', async ({ page }) => {
  await page.getByRole('tab', { name: 'Query' }).click()
  await page.getByRole('button', { name: 'Add filter' }).click()
  await page.getByLabel('Filter component').fill('NativeHandle')
  await page.getByLabel('Filter value').fill('1')
  await run(page)

  await expect(page.getByRole('alert')).toContainText('NativeHandle has no serde support')
})

test('shows resources that exist but cannot be read', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()

  await expect(page.getByText('NativeContext', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /^NativeContext/ }).click()
  await expect(page.getByText('Can\'t be read: this type has no serde support.')).toBeVisible()
  await expect(page.getByText('maxPlayers')).toBeVisible()
})
