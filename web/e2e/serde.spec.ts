import { expect, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

const ACTIONS: Record<string, string> = { Columns: 'Show as a column', With: 'Must have' }

async function add(page: Page, list: string, component: string) {
  const input = page.getByLabel('Add a component', { exact: true })
  await input.fill(component)
  await input.press('Enter')
  await page.getByRole('button', { name: ACTIONS[list], exact: true }).click()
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
  await expect(labels.filter({ visible: true })).toHaveCount(1)
  // Telemetry itself is a plain struct, so the field holding the opaque type is named.
  const telemetry = page.getByText('Can\'t be read: field handle (NativeHandle) has no serde support').filter({ visible: true })
  await expect(telemetry).toBeVisible()
  const fields = page.getByRole('definition').filter({ hasText: 'NativeHandle · no serde' }).filter({ visible: true })
  await expect(fields).toBeVisible()
  await expect(page.getByText('Session', { exact: true })).toBeVisible()
})

test('refuses to filter on an unreadable component', async ({ page }) => {
  await page.getByRole('tab', { name: 'Query' }).click()
  const input = page.getByLabel('Add a component', { exact: true })
  await input.fill('NativeHandle')
  await input.press('Enter')

  await expect(page.getByText("NativeHandle has no serde support, so its values can't be filtered or sorted.")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Filter on a field…' })).toHaveCount(0)
})

test('shows resources that exist but cannot be read', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()

  await expect(page.getByText('NativeContext', { exact: true })).toBeVisible()
  await page.getByRole('row', { name: /^NativeContext/ }).click()
  await expect(page.getByText('Can\'t be read: this type has no serde support.')).toBeVisible()

  // The others still read, one unreadable resource doesn't spoil them.
  await page.getByRole('row', { name: /^ServerConfig/ }).click()
  await expect(page.getByText('maxPlayers')).toBeVisible()
})
