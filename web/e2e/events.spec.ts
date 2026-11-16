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
  await page.getByLabel('Trigger event', { exact: true }).fill('Heartbeat')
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
  await page.getByLabel('Write message', { exact: true }).fill('Announcement')
  await page.getByRole('textbox', { name: 'Write message value' }).fill('{ "text": "Hello from Periscope" }')
  await page.getByRole('button', { name: 'Write message' }).click()
  await expect(page.getByText('Wrote Announcement')).toBeVisible()

  await page.getByRole('tab', { name: 'Resources' }).click()
  await page.getByLabel('Search resources').fill('LastAnnouncement')
  await page.getByRole('row', { name: /^LastAnnouncement/ }).click()
  await expect(page.getByText('Hello from Periscope').filter({ visible: true })).toBeVisible()
})

test('explains a type that is not a message', async ({ page }) => {
  await page.getByLabel('Write message', { exact: true }).fill('periscope_fixture::Waypoint')
  await page.getByRole('button', { name: 'Write message' }).click()
  await expect(page.getByRole('alert')).toContainText("isn't registered as a message")
})
