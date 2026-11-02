import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

test('pages through entities and inspects one', async ({ page }) => {
  await expect(page.getByText(/^\d+ entities$/)).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(51)

  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText(/^Page 2 of \d+$/)).toBeVisible()

  await page.getByRole('row', { name: /Unit \d+/ }).first().click()

  await expect(page.getByText('Health', { exact: true })).toBeVisible()
  await expect(page.getByText('Faction', { exact: true })).toBeVisible()
  await expect(page.getByText('current')).toBeVisible()
})

test('refreshing keeps the entity table on screen', async ({ page }) => {
  await expect(page.getByRole('row')).toHaveCount(51)

  await page.getByRole('button', { name: 'Refresh' }).click()

  await expect(page.getByRole('row')).toHaveCount(51)
})

test('shows only resources present in the world', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()

  await expect(page.getByText('GameClock', { exact: true })).toBeVisible()
  await expect(page.getByText('tick')).toBeVisible()
  await expect(page.getByText('AccessibilityRequested')).toHaveCount(0)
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

test('groups resources by crate with engine crates collapsed', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  await expect(page.getByText('GameClock', { exact: true })).toBeVisible()
  await expect(page.getByText('Time<Fixed>', { exact: true })).toBeHidden()

  await page.getByRole('button', { name: /bevy_time/ }).click()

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
