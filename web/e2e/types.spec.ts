import { expect, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

function typePage(page: Page) {
  return page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
}

async function openType(page: Page, name: string) {
  await page.getByRole('tab', { name: 'Types' }).click()
  await page.getByRole('searchbox', { name: 'Search types' }).fill(name)
  await page.getByRole('row', { name: new RegExp(`^${name}\\b`) }).click()
  await expect(typePage(page).getByRole('heading', { name, exact: true })).toBeVisible()
}

test('shows a component’s fields and how many entities have it', async ({ page }) => {
  await openType(page, 'Health')
  const panel = typePage(page)

  await expect(panel).toContainText('COMPONENT')
  await expect(panel).toContainText('periscope_fixture::Health')
  const fields = panel.getByRole('region', { name: 'Fields' })
  await expect(fields).toContainText('current')
  await expect(fields).toContainText('max')
  await expect(panel.getByRole('region', { name: 'Entities' })).toContainText(/[1-9]\d* entit(y has|ies have) it/)

  // Query requires the type, rather than only showing it, which would match every entity.
  await panel.getByRole('button', { name: 'List them in Query' }).click()
  await expect(page.getByRole('tab', { name: 'Query' })).toHaveAttribute('aria-selected', 'true')
  const required = page.getByRole('term').filter({ hasText: 'With' }).filter({ visible: true })
  await expect(required.locator('xpath=following-sibling::dd[1]')).toContainText('Health')
  await expect(page.getByText(/^[1-9]\d* matches/)).toBeVisible()
})

test('shows a resource’s value and the systems that write it', async ({ page }) => {
  await openType(page, 'GameClock')
  const panel = typePage(page)

  await expect(panel).toContainText('RESOURCE')
  await expect(panel.getByRole('region', { name: 'Systems' })).toContainText('advance_clock')

  await panel.getByRole('button', { name: 'Open it on Resources' }).click()
  await expect(page.getByRole('tab', { name: 'Resources' })).toHaveAttribute('aria-selected', 'true')
})

test('lists an enum’s variants', async ({ page }) => {
  await openType(page, 'Difficulty')
  const variants = typePage(page).getByRole('region', { name: 'Variants' })
  await expect(variants).toContainText('Easy')
  await expect(variants).toContainText('Custom')
  await expect(variants).toContainText('damage_scale')
})

test('opens a type’s page from the inspector, and from the palette', async ({ page }) => {
  await page.getByRole('tab', { name: 'Entities' }).click()
  await page.getByRole('searchbox', { name: 'Search entities by name' }).fill('Mess Hall')
  await page.getByRole('row', { name: /Mess Hall/ }).click()
  await page.getByRole('button', { name: 'About Name', exact: true }).filter({ visible: true }).click()
  await expect(page.getByRole('tab', { name: 'Types' })).toHaveAttribute('aria-selected', 'true')
  await expect(typePage(page).getByRole('heading', { name: 'Name', exact: true })).toBeVisible()

  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('combobox').fill('Difficulty')
  await page.getByRole('option', { name: /^About Difficulty/ }).click()
  await expect(typePage(page).getByRole('heading', { name: 'Difficulty', exact: true })).toBeVisible()
})

test('fits type names up to 40 characters in the list', async ({ page }) => {
  await page.getByRole('tab', { name: 'Types' }).click()
  await page.getByRole('button', { name: 'Show every type' }).click()
  // One of Bevy's, 39 characters, which a list held to its old 420px cut short.
  const name = 'ScreenSpaceAmbientOcclusionQualityLevel'
  await page.getByRole('searchbox', { name: 'Search types' }).fill(name)
  const cell = page.getByRole('row', { name: new RegExp(`^${name}\\b`) }).getByRole('cell').first()
  await expect(cell).toBeVisible()

  const { scrollWidth, clientWidth } = await cell.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }))
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
})
