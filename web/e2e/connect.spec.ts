import { expect, test } from '@playwright/test'

// The client's JSON content type makes the browser send a CORS preflight, so
// connecting at all proves the preflight and CORS headers work.
test('connects to a Bevy app from the browser', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()

  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true')
})

test('explains how to fix a failed connection', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('BRP URL').fill('http://127.0.0.1:1')
  await page.getByRole('button', { name: 'Connect' }).click()

  await expect(page.getByRole('alert')).toContainText('Could not reach')
  await expect(page.getByText('Access-Control-Allow-Origin')).toBeVisible()
})

test('reconnects after a reload until you disconnect', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()

  await page.getByRole('button', { name: 'Disconnect' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled()
})

test('waits for a remembered app that is not running', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('periscope-connection', 'http://127.0.0.1:1'))
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('Waiting for http://127.0.0.1:1')

  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('status')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled()
})

test.describe('setup code', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  test('copies the setup code with this origin', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Copy setup code' }).click()

    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied).toContain('RemoteHttpPlugin::default()')
    expect(copied).toContain(`"${new URL(page.url()).origin}",`)
  })
})
