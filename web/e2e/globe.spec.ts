import { expect, type Page, test } from '@playwright/test'
import { choose } from './choose'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('tab', { name: 'Visualize' }).click()
})

// The app polls, so a mocked request can still be running when a test ends.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

function details(page: Page) {
  return page.getByRole('complementary', { name: 'Details' }).filter({ visible: true })
}

async function openGlobe(page: Page) {
  // The view switcher's, not the Projection switch's, which is also called Globe.
  await page.getByRole('group', { name: 'Visualize as' }).getByRole('button', { name: 'Globe' }).click()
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
  await expect(page.getByLabel('Coordinates from')).toHaveText('GeoPosition')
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
    await expect(details(page).getByRole('list', { name: 'Components', exact: true })).toContainText('GeoPosition', { timeout: 500 })
  }).toPass({ timeout: 10_000 })
})

test('counts positions that are not coordinates instead of plotting them', async ({ page }) => {
  await onePlaceOnly(page, [120, 10])
  await openGlobe(page)

  await page.getByRole('checkbox', { name: 'Swap lat and lng' }).click()

  await expect(page.getByText('No coordinates found')).toBeVisible()
  await expect(page.getByText('outside valid coordinates')).toBeVisible()
})

test('finds an entity on the globe and opens it', async ({ page }) => {
  await openGlobe(page)

  await page.getByLabel('Find an entity').filter({ visible: true }).fill('Unit 5')
  await page.getByLabel('Find an entity').filter({ visible: true }).press('Enter')

  await expect(details(page)).toContainText('Unit 5')
  await expect(details(page).getByRole('list', { name: 'Components', exact: true })).toContainText('GeoPosition')
})

