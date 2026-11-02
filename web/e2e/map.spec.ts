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
  await expect(page.getByText('No positions found')).toHaveCount(0)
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

test('moves points while the app runs, without shifting the view', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()
  await page.getByLabel('Live map').selectOption({ label: 'Live: 250ms' })
  const canvas = page.getByRole('img', { name: /Top-down map/ })
  const scale = page.getByText(/^[\d.]+ units$/)

  await page.waitForTimeout(400)
  const framing = await scale.textContent()
  const before = await canvas.screenshot()
  await expect(async () => {
    expect((await canvas.screenshot()).equals(before)).toBe(false)
  }).toPass()
  expect(await scale.textContent()).toBe(framing)
})

test('stops moving points when live is off', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()
  await page.getByLabel('Live map').selectOption({ label: 'Live: off' })
  await page.waitForTimeout(100)

  const seen: string[] = []
  page.on('request', (request) => {
    if (request.postData()?.includes('world.query')) seen.push(request.url())
  })
  await page.waitForTimeout(1500)
  expect(seen).toEqual([])
})

test('explains an empty spatial map', async ({ page }) => {
  await emptyWorld(page)
  await page.getByRole('button', { name: 'Spatial' }).click()

  await expect(page.getByText('No positions found')).toBeVisible()
})

test('shows a scale that changes with zoom', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()
  const scale = page.getByText(/^[\d.]+ units$/)
  await expect(scale).toBeVisible()
  const before = await scale.textContent()

  const canvas = page.getByRole('img', { name: /Top-down map/ })
  await canvas.hover()
  for (let i = 0; i < 6; i += 1) await page.mouse.wheel(0, -100)

  await expect(scale).not.toHaveText(before ?? '')
})

test('shows the world position under the cursor', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/entities plotted/)).toBeVisible()

  await page.getByRole('img', { name: /Top-down map/ }).hover()

  await expect(page.getByText(/^x -?[\d.]+, y -?[\d.]+$/)).toBeVisible()
})

test('colours entities by type, with a legend', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()

  await expect(page.getByText('Structure', { exact: true })).toBeVisible()
  await expect(page.getByText('Boss', { exact: true }).filter({ visible: true })).toBeVisible()
})

test('finds an entity and flies to it', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/entities plotted/)).toBeVisible()
  const find = page.getByLabel('Find an entity')

  await find.fill('Drone 7')
  await expect(page.getByRole('button', { name: /^Drone 7\b/ })).toBeVisible()
  await find.press('Enter')

  await expect(find).toHaveValue('')
  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await expect(inspector.getByRole('button', { name: 'Name details' })).toContainText('Drone 7')
})

test('says when a search finds nothing', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/entities plotted/)).toBeVisible()

  await page.getByLabel('Find an entity').fill('no such entity')

  await expect(page.getByText('No plotted entities match.', { exact: false })).toBeVisible()
})

test('uses a different colour for every type in the legend', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText('Structure', { exact: true })).toBeVisible()

  const swatches = page.locator('[data-testid=legend-swatch]')
  const colors = await swatches.evaluateAll((items) =>
    items.map((item) => getComputedStyle(item).backgroundColor),
  )

  expect(colors.length).toBeGreaterThan(2)
  expect(new Set(colors).size).toBe(colors.length)
})

test('updates the map as soon as an entity is renamed', async ({ page }) => {
  await page.getByRole('button', { name: 'Expand Barracks' }).click()
  await node(page, /^Bunk Room\b/).click()
  await page.getByRole('button', { name: 'Name details' }).click()
  await page.getByRole('button', { name: 'Edit Name' }).click()

  const name = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await name.getByRole('textbox', { name: 'Value' }).fill('"Sleeping Quarters"')
  await name.getByRole('button', { name: 'Save', exact: true }).click()

  await expect(node(page, /^Sleeping Quarters\b/)).toBeVisible()
  await expect(node(page, /^Bunk Room\b/)).toHaveCount(0)
})

test('carries a rename to other views when they are opened', async ({ page }) => {
  await page.getByRole('button', { name: 'Expand Armory' }).click()
  await node(page, /^Vault\b/).click()
  await page.getByRole('button', { name: 'Name details' }).click()
  await page.getByRole('button', { name: 'Edit Name' }).click()
  const name = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await name.getByRole('textbox', { name: 'Value' }).fill('"Strongroom"')
  await name.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(node(page, /^Strongroom\b/)).toBeVisible()

  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/entities plotted/)).toBeVisible()
  await page.getByLabel('Find an entity').fill('Strongroom')

  await expect(page.getByRole('button', { name: /^Strongroom\b/ }).filter({ visible: true })).toBeVisible()
})

test('leaves the map alone when an unrelated value changes', async ({ page }) => {
  let queries = 0
  await node(page, /^Unit 0\b/).click()
  await page.getByRole('button', { name: 'Health details' }).click()
  await page.getByRole('button', { name: 'Edit Health' }).click()
  page.on('request', (request) => {
    if (request.postData()?.includes('world.query')) queries += 1
  })

  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await inspector.getByLabel('max').fill('150')
  await inspector.getByRole('button', { name: 'Save' }).nth(1).click()
  await expect(inspector.getByRole('button', { name: 'Stop editing Health' })).toBeVisible()
  await page.waitForTimeout(300)

  expect(queries).toBe(0)
})

