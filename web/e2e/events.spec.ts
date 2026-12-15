import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import { choose } from './choose'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  await page.getByRole('tab', { name: 'Events' }).click()
})

const log = (page: Page) => page.getByRole('row').filter({ hasText: 'Heartbeat' })

test('logs the events it watches, and keeps them in the link', async ({ page }) => {
  await expect(page.getByText(/^Choose up to 3 event types/)).toBeVisible()

  await page.getByRole('checkbox', { name: 'Heartbeat' }).click()
  await expect(page).toHaveURL(/watch=periscope_fixture%3A%3AHeartbeat/)
  await expect(log(page).first()).toBeVisible()
  await expect(log(page).first()).toContainText('tick')

  // The full value opens below its row.
  await log(page).first().click()
  await expect(page.getByRole('definition').filter({ hasText: /^\d+$/ }).first()).toBeVisible()

  await page.getByRole('checkbox', { name: 'Heartbeat' }).click()
  await expect(page).not.toHaveURL(/watch=/)
})

test("won't watch an event Bevy can't serialize", async ({ page }) => {
  const checkbox = page.getByRole('checkbox', { name: 'NativeSignal' })
  await expect(checkbox).toBeDisabled()
  // Bevy has one of its own too, so this looks only at NativeSignal's.
  const item = page.getByRole('listitem').filter({ has: checkbox })
  await expect(item.getByText("Can't be watched: Bevy stops the app if it observes an event it can't serialize.")).toBeVisible()
})

test('watches at most three types at once', async ({ page }) => {
  await page.getByRole('checkbox', { name: 'Heartbeat' }).click()
  await page.getByRole('checkbox', { name: 'Spotted' }).click()
  await page.getByRole('checkbox', { name: 'FocusGained' }).click()
  await expect(page.getByText('3 of 3')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'FocusLost' })).toBeDisabled()
})

test('triggers an event, and sees it arrive', async ({ page }) => {
  await page.getByRole('checkbox', { name: 'Heartbeat' }).click()
  await choose(page.getByLabel('Trigger event', { exact: true }), 'Heartbeat')
  await page.getByRole('textbox', { name: 'Trigger event value' }).fill('{ "tick": 424242 }')
  await page.getByRole('button', { name: 'Trigger event' }).click()

  await expect(page.getByText('Triggered Heartbeat')).toBeVisible()
  await expect(log(page).filter({ hasText: '424242' })).toBeVisible()
})

test('holds events back while paused', async ({ page }) => {
  await page.getByRole('checkbox', { name: 'Heartbeat' }).click()
  await expect(log(page).first()).toBeVisible()
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByText('PAUSED', { exact: true })).toBeVisible()
  const before = await log(page).count()

  await expect(page.getByText(/held back while paused/)).toBeVisible()
  expect(await log(page).count()).toBe(before)

  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(log(page)).not.toHaveCount(before)
})

/** The fixture's SignalLog, where its message readers and observers note what they received. */
async function signalLog(page: Page) {
  const response = await page.request.post('http://127.0.0.1:15702', {
    data: {
      jsonrpc: '2.0',
      id: 1,
      method: 'world.get_resources',
      params: { resource: 'periscope_fixture::signals::SignalLog' },
    },
  })
  return ((await response.json()).result.value.lines as string[]).join('\n')
}

test('triggers an event an observer sees', async ({ page }) => {
  await choose(page.getByLabel('Trigger event', { exact: true }), 'Alarm')
  await page.getByRole('textbox', { name: 'Trigger event value' }).fill(
    '{ "level": "High", "zone": "e2e zone", "units": [1, 2], "note": null }',
  )
  await page.getByRole('button', { name: 'Trigger event' }).click()

  await expect.poll(() => signalLog(page)).toContain('on_alarm saw Alarm: High in e2e zone')
})

