import { expect, type Page, test } from '@playwright/test'
import { choose } from './choose'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('tab', { name: 'Visualize' }).click()
  await expect(page.getByText(/^\d+ entities in \d+ trees?$/)).toBeVisible()
})

// The app polls, so a mocked request can still be running when a test ends.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

const node = (page: Page, name: string) => page.getByRole('button', { name, exact: false })

/** Picks a node, and opens it in Entities from the details sidebar, where it can be edited. */
async function openInEntities(page: Page, name: RegExp) {
  await node(page, name).click()
  await page
    .getByRole('complementary', { name: 'Details' })
    .filter({ visible: true })
    .getByRole('button', { name: 'Open in Entities' })
    .click()
  await expect(page.getByRole('tab', { name: 'Entities' })).toHaveAttribute('aria-selected', 'true')
}

/** Renames the entity open in Entities, through its inspector. */
async function rename(page: Page, to: string) {
  await page.getByRole('button', { name: 'Name details' }).filter({ visible: true }).click()
  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await inspector.getByRole('button', { name: 'Value', exact: true }).click()
  await inspector.getByRole('textbox', { name: 'Value' }).fill(JSON.stringify(to))
  await page.keyboard.press('Enter')
}

test('shows the hierarchy, opened as far as stays readable', async ({ page }) => {
  await expect(node(page, /^Base\b/)).toBeVisible()
  // Buildings open to their rooms.
  await expect(node(page, /^Mess Hall\b/)).toBeVisible()
  await expect(node(page, /^Unit 0\b/)).toBeVisible()
  await expect(node(page, /^Unit 11\b/)).toBeVisible()
  // Deeper than the budget allows stays closed.
  await expect(node(page, /^Unit 70\b/)).toBeVisible()
  await expect(node(page, /^Unit 71\b/)).toHaveCount(0)
})

test('expands and collapses a branch', async ({ page }) => {
  await page.getByRole('button', { name: 'Expand Unit 70' }).click()
  await expect(node(page, /^Unit 71\b/)).toBeVisible()

  await page.getByRole('button', { name: 'Collapse Unit 70' }).click()
  await expect(node(page, /^Unit 71\b/)).toHaveCount(0)
})

