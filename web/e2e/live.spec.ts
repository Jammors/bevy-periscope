import { expect, type Page, test } from '@playwright/test'

const BRP_URL = 'http://127.0.0.1:15702'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

// The app polls, so a mocked request can still be running when a test ends.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

async function inspect(page: Page, component: string) {
  await page.getByRole('tab', { name: 'Query' }).click()
  const input = page.getByLabel('Add a component', { exact: true })
  await input.fill(component)
  await input.press('Enter')
  await page.getByRole('button', { name: 'With', exact: true }).click()
  await page.getByRole('button', { name: 'Run query' }).click()
  await page.getByRole('row').nth(1).click()
}

test('follows a changing component while it is on screen', async ({ page }) => {
  await inspect(page, 'Position')
  const position = page.getByRole('button', { name: 'Position details', exact: true })
  await expect(page.getByText('LIVE', { exact: true }).filter({ visible: true })).toBeVisible()

  const before = await position.textContent()
  await expect(position).not.toHaveText(before ?? '')
})

test('fits the inspector header in a narrow panel', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await inspect(page, 'Position')
  await expect(page.getByText('LIVE', { exact: true }).filter({ visible: true })).toBeVisible()

  const header = page.locator('.sticky').filter({ visible: true }).filter({ hasText: 'Inspector' })
  // Measured until the header has laid out, since its contents arrive as the entity loads.
  await expect(async () => {
    const panel = await header.boundingBox()
    const refresh = await header.getByRole('button', { name: 'Refresh' }).boundingBox()
    expect((refresh?.x ?? 0) + (refresh?.width ?? 0)).toBeLessThanOrEqual((panel?.x ?? 0) + (panel?.width ?? 0))
  }).toPass()
})

test('keeps a draft while the value changes underneath it', async ({ page }) => {
  await inspect(page, 'Position')
  await page.getByRole('button', { name: 'Position details', exact: true }).click()
  // y, since the fixture's positions drift up and down.
  await page.getByRole('button', { name: 'y', exact: true }).filter({ visible: true }).click()
  const draft = page.getByRole('textbox', { name: 'y', exact: true }).filter({ visible: true })

  // Holds the value from when editing began, though live updates keep arriving.
  const before = await draft.inputValue()
  await page.waitForTimeout(1500)
  await expect(draft).toHaveValue(before)

  // Selected and typed over as a person would, rather than with fill, which selects and
  // inserts in one go.
  await draft.press('ControlOrMeta+A')
  await page.keyboard.type('1.5')
  await page.waitForTimeout(400)
  await expect(draft).toHaveValue('1.5')

  // The value really was changing underneath: Escape shows where it has got to since.
  await page.keyboard.press('Escape')
  const shown = page.getByRole('button', { name: 'y', exact: true }).filter({ visible: true })
  await expect.poll(async () => Number(await shown.innerText())).not.toBe(Number(before))
})

test('typing over a selected value replaces it, even after a live update', async ({ page }) => {
  await inspect(page, 'Position')
  await page.getByRole('button', { name: 'Position details', exact: true }).click()
  await page.getByRole('button', { name: 'y', exact: true }).filter({ visible: true }).click()
  const draft = page.getByRole('textbox', { name: 'y', exact: true }).filter({ visible: true })

  await page.keyboard.press('ControlOrMeta+A')
  // Long enough for live updates to arrive, which used to replace the value and drop the
  // selection, so typing added to the new value.
  await page.waitForTimeout(1500)
  await page.keyboard.type('1.5')

  await expect(draft).toHaveValue('1.5')
})

