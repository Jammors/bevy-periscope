import { expect, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('tab', { name: 'Map' }).click()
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
