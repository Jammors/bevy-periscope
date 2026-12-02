import { expect, type Page, test } from '@playwright/test'
import { choose } from './choose'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  await page.getByRole('tab', { name: 'Messages' }).click()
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

test('lists each message with the systems that write and read it', async ({ page }) => {
  const row = page.getByRole('row').filter({ hasText: /^TradeOrder/ })
  await expect(row).toContainText('send_orders')
  await expect(row).toContainText('audit_orders, fill_orders')
  await expect(page.getByRole('row').filter({ hasText: /^Beacon/ })).toContainText('No system reads it')
  // Added, but no system uses it, so the schedules can't say it's a message.
  await expect(page.getByRole('row').filter({ hasText: /^Orphan/ })).toHaveCount(0)
})

test('starts the form with the message clicked in the list, and keeps it in the link', async ({ page }) => {
  await page.getByRole('row').filter({ hasText: /^Announcement/ }).click()

  await expect(page.getByLabel('Write message', { exact: true })).toHaveText('Announcement')
  await expect(page.getByRole('textbox', { name: 'Write message value' })).toHaveValue(/"text"/)
  await expect(page).toHaveURL(/#\/messages\?message=.*Announcement/)
})

test('shows a message on the Systems tab', async ({ page }) => {
  await page.getByRole('row').filter({ hasText: /^TradeOrder/ }).getByRole('button', { name: 'Show TradeOrder on the Systems tab' }).click()

  await expect(page).toHaveURL(/#\/systems\?.*selected=type/)
  await expect(page.getByText('send_orders').filter({ visible: true }).first()).toBeVisible()
})

test('points from the Events tab to this one', async ({ page }) => {
  await page.getByRole('tab', { name: 'Events' }).click()
  await page.getByRole('button', { name: 'their own tab' }).click()

  await expect(page.getByRole('tab', { name: 'Messages' })).toHaveAttribute('aria-selected', 'true')
})

test('writes a message that a system reads', async ({ page }) => {
  await choose(page.getByLabel('Write message', { exact: true }), 'Announcement')
  await page.getByRole('textbox', { name: 'Write message value' }).fill('{ "text": "Hello from Periscope" }')
  await page.getByRole('button', { name: 'Write message' }).click()
  await expect(page.getByText('Wrote Announcement')).toBeVisible()

  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByLabel('Search resources').fill('LastAnnouncement')
  await page.getByRole('row', { name: /^LastAnnouncement/ }).click()
  await expect(page.getByText('Hello from Periscope').filter({ visible: true })).toBeVisible()
})


test('explains a type that is not a message', async ({ page }) => {
  await choose(page.getByLabel('Write message', { exact: true }), 'Another type…')
  await page.getByLabel('Write message type name').fill('periscope_fixture::Waypoint')
  await page.getByRole('button', { name: 'Write message' }).click()
  await expect(page.getByRole('alert')).toContainText("isn't registered as a message")
})


test('lists the messages systems use, with who writes and reads them', async ({ page }) => {
  await page.getByLabel('Write message', { exact: true }).click()
  const option = (name: string) => page.getByRole('option', { name, exact: true })

  const orders = 'written by send_orders · read by audit_orders, fill_orders'
  await expect(option('TradeOrder')).toHaveAttribute('title', orders)
  await expect(option('Beacon')).toHaveAttribute('title', 'written by send_beacons · no system reads it')
  // Added, but no system uses it, so the schedules can't say it's a message.
  await expect(option('Orphan')).toHaveCount(0)
  // A component isn't a message.
  await expect(option('Health')).toHaveCount(0)
})


test('writes an enum message that a system reads', async ({ page }) => {
  await choose(page.getByLabel('Write message', { exact: true }), 'SquadCommand')
  await expect(page.getByText('No system writes it · read by follow_commands.')).toBeVisible()
  await page.getByRole('textbox', { name: 'Write message value' }).fill('{ "Say": "e2e says hello" }')
  await page.getByRole('button', { name: 'Write message' }).click()

  await expect(page.getByText('Wrote SquadCommand')).toBeVisible()
  await expect.poll(() => signalLog(page)).toContain('follow_commands read Say("e2e says hello")')
})


test('writes a message no system uses, typed by name', async ({ page }) => {
  await choose(page.getByLabel('Write message', { exact: true }), 'Another type…')
  await page.getByLabel('Write message type name').fill('Orphan')
  await page.getByRole('textbox', { name: 'Write message value' }).fill('{ "note": "unheard" }')
  await page.getByRole('button', { name: 'Write message' }).click()

  await expect(page.getByText('Wrote Orphan')).toBeVisible()
})


test('says when a message is missing from the type registry', async ({ page }) => {
  await choose(page.getByLabel('Write message', { exact: true }), 'Unregistered')

  await expect(page.getByRole('alert')).toContainText(
    "Unregistered isn't in your app's type registry, so Periscope can't tell what fields it has",
  )
  await expect(page.getByRole('alert')).toContainText('#[reflect(Message)]')
})


test('explains a message without reflect(Message)', async ({ page }) => {
  await choose(page.getByLabel('Write message', { exact: true }), 'Unreflected')
  await page.getByRole('button', { name: 'Write message' }).click()

  await expect(page.getByRole('alert')).toContainText('add #[reflect(Message)]')
})


test('says what changed after a message its reader writes to', async ({ page }) => {
  await choose(page.getByLabel('Write message', { exact: true }), 'Inquiry')
  await page.getByRole('textbox', { name: 'Write message value' }).fill('{ "question": "anyone there?" }')
  await page.getByRole('button', { name: 'Write message' }).click()

  const report = page.getByRole('status').filter({ hasText: 'After your Inquiry' })
  await expect(report).toContainText('answer_inquiries writes this, which changed')
  await expect(report).toContainText('lines + "answer_inquiries read Inquiry: anyone there?"')
  // The whole value is shown too, without leaving the tab.
  await expect(page.getByText('SignalLog now')).toBeVisible()
  await expect(page.getByText('"answer_inquiries read Inquiry: anyone there?"', { exact: true })).toBeVisible()
  await report.getByRole('button', { name: 'SignalLog' }).click()
  await expect(page).toHaveURL(/#\/resources\?resource=periscope_fixture%3A%3Asignals%3A%3ASignalLog/)
})


test('says when no system reads a message', async ({ page }) => {
  await choose(page.getByLabel('Write message', { exact: true }), 'Beacon')
  await page.getByRole('button', { name: 'Write message' }).click()

  await expect(page.getByRole('status').filter({ hasText: 'Beacon' })).toHaveText(
    'No system reads Beacon, so nothing will take it.',
  )
})

test('keeps every cell within its column on a 1280px screen', async ({ page }) => {
  // The write form takes a quarter of the row, and each column fits its longest name, so
  // even Bevy's long system names stay clear of the Systems buttons.
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.getByRole('row').filter({ hasText: /^TradeOrder/ })).toBeVisible()

  const overflowing = await page.locator('tbody td').evaluateAll((cells) =>
    cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).map((cell) => cell.textContent),
  )
  expect(overflowing).toEqual([])
})
