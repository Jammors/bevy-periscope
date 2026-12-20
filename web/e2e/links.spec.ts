import { expect, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

function nameDetails(page: Page) {
  return page.getByRole('button', { name: 'Name details' }).filter({ visible: true })
}

async function openMessHall(page: Page) {
  await page.getByRole('tab', { name: 'Entities' }).click()
  await page.getByRole('searchbox', { name: 'Search entities by name' }).fill('Mess Hall')
  await page.getByRole('row', { name: /Mess Hall/ }).click()
  await expect(nameDetails(page)).toContainText('Mess Hall')
}

test('a reload keeps the open entity', async ({ page }) => {
  await openMessHall(page)
  await expect(page).toHaveURL(/#\/entities\?entity=\d+v\d+$/)

  await page.reload()

  await expect(page.getByRole('tab', { name: 'Entities' })).toHaveAttribute('aria-selected', 'true')
  await expect(nameDetails(page)).toContainText('Mess Hall')
})

test('Back returns to the last tab and entity', async ({ page }) => {
  await openMessHall(page)
  await page.getByRole('tab', { name: 'Resources' }).click()

  await page.goBack()
  await expect(page.getByRole('tab', { name: 'Entities' })).toHaveAttribute('aria-selected', 'true')
  await expect(nameDetails(page)).toContainText('Mess Hall')

  await page.goBack()
  await expect(page.getByText('Select an entity to inspect it.').filter({ visible: true })).toBeVisible()
})

test('a link opens a resource', async ({ page }) => {
  await page.goto('/#/resources?resource=periscope_fixture::GameClock')

  await expect(page.getByRole('tab', { name: 'Resources' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('GameClock panel')).toBeVisible()
})

test('a reload keeps the map view', async ({ page }) => {
  await page.getByRole('tab', { name: 'Visualize' }).click()
  await page.getByRole('button', { name: 'Archetypes' }).click()

  await page.reload()

  await expect(page.getByRole('button', { name: 'Archetypes' })).toHaveAttribute('aria-pressed', 'true')
})

async function runBossQuery(page: Page) {
  await page.getByRole('tab', { name: 'Query' }).click()
  const input = page.getByLabel('Add a component', { exact: true })
  for (const component of ['Health', 'Boss']) {
    await input.fill(component)
    await input.press('Enter')
    await page.getByRole('button', { name: 'With', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Run query' }).click()
  await expect(page.getByText(/^2 matches/)).toBeVisible()
}

test('a reload runs the query again', async ({ page }) => {
  await runBossQuery(page)

  await page.reload()

  await expect(page.getByText(/^2 matches/)).toBeVisible()
  // The builder comes back holding the query, ready to change.
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Run query' }).first().click()
  await expect(page.getByText(/^2 matches/)).toBeVisible()
})

test('saves a query, runs it from the palette, and forgets it', async ({ page }) => {
  await runBossQuery(page)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByLabel('Query name').fill('Bosses')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Saved as Bosses')).toBeVisible()

  // Saved for this app, so it outlives the page.
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox', { name: /Search entities/ }).fill('bosses')
  // Enter runs whichever option is selected, so wait for this one to be it.
  const option = page.getByRole('dialog', { name: 'Search and commands' }).getByRole('option').first()
  await expect(option).toHaveText(/^Bosses/)
  await expect(option).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')

  await expect(page.getByText(/^2 matches/)).toBeVisible()
  await expect(page.getByText('Saved as Bosses')).toBeVisible()

  await page.getByRole('button', { name: 'Forget Bosses' }).click()
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible()
})

test('names the app, so a link connects to it in a browser that never has', async ({ page }) => {
  await expect(page).toHaveURL(/\?app=http:\/\/127\.0\.0\.1:15702#\/home$/)

  // As if in another browser, with no app remembered.
  await page.evaluate(() => localStorage.clear())
  await page.goto('/?app=127.0.0.1:15702#/resources?resource=periscope_fixture::GameClock')

  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  await expect(page.getByLabel('GameClock panel')).toBeVisible()
  await expect(page).toHaveURL(/\?app=http:\/\/127\.0\.0\.1:15702#\/resources/)

  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect(page).not.toHaveURL(/app=/)
})

test('waits for a click before connecting to an app on another computer', async ({ page }) => {
  const saved = await page.evaluate(() => localStorage.getItem('periscope-connection'))
  // 192.0.2.0/24 is reserved for documentation, so nothing answers there.
  await page.goto('/?app=http://192.0.2.1:15702#/home')

  await expect(page.getByLabel('BRP URL')).toHaveValue('http://192.0.2.1:15702')
  await expect(page.getByText('This link names an app on another computer')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled()
  expect(await page.evaluate(() => localStorage.getItem('periscope-connection'))).toBe(saved)
})

test('old Map links open where their views went', async ({ page }) => {
  await page.goto('/#/map?mode=archetypes')
  await expect(page.getByRole('tab', { name: 'Visualize' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Archetypes' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/#\/visualize\?mode=archetypes$/)

  await page.goto('/#/map?mode=dataflow')
  await expect(page.getByRole('tab', { name: 'Systems' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'advance_clock' }).first()).toBeVisible()
})
