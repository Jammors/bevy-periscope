import type { Page } from '@playwright/test'

/**
 * What shows once a view has loaded: visible text matching `text`, inside the element whose
 * text is exactly `near` when given, or an element with a `data-testid`.
 */
export type Shown = { text: RegExp; near?: string } | { testId: string }

/**
 * Waits until `shown` is on the page, checking every animation frame. Locator `waitFor` polls
 * at growing intervals that reach 500ms, so a view that loaded at 480ms could be timed at
 * 900ms. Resolves, once the page has painted it, with the index of the one of `targets`
 * that showed first.
 */
export async function waitUntilShown(page: Page, targets: Shown[], timeout = 60_000): Promise<number> {
  const serialized = targets.map((target) =>
    'testId' in target ? target : { source: target.text.source, flags: target.text.flags, near: target.near },
  )
  const handle = await page.waitForFunction(
    (list) => {
      const visible = (element: Element) => element.checkVisibility()
      // The smallest elements whose own text matches, as Playwright's `getByText` picks.
      const findText = (root: Element, pattern: RegExp) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const element = node.parentElement
          const text = element?.textContent?.replace(/\s+/g, ' ').trim()
          if (element && text && pattern.test(text) && visible(element)) return element
        }
        return undefined
      }
      for (const [index, target] of list.entries()) {
        if ('testId' in target) {
          const element = document.querySelector(`[data-testid="${target.testId}"]`)
          if (element && visible(element)) return index + 1
          continue
        }
        let root: Element = document.body
        if (target.near) {
          const label = findText(document.body, new RegExp(`^${target.near}$`))
          if (!label?.parentElement) continue
          root = label.parentElement
        }
        if (findText(root, new RegExp(target.source, target.flags))) return index + 1
      }
      return 0
    },
    serialized,
    { polling: 'raf', timeout },
  )
  const shown = ((await handle.jsonValue()) as number) - 1
  // A canvas view draws on the next frame, which at 250,000 points took about a second, so
  // this waits for that frame and the one after to be painted.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  return shown
}
