import type { Locator } from '@playwright/test'

/** Picks an option from one of Periscope's dropdowns, which draw their own list. */
export async function choose(dropdown: Locator, option: string) {
  await dropdown.click()
  await dropdown.page().getByRole('option', { name: option, exact: true }).click()
}