test('picks an entity event’s target by name', async ({ page }) => {
  await choose(page.getByLabel('Trigger event', { exact: true }), 'Damaged')
  await page.getByLabel('victim', { exact: true }).fill('Mess Hall')
  // Moves on, which closes the suggestions, as a person would.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('textbox', { name: 'Trigger event value' })).toHaveValue(/"victim": \d+/)
  await page.getByRole('button', { name: 'Trigger event' }).click()

  await expect.poll(() => signalLog(page)).toMatch(/on_damaged saw Damaged: \d+v\d+ hit for 0/)
})

test('matches a target typed before the entities have loaded', async ({ page }) => {
  // Holds back the entity list, which loads in the background, until the name is typed.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('http://127.0.0.1:15702/**', async (route) => {
    if (route.request().postDataJSON()?.method === 'world.query') await held
    await route.fallback()
  })
  await page.reload()

  await choose(page.getByLabel('Trigger event', { exact: true }), 'Damaged')
  await page.getByLabel('victim', { exact: true }).fill('Mess Hall')
  // Moves on, which closes the suggestions, as a person would.
  await page.keyboard.press('Tab')
  await expect(page.getByText('Loading entities to find that name…')).toBeVisible()
  await page.getByRole('button', { name: 'Trigger event' }).click()
  await expect(page.getByRole('alert')).toHaveText(/^Still loading entities to find the name typed for victim\./)
  release()
  await expect(page.getByRole('textbox', { name: 'Trigger event value' })).toHaveValue(/"victim": \d+/)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('bubbles an entity event up from a child picked by name', async ({ page }) => {
  await choose(page.getByLabel('Trigger event', { exact: true }), 'Bubble')
  await page.getByLabel('entity', { exact: true }).fill('Mess Hall')
  // Moves on, which closes the suggestions, as a person would.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('textbox', { name: 'Trigger event value' })).toHaveValue(/"entity": \d+/)
  await page.getByRole('button', { name: 'Trigger event' }).click()

  await expect.poll(() => signalLog(page)).toContain('Base saw Bubble')
})

test('says when no entity has the name typed', async ({ page }) => {
  await choose(page.getByLabel('Trigger event', { exact: true }), 'Damaged')
  await page.getByLabel('victim', { exact: true }).fill('Nobody at all')

  await expect(page.getByText('No entity has that name.')).toBeVisible()
  // Sending would quietly use whatever the value held before.
  await page.getByRole('button', { name: 'Trigger event' }).click()
  await expect(page.getByRole('alert')).toHaveText(/^No entity has the name typed for victim\./)
})

test('takes a target set in the JSON over a name that matched nothing', async ({ page }) => {
  await choose(page.getByLabel('Trigger event', { exact: true }), 'Damaged')
  const field = page.getByLabel('victim', { exact: true })
  const json = page.getByRole('textbox', { name: 'Trigger event value' })
  await field.fill('Mess Hall')
  // Moves on, which closes the suggestions, as a person would.
  await page.keyboard.press('Tab')
  await expect(json).toHaveValue(/"victim": \d+/)
  const picked = await json.inputValue()

  await json.fill('{ "amount": 7, "victim": null }')
  await field.fill('Nobody at all')
  await page.keyboard.press('Tab')
  await json.fill(picked.replace(/"amount": \d+/, '"amount": 7'))
  await expect(field).toHaveValue(/^Mess Hall · \d+v\d+$/)
  await page.getByRole('button', { name: 'Trigger event' }).click()

  await expect.poll(() => signalLog(page)).toMatch(/on_damaged saw Damaged: \d+v\d+ hit for 7/)
})


test('exports the events shown as JSON', async ({ page }) => {
  await page.getByRole('checkbox', { name: 'Heartbeat' }).click()
  await expect(log(page).first()).toBeVisible()
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByText('PAUSED', { exact: true })).toBeVisible()
  const shown = await log(page).count()

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export', exact: true }).click(),
  ])
  expect(file.suggestedFilename()).toMatch(/^periscope-events-.*\.json$/)
  const events = JSON.parse(await readFile((await file.path())!, 'utf8'))
  expect(events).toHaveLength(shown)
  expect(events[0]).toMatchObject({ type: 'periscope_fixture::Heartbeat', value: { tick: expect.any(Number) } })
  expect(Date.parse(events[0].receivedAt)).not.toBeNaN()
})