test('shows a node\'s live details, and opens it in Entities', async ({ page }) => {
  await node(page, /^Unit 20\b/).click()

  await expect(node(page, /^Unit 20\b/)).toHaveAttribute('aria-pressed', 'true')
  const details = page.getByRole('complementary', { name: 'Details' }).filter({ visible: true })
  await expect(details).toContainText('Unit 20')
  await expect(details.getByRole('list', { name: 'Components', exact: true })).toContainText('Health')
  // Bevy's components show too, without opening their group.
  await expect(details.getByRole('list', { name: 'Bevy components' })).toContainText('Name')

  await details.getByRole('button', { name: 'Open in Entities' }).click()
  await expect(page.getByRole('tab', { name: 'Entities' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Name details' }).filter({ visible: true })).toContainText('Unit 20')
})

test('hides the details sidebar, and remembers', async ({ page }) => {
  await page.getByRole('button', { name: 'Hide details' }).filter({ visible: true }).click()
  await expect(page.getByRole('complementary', { name: 'Details' }).filter({ visible: true })).toHaveCount(0)

  await page.reload()
  await page.getByRole('tab', { name: 'Visualize' }).click()
  await expect(page.getByRole('button', { name: 'Show details' }).filter({ visible: true })).toBeVisible()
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
  await page.getByRole('button', { name: 'Expand Dungeon Level 3' }).focus()
  await page.keyboard.press('Enter')

  await expect(node(page, /^Dungeon Level 4\b/)).toBeVisible()
})

test('groups entities into archetypes', async ({ page }) => {
  await page.getByRole('button', { name: 'Archetypes' }).click()
  await expect(page.getByText(/^\d+ archetypes/)).toBeVisible()

  await page.getByRole('button', { name: /Health/ }).first().click()

  const details = page.getByRole('complementary', { name: 'Details' }).filter({ visible: true })
  await expect(details.getByRole('list', { name: 'Yours' })).toContainText('Health')
  await expect(details).toContainText(/\d+ entit/)

  // Query these opens Query with the archetype's components in With.
  await details.getByRole('button', { name: 'Query these' }).click()
  await expect(page.getByRole('tab', { name: 'Query' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText(/^[1-9]\d* matches/)).toBeVisible()
  await expect(page.getByText('Health', { exact: true }).filter({ visible: true }).first()).toBeVisible()
})

test('plots entities by position', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()

  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()
  await expect(page.getByLabel('Plane')).toHaveText('XY plane')
  await expect(page.getByRole('img', { name: /Top-down map/ })).toBeVisible()

  await page.getByRole('button', { name: 'Fit' }).click()
  await page.getByText('Parent links').click()
})

test('fills the screen with a view, and stays filled across views', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()
  const canvas = page.getByRole('img', { name: /Top-down map/ })
  const before = (await canvas.boundingBox())!.height

  await page.getByRole('button', { name: 'Full screen' }).filter({ visible: true }).click()
  const card = page.locator('[data-fullscreen]').filter({ visible: true })
  await expect.poll(async () => (await card.boundingBox())?.height).toBe(1000)
  // The map takes the height that's left, and draws at that height, not the 720px it had.
  await expect.poll(async () => (await canvas.boundingBox())?.height).toBeGreaterThan(before)
  const { drawn, shown } = await canvas.evaluate((element: HTMLCanvasElement) => ({
    drawn: element.height / devicePixelRatio,
    shown: element.getBoundingClientRect().height,
  }))
  expect(Math.abs(drawn - shown)).toBeLessThan(2)

  await page.getByRole('button', { name: 'Hierarchy' }).click()
  await expect(page.getByRole('button', { name: 'Exit full screen' }).filter({ visible: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Full screen' }).filter({ visible: true })).toBeVisible()
  await expect(page.locator('[data-fullscreen]')).toHaveCount(0)
})

test('keeps the screen filled while a view loads', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 })
  // Holds back the globe's code, which loads when Globe is first opened, so it stays loading.
  await page.route(/GlobeMap/, () => {})
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()
  await page.keyboard.press('f')

  await page.getByRole('button', { name: 'Globe' }).click()
  const card = page.locator('[data-fullscreen]').filter({ visible: true })
  await expect(card.getByRole('status')).toContainText('Loading…')
  await expect.poll(async () => await card.boundingBox()).toEqual({ x: 0, y: 0, width: 1280, height: 1000 })
})

/** The Systems tab's list of every type and system. */
const rail = (page: Page) => page.getByRole('navigation', { name: 'Systems and types' }).filter({ visible: true })
/** The Systems tab's drawing of the selection and what connects to it. */
const flow = (page: Page) => page.getByRole('region', { name: 'Flow' }).filter({ visible: true })

test('fills the screen with the systems from f, and leaves it with the tab', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.getByRole('tab', { name: 'Systems' }).click()
  await expect(rail(page).getByRole('button', { name: 'advance_clock' })).toBeVisible()

  // f goes in and out.
  await page.keyboard.press('f')
  const card = page.locator('[data-fullscreen]').filter({ visible: true })
  await expect.poll(async () => await card.boundingBox()).toEqual({ x: 0, y: 0, width: 1280, height: 1000 })
  await page.keyboard.press('f')
  await expect(page.locator('[data-fullscreen]')).toHaveCount(0)
  await page.keyboard.press('f')
  await expect.poll(async () => await card.boundingBox()).toEqual({ x: 0, y: 0, width: 1280, height: 1000 })
  // The side rail is still there, and the buttons in it still work.
  await rail(page).getByRole('button', { name: /GameClock/ }).click()
  await expect(card.getByRole('region', { name: 'Flow' }).getByRole('button', { name: 'advance_clock' })).toBeVisible()

  // Switching tabs, here with a number key, leaves full screen.
  await page.keyboard.press('0')
  await expect(page.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('[data-fullscreen]')).toHaveCount(0)
})

test('shows which systems read and write a resource', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('tab', { name: 'Systems' }).click()
  await expect(flow(page).getByText('Most connected types')).toBeVisible()

  await rail(page).getByRole('button', { name: /GameClock/ }).click()

  // The resource sits between the systems that write it and the ones that read it.
  await expect(flow(page).getByText('Written by', { exact: true })).toBeVisible()
  await expect(flow(page).getByRole('button', { name: 'advance_clock' })).toBeVisible()
  await expect(flow(page).getByRole('button', { name: 'drift_positions' })).toBeVisible()
  const details = flow(page).getByRole('region', { name: 'Details' })
  await expect(details).toContainText('periscope_fixture::GameClock')
  await expect(details.getByRole('button', { name: 'About this type' })).toBeVisible()
  // It fits on a 1280px screen, beside the list, without scrolling sideways.
  const scrolls = await flow(page).evaluate((el) => el.parentElement!.scrollWidth > el.parentElement!.clientWidth)
  expect(scrolls).toBe(false)
})

test("lists the app's schedules apart from Bevy's", async ({ page }) => {
  await page.getByRole('tab', { name: 'Systems' }).click()
  await page.getByLabel('Schedule').click()

  const own = page.getByRole('group', { name: 'With your systems' })
  await expect(own.getByRole('option', { name: 'Simulation', exact: true })).toBeVisible()
  await expect(own.getByRole('option', { name: 'Update', exact: true })).toBeVisible()
  const bevys = page.getByRole('group', { name: "Only Bevy's systems" })
  await expect(bevys.getByRole('option', { name: 'PostUpdate', exact: true })).toBeVisible()
  await expect(own.getByRole('option', { name: 'PostUpdate', exact: true })).toHaveCount(0)
})

test('shows Bevy systems from other schedules on request', async ({ page }) => {
  await page.getByRole('tab', { name: 'Systems' }).click()
  await choose(page.getByLabel('Schedule'), 'PostUpdate')
  await expect(page.getByText('No systems to show in PostUpdate')).toBeVisible()

  await page.getByRole('checkbox', { name: 'Hide Bevy systems' }).click()

  await expect(rail(page).getByRole('button', { name: 'propagate_parent_transforms' })).toBeVisible()
})

test('names message queues by their message', async ({ page }) => {
  await page.getByRole('tab', { name: 'Systems' }).click()

  await rail(page).getByRole('region', { name: 'Messages' }).getByRole('button', { name: 'Announcement', exact: true }).click()

  const announcement = flow(page).getByRole('button', { name: 'Announcement', exact: true })
  await expect(announcement).toContainText('MSG')
})

test('folds a busy schedule into modules, and opens one', async ({ page }) => {
  await page.getByRole('tab', { name: 'Systems' }).click()
  await choose(page.getByLabel('Schedule'), 'Simulation')
  await expect(rail(page).getByRole('button', { name: 'Unfold combat' })).toBeVisible()
  await expect(rail(page).getByRole('button', { name: 'fire', exact: true })).toBeHidden()

  await rail(page).getByRole('button', { name: 'Unfold combat' }).click()
  await rail(page).getByRole('button', { name: 'fire', exact: true }).click()

  // A system sits between the types it reads and the ones it writes.
  await expect(page).toHaveURL(/selected=system/)
  await expect(flow(page).getByRole('button', { name: 'Target', exact: true })).toBeVisible()
  await expect(flow(page).getByRole('button', { name: 'Ammo', exact: true })).toBeVisible()
  await expect(flow(page).getByRole('button', { name: 'Armor', exact: true })).toBeVisible()
  await expect(flow(page).getByRole('region', { name: 'Details' })).toContainText("Can't run in parallel with")
})

test('follows the flow from type to system, and back', async ({ page }) => {
  await page.getByRole('tab', { name: 'Systems' }).click()
  await choose(page.getByLabel('Schedule'), 'Simulation')

  await rail(page).getByRole('button', { name: 'Treasury', exact: true }).click()
  await expect(page).toHaveURL(/selected=type/)
  await expect(flow(page).getByRole('button', { name: /^(collect_taxes|pay_upkeep|trade|pay_soldiers|fund_research|recruit|balance_books)$/ })).toHaveCount(7)

  // Clicking a system in the flow moves to it, and the list opens its module to show it.
  await flow(page).getByRole('button', { name: 'collect_taxes', exact: true }).click()
  await expect(page).toHaveURL(/selected=system/)
  await expect(flow(page).getByRole('button', { name: 'TaxRate', exact: true })).toBeVisible()
  await expect(rail(page).getByRole('button', { name: 'collect_taxes', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await page.goBack()
  await expect(page).toHaveURL(/selected=type/)
  await expect(flow(page).getByRole('button', { name: 'pay_soldiers', exact: true })).toBeVisible()
})

test('picks out what is hovered in the flow, but not what is hovered in the list', async ({ page }) => {
  await page.getByRole('tab', { name: 'Systems' }).click()
  await choose(page.getByLabel('Schedule'), 'Simulation')
  await rail(page).getByRole('button', { name: 'Treasury', exact: true }).click()
  const taxes = flow(page).getByRole('button', { name: 'collect_taxes', exact: true })
  const research = flow(page).getByRole('button', { name: 'fund_research', exact: true })

  // Something that isn't in the flow leaves it as it is.
  await rail(page).getByRole('button', { name: 'Forecast', exact: true }).hover()
  await expect(taxes).not.toHaveClass(/opacity-35/)
  await expect(research).not.toHaveClass(/opacity-35/)

  // A system in the flow stands out from the others there, from the list or the flow.
  await rail(page).getByRole('button', { name: 'Unfold economy' }).click()
  await rail(page).getByRole('button', { name: 'collect_taxes', exact: true }).hover()
  await expect(research).toHaveClass(/opacity-35/)
  await taxes.hover()
  await expect(taxes).not.toHaveClass(/opacity-35/)
  await expect(research).toHaveClass(/opacity-35/)
})

test('narrows the systems to a search or conflicts', async ({ page }) => {
  await page.getByRole('tab', { name: 'Systems' }).click()
  await choose(page.getByLabel('Schedule'), 'Simulation')
  const search = page.getByRole('searchbox', { name: 'Search systems and types' })

  await search.fill('ammo')
  await expect(page.getByText(/^3 of 30 systems, 1 of \d+ types$/)).toBeVisible()
  // A search opens the modules, so every match in the list shows.
  await expect(rail(page).getByRole('button', { name: 'fire', exact: true })).toBeVisible()
  await search.fill('')

  await page.getByRole('checkbox', { name: 'Conflicts only' }).click()
  await expect(page.getByText(/ of 30 systems, \d+ of \d+ types$/)).toBeVisible()
})

test('shows long system names in full', async ({ page }) => {
  const long = 'reroute_convoys_around_threatened_trade_routes'
  await page.getByRole('tab', { name: 'Systems' }).click()
  await choose(page.getByLabel('Schedule'), 'Simulation')
  await rail(page).getByRole('button', { name: 'TradeRoutes', exact: true }).click()

  // The column is as wide as the name, so it isn't cut short.
  const node = flow(page).getByRole('button', { name: long })
  await expect(node).toContainText(long)
  const cut = await node.locator('span').first().evaluate((el) => el.scrollWidth > el.clientWidth)
  expect(cut).toBe(false)

  await page.getByRole('button', { name: 'Matrix' }).click()
  await expect(page.getByRole('button', { name: long })).toHaveText(long)
})

test('switches between the flow and matrix views, keeping the view in the URL', async ({ page }) => {
  await page.getByRole('tab', { name: 'Systems' }).click()
  await choose(page.getByLabel('Schedule'), 'Simulation')

  await page.getByRole('button', { name: 'Matrix' }).click()
  await expect(page.getByTitle('fire writes Ammo')).toBeVisible()
  await expect(page).toHaveURL(/view=matrix/)

  await page.reload()
  await expect(page.getByRole('button', { name: 'Matrix' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Schedule')).toHaveText('Simulation')

  await page.getByRole('button', { name: 'Flow' }).click()
  await expect(flow(page).getByText('Most connected types')).toBeVisible()
  await expect(page).not.toHaveURL(/view=/)
})

test('fits names in the hierarchy, cutting long ones in the middle', async ({ page, request }) => {
  const brp = async (method: string, params: object) => {
    const response = await request.post('http://127.0.0.1:15702', {
      data: { jsonrpc: '2.0', id: 1, method, params },
    })
    return (await response.json()).result
  }
  const long = 'Armory, Ordnance Store and Quartermaster Office East Wing'
  const named = await brp('world.query', { data: { components: ['bevy_ecs::name::Name'] }, filter: {} })
  type Row = { entity: number; components: Record<string, unknown> }
  const { entity } = named.find((row: Row) => row.components['bevy_ecs::name::Name'] === 'Armory')
  await brp('world.insert_components', { entity, components: { 'bevy_ecs::name::Name': long } })
  try {
    await page.getByRole('button', { name: 'Refresh' }).click()
    const armory = page.getByRole('button', { name: long, exact: true })

    // Over 40 characters, so cut in the middle, keeping both ends.
    await expect(armory).toContainText('Armory, Ordnance Store…Office East Wing')
    await expect(page.getByText(long, { exact: true })).toBeHidden()

    // Hovering shows the whole name over the node.
    await armory.hover()
    await expect(page.getByText(long, { exact: true })).toBeVisible()
  } finally {
    await brp('world.insert_components', { entity, components: { 'bevy_ecs::name::Name': 'Armory' } })
  }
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
      headers: { 'Access-Control-Allow-Origin': 'http://localhost:15700' },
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
  // A small world starts live.
  await expect(page.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const canvas = page.getByRole('img', { name: /Top-down map/ })
  const scale = page.getByText(/^[\d.]+ units$/)

  // Wait for the first framing to settle, however long that takes on a slow machine.
  let framing: string | null = null
  await expect(async () => {
    framing = await scale.textContent()
    await page.waitForTimeout(300)
    expect(await scale.textContent()).toBe(framing)
  }).toPass()
  const before = await canvas.screenshot()
  await expect(async () => {
    expect((await canvas.screenshot()).equals(before)).toBe(false)
  }).toPass()
  expect(await scale.textContent()).toBe(framing)
})

test('stops moving points when live is off', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()
  await page.getByRole('button', { name: 'Live', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-pressed', 'false')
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
  await expect(page.getByRole('complementary', { name: 'Details' }).filter({ visible: true })).toContainText('Drone 7')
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

/** Adds a component to the map's With or Without filter. */
async function filterBy(page: Page, list: 'with' | 'without', name: string) {
  await choose(page.getByLabel('Filter by').filter({ visible: true }), list === 'with' ? 'With' : 'Without')
  await page.getByRole('combobox', { name: 'Filter component' }).filter({ visible: true }).fill(name)
  await page.getByRole('option', { name, exact: true }).click()
}

async function plottedCount(page: Page) {
  return Number.parseInt(await page.getByText(/^\d+ entities plotted$/).innerText())
}

const legendEntry = (page: Page, label: string) =>
  page.getByRole('button', { name: new RegExp(`^${label}\\s*\\d`) }).filter({ visible: true })

test('shows only entities with a component, and keeps the filter in the URL', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()
  const all = await plottedCount(page)

  await filterBy(page, 'with', 'Allies')

  await expect(page.getByRole('button', { name: 'Remove Allies from With' })).toBeVisible()
  await expect.poll(() => plottedCount(page)).toBeLessThan(all)
  const allies = await plottedCount(page)
  await expect(legendEntry(page, 'Axis')).toHaveCount(0)
  expect(page.url()).toContain('with=')

  await page.reload()
  await page.getByRole('tab', { name: 'Visualize' }).click()
  await expect(page.getByRole('button', { name: 'Remove Allies from With' })).toBeVisible()

  // Other tests spawn and despawn in the same fixture, so counts are compared, not matched.
  await page.getByRole('button', { name: 'Remove Allies from With' }).click()
  await expect.poll(() => plottedCount(page)).toBeGreaterThan(allies)
})

test('leaves out entities with a component', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(legendEntry(page, 'Allies')).toBeVisible()

  await filterBy(page, 'without', 'Allies')

  await expect(page.getByRole('button', { name: 'Remove Allies from Without' })).toBeVisible()
  await expect(legendEntry(page, 'Allies')).toHaveCount(0)
  await expect(legendEntry(page, 'Axis')).toBeVisible()
})

test('says when no entity matches the filter', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/^[1-9]\d* entities plotted$/)).toBeVisible()

  // No unit fights for both sides.
  await filterBy(page, 'with', 'Allies')
  await filterBy(page, 'with', 'Axis')

  await expect(page.getByText('No entities match')).toBeVisible()
  await expect(page.getByText('0 entities plotted')).toBeVisible()
})

test('hides a type by clicking it in the legend', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  const axis = legendEntry(page, 'Axis')
  await expect(axis).toBeVisible()
  const all = await plottedCount(page)

  await axis.click()

  // Other tests spawn and despawn in the same fixture, so counts are compared, not matched.
  await expect(axis).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => plottedCount(page)).toBeLessThan(all)
  const hidden = await plottedCount(page)

  await axis.click()
  await expect(axis).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => plottedCount(page)).toBeGreaterThan(hidden)
})

test('updates the map as soon as an entity is renamed', async ({ page }) => {
  await openInEntities(page, /^Bunk Room\b/)
  await rename(page, 'Sleeping Quarters')

  await page.getByRole('tab', { name: 'Visualize' }).click()
  await expect(node(page, /^Sleeping Quarters\b/)).toBeVisible()
  await expect(node(page, /^Bunk Room\b/)).toHaveCount(0)
})

test('carries a rename to other views when they are opened', async ({ page }) => {
  await openInEntities(page, /^Vault\b/)
  await rename(page, 'Strongroom')
  await page.getByRole('tab', { name: 'Visualize' }).click()
  await expect(node(page, /^Strongroom\b/)).toBeVisible()

  await page.getByRole('button', { name: 'Spatial' }).click()
  await expect(page.getByText(/entities plotted/)).toBeVisible()
  await page.getByLabel('Find an entity').fill('Strongroom')

  await expect(page.getByRole('button', { name: /^Strongroom\b/ }).filter({ visible: true })).toBeVisible()
})

test('leaves the map alone when an unrelated value changes', async ({ page }) => {
  let queries = 0
  await openInEntities(page, /^Unit 0\b/)
  await page.getByRole('button', { name: 'Health details' }).filter({ visible: true }).click()
  const inspector = page.getByRole('complementary', { name: 'Inspector' }).filter({ visible: true })
  await inspector.getByRole('button', { name: 'max', exact: true }).click()
  await inspector.getByRole('textbox', { name: 'max', exact: true }).fill('150')
  await page.keyboard.press('Enter')
  await expect(inspector.getByRole('button', { name: 'max', exact: true })).toContainText('150')

  // Coming back to the tree doesn't read the world again, since no name or parent changed.
  page.on('request', (request) => {
    if (request.postData()?.includes('world.query')) queries += 1
  })
  await page.getByRole('tab', { name: 'Visualize' }).click()
  await expect(node(page, /^Unit 0\b/)).toBeVisible()
  // A reload would start as soon as the tab opens, but can take a while to send on a slow machine.
  await page.waitForTimeout(1500)

  expect(queries).toBe(0)
})

test('finds position components automatically', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await page.getByLabel('Position from').click()

  await expect(page.getByRole('option', { name: 'GeoPosition', exact: true })).toBeAttached()
  await expect(page.getByRole('option', { name: 'GeoCoord', exact: true })).toBeAttached()
  await expect(page.getByRole('option', { name: 'Site.location' })).toBeAttached()
  await expect(page.getByRole('option', { name: 'Transform.translation' })).toBeAttached()
  await expect(page.getByRole('option', { name: 'Transform.scale' })).toHaveCount(0)
})

test('plots a geo Point from another crate', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  const source = page.getByLabel('Position from')

  await choose(source, 'GeoPosition')

  await expect(page.getByText('104 entities plotted')).toBeVisible()
  await expect(page.getByLabel('Plane')).toHaveText('XY plane')
})

test('plots a nested custom position', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  const source = page.getByLabel('Position from')

  await choose(source, 'Site.location')

  await expect(page.getByText('25 entities plotted')).toBeVisible()
})

test('uses a custom position by hand', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await choose(page.getByLabel('Position from'), 'Custom…')

  await page.getByLabel('Position component').fill('Site')
  await page.getByLabel('Position field').fill('location')
  await page.getByRole('button', { name: 'Use position' }).click()

  await expect(page.getByText('25 entities plotted')).toBeVisible()
})

test('explains a source with no positions', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  await choose(page.getByLabel('Position from'), 'Custom…')

  await page.getByLabel('Position component').fill('Health')
  await page.getByRole('button', { name: 'Use position' }).click()

  await expect(page.getByText('No positions found')).toBeVisible()
})

test('remembers the position source', async ({ page }) => {
  await page.getByRole('button', { name: 'Spatial' }).click()
  const source = page.getByLabel('Position from')
  await choose(source, 'GeoPosition')
  await expect(page.getByText('104 entities plotted')).toBeVisible()

  // Reloading reconnects by itself, because Periscope remembers the connection.
  await page.reload()
  await page.getByRole('button', { name: 'Spatial' }).click()

  await expect(page.getByText('104 entities plotted')).toBeVisible()
})
