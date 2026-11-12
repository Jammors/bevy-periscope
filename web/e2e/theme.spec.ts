import { expect, test } from '@playwright/test'

test('switches between night and day, and remembers the choice', async ({ page }) => {
  await page.goto('/')
  const html = page.locator('html')
  await expect(html).toHaveClass('dark')

  await page.getByRole('button', { name: 'Switch to day theme' }).click()
  await expect(html).not.toHaveClass('dark')

  await page.reload()
  await expect(html).not.toHaveClass('dark')
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('button', { name: 'Switch to night theme' }).click()
  await expect(html).toHaveClass('dark')
})
