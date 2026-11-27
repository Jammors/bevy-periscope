import { expect, type Page, test } from '@playwright/test'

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
  await page.getByLabel('Trigger event', { exact: true }).selectOption({ label: 'Heartbeat' })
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

test('writes a message that a system reads', async ({ page }) => {
  await page.getByLabel('Write message', { exact: true }).selectOption({ label: 'Announcement' })
  await page.getByRole('textbox', { name: 'Write message value' }).fill('{ "text": "Hello from Periscope" }')
  await page.getByRole('button', { name: 'Write message' }).click()
  await expect(page.getByText('Wrote Announcement')).toBeVisible()

  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByLabel('Search resources').fill('LastAnnouncement')
  await page.getByRole('row', { name: /^LastAnnouncement/ }).click()
  await expect(page.getByText('Hello from Periscope').filter({ visible: true })).toBeVisible()
})

test('explains a type that is not a message', async ({ page }) => {
  await page.getByLabel('Write message', { exact: true }).selectOption({ label: 'Another type…' })
  await page.getByLabel('Write message type name').fill('periscope_fixture::Waypoint')
  await page.getByRole('button', { name: 'Write message' }).click()
  await expect(page.getByRole('alert')).toContainText("isn't registered as a message")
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

test('lists the messages systems use, with who writes and reads them', async ({ page }) => {
  const option = (name: string) =>
    page.getByLabel('Write message', { exact: true }).locator('option', { hasText: new RegExp(`^${name}$`) })

  const orders = 'written by send_orders · read by audit_orders, fill_orders'
  await expect(option('TradeOrder')).toHaveAttribute('title', orders)
  await expect(option('Beacon')).toHaveAttribute('title', 'written by send_beacons · no system reads it')
  // Added, but no system uses it, so the schedules can't say it's a message.
  await expect(option('Orphan')).toHaveCount(0)
  // A component isn't a message.
  await expect(option('Health')).toHaveCount(0)
})

test('writes an enum message that a system reads', async ({ page }) => {
  await page.getByLabel('Write message', { exact: true }).selectOption({ label: 'SquadCommand' })
  await expect(page.getByText('No system writes it · read by follow_commands.')).toBeVisible()
  await page.getByRole('textbox', { name: 'Write message value' }).fill('{ "Say": "e2e says hello" }')
  await page.getByRole('button', { name: 'Write message' }).click()

  await expect(page.getByText('Wrote SquadCommand')).toBeVisible()
  await expect.poll(() => signalLog(page)).toContain('follow_commands read Say("e2e says hello")')
})

test('writes a message no system uses, typed by name', async ({ page }) => {
  await page.getByLabel('Write message', { exact: true }).selectOption({ label: 'Another type…' })
  await page.getByLabel('Write message type name').fill('Orphan')
  await page.getByRole('textbox', { name: 'Write message value' }).fill('{ "note": "unheard" }')
  await page.getByRole('button', { name: 'Write message' }).click()

  await expect(page.getByText('Wrote Orphan')).toBeVisible()
})

test('explains a message without reflect(Message)', async ({ page }) => {
  await page.getByLabel('Write message', { exact: true }).selectOption({ label: 'Unreflected' })
  await page.getByRole('button', { name: 'Write message' }).click()

  await expect(page.getByRole('alert')).toContainText('add #[reflect(Message)]')
})

test('triggers an event an observer sees', async ({ page }) => {
  await page.getByLabel('Trigger event', { exact: true }).selectOption({ label: 'Alarm' })
  await page.getByRole('textbox', { name: 'Trigger event value' }).fill(
    '{ "level": "High", "zone": "e2e zone", "units": [1, 2], "note": null }',
  )
  await page.getByRole('button', { name: 'Trigger event' }).click()

  await expect.poll(() => signalLog(page)).toContain('on_alarm saw Alarm: High in e2e zone')
})

test('picks an entity event’s target by name', async ({ page }) => {
  await page.getByLabel('Trigger event', { exact: true }).selectOption({ label: 'Damaged' })
  await page.getByLabel('victim', { exact: true }).fill('Mess Hall')
  await expect(page.getByRole('textbox', { name: 'Trigger event value' })).toHaveValue(/"victim": \d+/)
  await page.getByRole('button', { name: 'Trigger event' }).click()

  await expect.poll(() => signalLog(page)).toMatch(/on_damaged saw Damaged: \d+v\d+ hit for 0/)
})

test('bubbles an entity event up from a child picked by name', async ({ page }) => {
  await page.getByLabel('Trigger event', { exact: true }).selectOption({ label: 'Bubble' })
  await page.getByLabel('entity', { exact: true }).fill('Mess Hall')
  await page.getByRole('button', { name: 'Trigger event' }).click()

  await expect.poll(() => signalLog(page)).toContain('Base saw Bubble')
})

test('says when no entity has the name typed', async ({ page }) => {
  await page.getByLabel('Trigger event', { exact: true }).selectOption({ label: 'Damaged' })
  await page.getByLabel('victim', { exact: true }).fill('Nobody at all')

  await expect(page.getByText('No entity has that name.')).toBeVisible()
})

test('says what changed after a message its reader writes to', async ({ page }) => {
  await page.getByLabel('Write message', { exact: true }).selectOption({ label: 'Inquiry' })
  await page.getByRole('textbox', { name: 'Write message value' }).fill('{ "question": "anyone there?" }')
  await page.getByRole('button', { name: 'Write message' }).click()

  const report = page.getByRole('status').filter({ hasText: 'After your Inquiry' })
  await expect(report).toContainText('answer_inquiries writes this, which changed')
  await expect(report).toContainText('lines + "answer_inquiries read Inquiry: anyone there?"')
  await report.getByRole('button', { name: 'SignalLog' }).click()
  await expect(page).toHaveURL(/#\/resources\?resource=periscope_fixture%3A%3Asignals%3A%3ASignalLog/)
})

test('says when no system reads a message', async ({ page }) => {
  await page.getByLabel('Write message', { exact: true }).selectOption({ label: 'Beacon' })
  await page.getByRole('button', { name: 'Write message' }).click()

  await expect(page.getByRole('status').filter({ hasText: 'Beacon' })).toHaveText(
    'No system reads Beacon, so nothing will take it.',
  )
})