test('finds position components automatically', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  const source = page.getByLabel('Position from')

  await expect(source.getByRole('option', { name: 'GeoPosition', exact: true })).toBeAttached()
  await expect(source.getByRole('option', { name: 'GeoCoord', exact: true })).toBeAttached()
  await expect(source.getByRole('option', { name: 'Site.location' })).toBeAttached()
  await expect(source.getByRole('option', { name: 'Transform.translation' })).toBeAttached()
  await expect(source.getByRole('option', { name: 'Transform.scale' })).toHaveCount(0)
})

test('plots a geo Point from another crate', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  const source = page.getByLabel('Position from')
  await expect(source.getByRole('option', { name: 'GeoPosition', exact: true })).toBeAttached()

  await source.selectOption({ label: 'GeoPosition' })

  await expect(page.getByText('100 entities plotted')).toBeVisible()
  await expect(page.getByLabel('Plane')).toHaveValue('xy')
})

test('plots a nested custom position', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  const source = page.getByLabel('Position from')
  await expect(source.getByRole('option', { name: 'Site.location' })).toBeAttached()

  await source.selectOption({ label: 'Site.location' })

  await expect(page.getByText('25 entities plotted')).toBeVisible()
})

test('uses a custom position by hand', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await page.getByLabel('Position from').selectOption({ label: 'Custom…' })

  await page.getByLabel('Position component').fill('Site')
  await page.getByLabel('Position field').fill('location')
  await page.getByRole('button', { name: 'Use position' }).click()

  await expect(page.getByText('25 entities plotted')).toBeVisible()
})

test('explains a source with no positions', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await page.getByLabel('Position from').selectOption({ label: 'Custom…' })

  await page.getByLabel('Position component').fill('Health')
  await page.getByRole('button', { name: 'Use position' }).click()

  await expect(page.getByText('No positions found')).toBeVisible()
})

test('remembers the position source', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  const source = page.getByLabel('Position from')
  await expect(source.getByRole('option', { name: 'GeoPosition', exact: true })).toBeAttached()
  await source.selectOption({ label: 'GeoPosition' })
  await expect(page.getByText('100 entities plotted')).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('button', { name: 'Spatial' }).click()

  await expect(page.getByText('100 entities plotted')).toBeVisible()
})

async function openGlobe(page: Page) {
  await page.getByRole('button', { name: 'Globe' }).click()
  await expect(page.getByTestId('globe')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 })
  await expect(page.getByText(/^[1-9]\d* entities on the globe$/)).toBeVisible()
}

/** Leaves one entity in the map's query, at a place the test chooses. */
async function onePlaceOnly(page: Page, lngLat: [number, number]) {
  await page.route('http://127.0.0.1:15702/**', async (route) => {
    const response = await route.fetch()
    const { method, params } = route.request().postDataJSON()
    const component = params?.data?.components?.[0]
    if (method !== 'world.query' || !component?.endsWith('GeoPosition')) {
      return route.fulfill({ response })
    }
    const body = await response.json()
    const [first] = body.result
    first.components[component] = { x: lngLat[0], y: lngLat[1] }
    body.result = [first]
    return route.fulfill({ response, json: body })
  })
}

test('plots real coordinates on a globe', async ({ page }) => {
  await openGlobe(page)

  // Picks the coordinates over the Transforms that nearly every entity has.
  await expect(page.getByLabel('Coordinates from')).toHaveValue(/GeoPosition\|$/)
  await expect(page.getByText('Plotted', { exact: true }).filter({ visible: true }).locator('..')).toContainText(/\d{3}/)
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
})

test('opens the inspector from a point on the globe', async ({ page }) => {
  await onePlaceOnly(page, [10, 20])
  await openGlobe(page)

  // Fitting one point puts it in the middle of the map.
  await expect(page.getByText(/^1 entities on the globe$/)).toBeVisible()
  await page.getByRole('button', { name: 'Fit' }).filter({ visible: true }).click()
  const globe = page.getByTestId('globe')
  const box = await globe.boundingBox()
  const middle = { x: (box?.width ?? 0) / 2, y: (box?.height ?? 0) / 2 }
  await expect(async () => {
    await globe.click({ position: middle })
    await expect(page.getByRole('button', { name: 'GeoPosition details' }).filter({ visible: true })).toBeVisible({ timeout: 500 })
  }).toPass({ timeout: 10_000 })
})

test('counts positions that are not coordinates instead of plotting them', async ({ page }) => {
  await onePlaceOnly(page, [120, 10])
  await openGlobe(page)

  await page.getByRole('checkbox', { name: 'Swap lat and lng' }).click()

  await expect(page.getByText('No coordinates found')).toBeVisible()
  await expect(page.getByText('outside valid coordinates')).toBeVisible()
})
