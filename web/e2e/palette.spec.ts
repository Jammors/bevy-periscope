import { expect, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

function palette(page: Page) {
  return page.getByRole('dialog', { name: 'Search and commands' })
}

/** Opens the palette with Ctrl+K and types a search. */
async function search(page: Page, text: string) {
  await page.keyboard.press('Control+k')
  await expect(palette(page)).toBeVisible()
  await page.getByRole('combobox', { name: /Search entities/ }).fill(text)
}

test('opens an entity found by name', async ({ page }) => {
  await search(page, 'mess hall')
  const first = palette(page).getByRole('option').first()
  await expect(first).toHaveText(/^Mess Hall/)
  await expect(first).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('Enter')

  await expect(palette(page)).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Entities' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Name details' }).filter({ visible: true })).toContainText('Mess Hall')
})

test('opens a resource', async ({ page }) => {
  await search(page, 'gameclock')
  await expect(palette(page).getByRole('option').first()).toHaveText(/^GameClock/)
  await page.keyboard.press('Enter')

  await expect(page.getByRole('tab', { name: 'Resources' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('GameClock panel')).toBeVisible()
})

test('queries the entities with a component', async ({ page }) => {
  await search(page, 'with boss')
  await expect(palette(page).getByRole('option').first()).toHaveText(/^Entities with Boss/)
  await page.keyboard.press('Enter')

  await expect(page.getByRole('tab', { name: 'Query' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText(/^2 matches/)).toBeVisible()
})

test('moves with the arrow keys and runs commands', async ({ page }) => {
  await page.getByRole('button', { name: 'Search and commands' }).click()
  // Before a search, it lists places and commands.
  const options = palette(page).getByRole('option')
  await expect(options.first()).toHaveText(/^Home/)

  await page.keyboard.press('ArrowDown')
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  // Up from the first wraps round to the last.
  await expect(options.last()).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('combobox', { name: /Search entities/ }).fill('shortcuts')
  await palette(page).getByRole('option', { name: /^Keyboard shortcuts/ }).click()

  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
})

test('says when nothing matches, and closes on Escape', async ({ page }) => {
  await search(page, 'zzqqxx')
  await expect(palette(page)).toContainText('Nothing matches “zzqqxx”.')

  await page.keyboard.press('Escape')

  await expect(palette(page)).toHaveCount(0)
})
