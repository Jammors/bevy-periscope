import { expect, type Page, test } from '@playwright/test'

// Base UI's tooltip has no role, since screen readers get the control's own label.
const tooltip = (page: Page) => page.locator('[data-slot=tooltip-content]')

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

test('explains a control in a tooltip on hover and on focus', async ({ page }) => {
  const button = page.getByRole('button', { name: 'Keyboard shortcuts' })
  await button.hover()
  await expect(tooltip(page)).toHaveText('Keyboard shortcuts (?)')
  // Only the tooltip, not the browser's own as well.
  await expect(button).not.toHaveAttribute('title')

  await page.mouse.move(0, 400)
  await expect(tooltip(page)).toHaveCount(0)

  // Tabbed to, since only keyboard focus opens it.
  await page.getByRole('button', { name: 'Search and commands' }).focus()
  await page.keyboard.press('Tab')
  await expect(button).toBeFocused()
  await expect(tooltip(page)).toHaveText('Keyboard shortcuts (?)')
})

test('follows a toggle as it changes', async ({ page }) => {
  await page.getByRole('tab', { name: 'Entities' }).click()
  const live = page.getByRole('button', { name: 'Live', exact: true }).filter({ visible: true })
  await live.hover()
  await expect(tooltip(page)).toHaveText('Refresh every second')

  // Clicking closes the tooltip, and hovering where the pointer already is doesn't move it,
  // so move away first or the tooltip may not open again.
  await live.click()
  await page.mouse.move(0, 400)
  await expect(tooltip(page)).toHaveCount(0)
  await live.hover()
  await expect(tooltip(page)).toHaveText('Stop refreshing')
})
