import { expect, test } from '@playwright/test'

// The client's JSON content type makes the browser send a CORS preflight, so
// connecting at all proves the preflight and CORS headers work.
test('connects to a Bevy app from the browser', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()

  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'true')
})

test('explains how to fix a failed connection', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('BRP URL').fill('http://127.0.0.1:1')
  await page.getByRole('button', { name: 'Connect' }).click()

  await expect(page.getByRole('alert')).toContainText('Could not reach')
  await expect(page.getByText('Access-Control-Allow-Origin')).toBeVisible()
})
