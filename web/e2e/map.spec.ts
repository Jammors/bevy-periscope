import { expect, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('tab', { name: 'Map' }).click()
  await expect(page.getByText(/^\d+ entities in \d+ trees?$/)).toBeVisible()
})

const node = (page: Page, name: string) => page.getByRole('button', { name, exact: false })

test('shows the hierarchy, opening roots by default', async ({ page }) => {
  await expect(node(page, /^Base\b/)).toBeVisible()
  await expect(node(page, /^Barracks\b/)).toBeVisible()
  await expect(node(page, /^Unit 0\b/)).toBeVisible()
  await expect(node(page, /^Unit 10\b/)).toBeVisible()
  await expect(node(page, /^Unit 11\b/)).toHaveCount(0)
})

test('expands and collapses a branch', async ({ page }) => {
  await page.getByRole('button', { name: 'Expand Unit 10' }).click()
  await expect(node(page, /^Unit 11\b/)).toBeVisible()

  await page.getByRole('button', { name: 'Collapse Unit 10' }).click()
  await expect(node(page, /^Unit 11\b/)).toHaveCount(0)
})

test('opens the inspector from a node', async ({ page }) => {
  await node(page, /^Unit 20\b/).click()

  await expect(node(page, /^Unit 20\b/)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true }).getByText('Health', { exact: true })).toBeVisible()
})

test('pages through a parent with many children', async ({ page }) => {
  await expect(node(page, /^Drone 50\b/)).toBeVisible()
  await expect(node(page, /^Drone 51\b/)).toHaveCount(0)

  await page.getByRole('button', { name: 'Show more (70 hidden)' }).click()

  await expect(node(page, /^Drone 100\b/)).toBeVisible()
})

test('shows entities without a name', async ({ page }) => {
  await expect(page.getByRole('button', { name: /^Unnamed\b/ }).first()).toBeVisible()
})

test('works from the keyboard', async ({ page }) => {
  await page.getByRole('button', { name: 'Expand Unit 30' }).focus()
  await page.keyboard.press('Enter')

  await expect(node(page, /^Unit 31\b/)).toBeVisible()
})

test('groups entities into archetypes', async ({ page }) => {
  await page.getByRole('button', { name: 'Archetypes' }).click()
  await expect(page.getByText(/^\d+ archetypes/)).toBeVisible()

  await page.getByRole('button', { name: /Health/ }).first().click()

  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await expect(inspector.getByText('Health', { exact: true })).toBeVisible()
})

test('plots entities by position', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()

  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()
  await expect(page.getByLabel('Plane')).toHaveValue('xy')
  await expect(page.getByRole('img', { name: /Top-down map/ })).toBeVisible()

  await page.getByRole('button', { name: 'Fit' }).click()
  await page.getByText('Parent links').click()
})

test('shows which systems read and write a resource', async ({ page }) => {
  await page.getByRole('button', { name: 'Data flow' }).click()
  await expect(page.getByRole('button', { name: 'advance_clock' })).toBeVisible()

  await page.getByRole('button', { name: /GameClock/ }).click()

  const writers = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await expect(writers.getByText('Written by')).toBeVisible()
  await expect(writers.getByText('advance_clock')).toBeVisible()
  await expect(writers.getByText('drift_positions')).toBeVisible()
})

test('shows Bevy systems from other schedules on request', async ({ page }) => {
  await page.getByRole('button', { name: 'Data flow' }).click()
  await page.getByLabel('Schedule').selectOption('PostUpdate')
  await expect(page.getByText('No systems to show in PostUpdate')).toBeVisible()

  await page.getByRole('checkbox', { name: 'Hide Bevy systems' }).click()

  await expect(page.getByRole('button', { name: 'propagate_parent_transforms' })).toBeVisible()
})

test('the hierarchy finds the fixture world', async ({ page }) => {
  await expect(page.getByText(/^[1-9]\d* entities in [1-9]\d* trees?$/)).toBeVisible()
  await expect(page.getByText('No parent and child entities yet')).toHaveCount(0)
})

test('the spatial map finds the fixture world', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()

  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()
  await expect(page.getByText('No entities have a position')).toHaveCount(0)
})

/** Answers every world query with no rows, like an app with nothing to show. */
async function emptyWorld(page: Page) {
  await page.route('http://127.0.0.1:15702/**', async (route) => {
    const isQuery = route.request().postData()?.includes('world.query')
    if (!isQuery) {
      return route.continue()
    }
    await route.fulfill({
      json: { jsonrpc: '2.0', id: 1, result: [] },
      headers: { 'Access-Control-Allow-Origin': 'http://localhost:5173' },
    })
  })
}

test('explains an empty hierarchy', async ({ page }) => {
  await emptyWorld(page)
  await page.getByRole('button', { name: 'Refresh' }).click()

  await expect(page.getByText('No parent and child entities yet')).toBeVisible()
})

test('explains an empty spatial map', async ({ page }) => {
  await emptyWorld(page)
  await page.getByRole('button', { name: 'Spatial' }).click()

  await expect(page.getByText('No entities have a position')).toBeVisible()
})