test('colours the globe by type', async ({ page }) => {
  await openGlobe(page)

  const legend = page.getByTestId('legend-swatch').filter({ visible: true })
  await expect(legend.first()).toBeVisible()
  // The fixture's two armies have marker components, so each side gets its own colour.
  await expect(page.getByText('Allies', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByText('Axis', { exact: true }).filter({ visible: true })).toBeVisible()
})

test('filters the globe by component, and hides types from the legend', async ({ page }) => {
  await openGlobe(page)
  const legend = (label: string) =>
    page.getByRole('button', { name: new RegExp(`^${label}\\s*\\d`) }).filter({ visible: true })
  await expect(legend('Axis')).toBeVisible()

  await choose(page.getByLabel('Filter by').filter({ visible: true }), 'Without')
  await page.getByRole('combobox', { name: 'Filter component' }).filter({ visible: true }).fill('Axis')
  await page.getByRole('option', { name: 'Axis', exact: true }).click()

  await expect(legend('Axis')).toHaveCount(0)
  await expect(legend('Allies')).toBeVisible()

  await legend('Allies').click()
  await expect(legend('Allies')).toHaveAttribute('aria-pressed', 'false')
})

test('names a point on the globe when hovering it', async ({ page }) => {
  await onePlaceOnly(page, [10, 20])
  await openGlobe(page)
  await page.getByRole('button', { name: 'Fit' }).filter({ visible: true }).click()
  const globe = page.getByTestId('globe')
  const box = await globe.boundingBox()

  await expect(async () => {
    await globe.hover({ position: { x: (box?.width ?? 0) / 2 + 1, y: (box?.height ?? 0) / 2 } })
    await expect(page.getByRole('tooltip')).toBeVisible({ timeout: 500 })
    await globe.hover({ position: { x: 5, y: 5 } })
  }).toPass({ timeout: 10_000 })
})

test('keeps the Globe usable with a custom source', async ({ page }) => {
  await openGlobe(page)

  await choose(page.getByLabel('Coordinates from'), 'Custom…')
  await page.getByLabel('Position component').filter({ visible: true }).fill('Site')
  await page.getByLabel('Position field').filter({ visible: true }).fill('location')
  await page.getByRole('button', { name: 'Use position' }).filter({ visible: true }).click()

  await expect(page.getByLabel('Coordinates from')).toHaveText('Site.location')
  await expect(page.getByText(/^[1-9]\d* entities on the globe$/)).toBeVisible()
})

test('switches between globe and flat, and how points show, and remembers both', async ({ page }) => {
  await openGlobe(page)
  const projection = page.getByRole('group', { name: 'Projection' })
  const showAs = page.getByRole('group', { name: 'Show as' })

  await projection.getByRole('button', { name: 'Flat' }).click()
  await showAs.getByRole('button', { name: 'Heat' }).click()
  await expect(showAs.getByRole('button', { name: 'Heat' })).toHaveAttribute('aria-pressed', 'true')

  // The address keeps the Globe open across the reload.
  await page.reload()
  await expect(projection.getByRole('button', { name: 'Flat' })).toHaveAttribute('aria-pressed', 'true')
  await expect(showAs.getByRole('button', { name: 'Heat' })).toHaveAttribute('aria-pressed', 'true')
})

test('groups close points, with their counts', async ({ page }) => {
  await openGlobe(page)

  await page.getByRole('group', { name: 'Show as' }).getByRole('button', { name: 'Groups' }).click()

  // The fixture's drones are close together, so at least one group forms.
  await expect(page.getByTestId('group-count').first()).toHaveText(/^\d+$/, { timeout: 10_000 })
})

test('measures the distance between two places', async ({ page }) => {
  await openGlobe(page)
  const globe = page.getByTestId('globe')
  const box = (await globe.boundingBox())!

  await page.getByRole('button', { name: 'Measure' }).click()
  const readout = page.getByRole('status').filter({ hasText: 'Esc to stop' })
  await expect(readout).toContainText('Click a place or an entity to start.')
  await globe.click({ position: { x: box.width / 2 - 60, y: box.height / 2 } })
  await expect(readout).toContainText('Click a second one.')
  await globe.click({ position: { x: box.width / 2 + 60, y: box.height / 2 } })

  await expect(readout).toContainText(/\d[\d,]* (km|m) · [\d.,]+ mi/)
  await page.keyboard.press('Escape')
  await expect(readout).toHaveCount(0)
})

test('follows only once an entity is selected', async ({ page }) => {
  await openGlobe(page)
  const follow = page.getByRole('button', { name: 'Follow' })
  await expect(follow).toBeDisabled()

  await page.getByLabel('Find an entity').filter({ visible: true }).fill('Unit 5')
  await page.getByLabel('Find an entity').filter({ visible: true }).press('Enter')

  await follow.click()
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
})

const OPENFREEMAP = 'https://tiles.openfreemap.org/**'

test('loads the detailed map only once chosen, keeping the points', async ({ page }) => {
  // A tiny stand-in for OpenFreeMap's style, so the test doesn't need the internet.
  const requested: string[] = []
  await page.route(OPENFREEMAP, (route) => {
    requested.push(route.request().url())
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#ddd' } }] },
    })
  })
  await openGlobe(page)
  expect(requested).toEqual([])

  const map = page.getByRole('group', { name: 'Map' })
  await map.getByRole('button', { name: 'Detailed' }).click()

  await expect(map.getByRole('button', { name: 'Detailed' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => requested.length).toBeGreaterThan(0)
  expect(requested[0]).toMatch(/\/styles\/(positron|dark)$/)
  await expect(page.getByText(/^[1-9]\d* entities on the globe$/)).toBeVisible()
})

test('falls back to the outlines when the detailed map can\'t load', async ({ page }) => {
  await page.route(OPENFREEMAP, (route) => route.abort())
  await openGlobe(page)

  const map = page.getByRole('group', { name: 'Map' })
  await map.getByRole('button', { name: 'Detailed' }).click()

  await expect(page.getByRole('alert').filter({ hasText: "Couldn't load the detailed map" })).toBeVisible()
  await expect(map.getByRole('button', { name: 'Outlines' })).toHaveAttribute('aria-pressed', 'true')
})