test('reconnects by itself when the app comes back', async ({ page }) => {
  await inspect(page, 'Position')
  await page.route(`${BRP_URL}/**`, (route) => route.abort())
  // Loading spinners are statuses too, so this picks out the banner.
  const banner = page.getByRole('status').filter({ hasText: 'Lost contact' })

  await expect(banner).toBeVisible()
  await expect(page.getByText('RECONNECTING')).toBeVisible()
  await expect(page.getByText('LIVE', { exact: true }).filter({ visible: true })).toBeHidden()

  await page.unroute(`${BRP_URL}/**`)

  await expect(banner).toBeHidden()
  await expect(page.getByText('CONNECTED')).toBeVisible()
  await expect(page.getByText('LIVE', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Position details', exact: true })).toBeVisible()
})

test('hides what the app does not offer', async ({ page }) => {
  const missing = [
    'world.mutate_components',
    'world.mutate_resources',
    'world.remove_components',
    'world.remove_resources',
    'world.insert_components',
    'world.insert_resources',
    'world.despawn_entity',
    'world.spawn_entity',
    'world.get_components+watch',
    'schedule.graph',
  ]
  await page.route(`${BRP_URL}/**`, async (route) => {
    const response = await route.fetch()
    if (route.request().postDataJSON()?.method !== 'rpc.discover') {
      return route.fulfill({ response })
    }
    const body = await response.json()
    body.result.methods = body.result.methods.filter(
      ({ name }: { name: string }) => !missing.includes(name),
    )
    return route.fulfill({ response, json: body })
  })
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await page.getByRole('button', { name: 'Connect' }).click()

  // Home says what's missing, and why.
  const unavailable = page.getByRole('region', { name: 'Not available in this app' })
  await expect(unavailable).toContainText('The Systems tab')
  await expect(unavailable).toContainText('schedule.graph')

  // The tab stays, and says why it's empty, so the keys and tabs don't move between apps.
  await page.getByRole('tab', { name: 'Systems' }).click()
  await expect(page.getByText("doesn't offer schedule.graph")).toBeVisible()

  await inspect(page, 'Health')
  await page.getByRole('button', { name: 'Health details' }).filter({ visible: true }).click()
  // In the inspector, since the Health column shows it too.
  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await expect(inspector.getByText('current')).toBeVisible()
  await expect(page.getByText('LIVE', { exact: true }).filter({ visible: true })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Edit Health' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Remove Health', exact: true })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Despawn' })).toBeHidden()

  await page.getByRole('tab', { name: 'Entities' }).click()
  await expect(page.getByRole('button', { name: 'Spawn entity' })).toBeHidden()
})

// Alone, since another page watching the fixture could be handed the removal instead.
test('shows components added and removed outside Periscope', { tag: '@alone' }, async ({ page, request }) => {
  const brp = async (method: string, params: object) => {
    const response = await request.post(BRP_URL, { data: { jsonrpc: '2.0', id: 1, method, params } })
    return (await response.json()).result
  }
  const { entity } = await brp('world.spawn_entity', {
    components: { 'bevy_ecs::name::Name': 'Live components probe' },
  })
  try {
    // The list loaded on connecting, before the probe existed.
    await page.getByRole('tab', { name: 'Entities' }).click()
    await page.keyboard.press('r')
    await page.getByPlaceholder('Search entities by name…').fill('Live components probe')
    await page.getByRole('cell', { name: 'Live components probe', exact: true }).click()
    await expect(page.getByText('LIVE', { exact: true }).filter({ visible: true })).toBeVisible()
    const seed = page.getByRole('button', { name: 'Seed details', exact: true })
    await expect(seed).toHaveCount(0)

    await brp('world.insert_components', { entity, components: { 'periscope_fixture::Seed': 7 } })
    await expect(seed).toBeVisible()

    await brp('world.remove_components', { entity, components: ['periscope_fixture::Seed'] })
    await expect(seed).toHaveCount(0)
  } finally {
    await brp('world.despawn_entity', { entity })
  }
})

const changedRows = (page: Page) => page.locator('tbody tr').and(page.locator('.ps-changed, .ps-changed-again'))

test('lights up resources whose values change', async ({ page }) => {
  await page.getByRole('tab', { name: 'Resources' }).click()
  const clock = page.getByRole('row', { name: /GameClock/ })
  await expect(clock).toBeVisible()
  await expect(page.getByRole('button', { name: 'Live' })).toHaveAttribute('aria-pressed', 'true')
  await expect(clock).toHaveClass(/ps-changed/)

  await page.getByRole('button', { name: 'Live' }).click()
  await expect(page.getByRole('button', { name: 'Live' })).toHaveAttribute('aria-pressed', 'false')
})

test('lights up the entities on the page whose components change, while Live is on', async ({ page }) => {
  await page.getByRole('tab', { name: 'Entities' }).click()
  await expect(page.getByText(/^\d+ entities in \d+ms$/)).toBeVisible()
  const live = page.getByRole('button', { name: 'Live' })
  await expect(live).toHaveAttribute('aria-pressed', 'false')
  // Nothing reads the page again while Live is off, so nothing lights up.
  await page.waitForTimeout(2500)
  await expect(changedRows(page)).toHaveCount(0)

  await live.click()
  // Two reads have to finish before anything can light up, and CI's are slower.
  await expect.poll(() => changedRows(page).count(), { timeout: 15_000 }).toBeGreaterThan(0)
})
