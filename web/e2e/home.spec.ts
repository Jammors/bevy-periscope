import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

test('opens on Home, and the logo, the tab and 0 return to it', async ({ page }) => {
  const home = page.getByRole('tab', { name: 'Home' })
  await expect(home).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: 'Your app at a glance.' })).toBeVisible()

  await page.getByRole('tab', { name: 'Entities' }).click()
  await page.getByRole('link', { name: 'Bevy Periscope' }).click()
  await expect(home).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('8')
  await expect(page.getByRole('tab', { name: 'Visualize' })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('0')
  await expect(home).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('tab', { name: 'Query' }).click()
  await home.click()
  await expect(home).toHaveAttribute('aria-selected', 'true')
})

test('counts your components, and opens the entities with one', async ({ page }) => {
  const components = page.getByRole('region', { name: 'Your components' })
  const health = components.getByRole('button', { name: /^Health\b/ })
  await expect(health).toContainText('100')
  // Bevy's own components aren't listed.
  await expect(components.getByRole('button', { name: /^Transform\b/ })).toHaveCount(0)

  await health.click()

  await expect(page.getByRole('tab', { name: 'Query' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText(/^100 matches/)).toBeVisible()
})

test("names your types that systems use but aren't registered", async ({ page }) => {
  // The fixture's Patrol resource derives only Resource, and a system moves the scout with it.
  const note = page.getByRole('region', { name: 'Your components' }).getByText(/registered for reflection, so BRP/)
  await expect(note).toHaveText(/^1 of your types isn't registered for reflection, so BRP can't see it: Patrol\.$/)
  await expect(note.getByText('Patrol', { exact: true })).toHaveAttribute('title', 'periscope_fixture::Patrol')
})

test('lists your resources, and opens one', async ({ page }) => {
  const resources = page.getByRole('region', { name: 'Your resources' })
  await expect(resources.getByRole('button', { name: /^NativeContext/ })).toContainText('OPAQUE')
  await expect(resources.getByRole('button', { name: /^Time\b/ })).toHaveCount(0)

  await resources.getByRole('button', { name: /^GameClock/ }).click()

  await expect(page.getByLabel('GameClock panel')).toBeVisible()
})

test('shows the app, and opens the palette from its search', async ({ page }) => {
  await expect(page.getByText(/^Since .+ · read in \d+ms$/)).toBeVisible()
  // Every method the fixture offers, so nothing is said to be missing.
  await expect(page.getByRole('region', { name: 'Not available in this app' })).toHaveCount(0)

  await page.getByRole('button', { name: /^Search entities, resources/ }).click()

  await expect(page.getByRole('dialog', { name: 'Search and commands' })).toBeVisible()
})

test('counts saved queries, and runs one', async ({ page }) => {
  const saved = page.getByRole('region', { name: 'Saved queries' })
  await expect(saved).toContainText('Save a query on the Query tab')

  await page.getByRole('tab', { name: 'Query' }).click()
  const input = page.getByLabel('Add a component', { exact: true })
  await input.fill('Boss')
  await input.press('Enter')
  await page.getByRole('button', { name: 'With', exact: true }).click()
  await page.getByRole('button', { name: 'Run query' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByLabel('Query name').fill('Bosses')
  await page.keyboard.press('Enter')

  await page.getByRole('tab', { name: 'Home' }).click()
  const bosses = saved.getByRole('button', { name: /^Bosses/ })
  await expect(bosses).toContainText('2 matches')
  await bosses.click()

  await expect(page.getByText(/^2 matches/)).toBeVisible()
})
