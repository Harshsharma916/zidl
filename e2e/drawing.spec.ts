import { test, expect, type Page } from '@playwright/test'

const panel = (page: Page) => page.locator('#zidl-root')

/** Painted pixels on Excalidraw's own canvas, wherever it is mounted. */
const ink = (page: Page) =>
  page.evaluate(() => {
    const find = (root: Document | ShadowRoot): HTMLCanvasElement | null => {
      const hit = root.querySelector<HTMLCanvasElement>('canvas.excalidraw__canvas.static')
      if (hit) return hit
      for (const el of root.querySelectorAll('*')) {
        const inner = el.shadowRoot && find(el.shadowRoot)
        if (inner) return inner
      }
      return null
    }
    const canvas = find(document)
    if (!canvas?.width) return 0
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    let n = 0
    for (let i = 3; i < data.length; i += 4) if (data[i]) n++
    return n
  })

test('a drawing comes back after a reload', async ({ page }) => {
  await page.goto('/')
  await panel(page).getByRole('button', { name: 'Zidl', exact: true }).click()
  // Opens in interact mode; the switch hands the page to the pen.
  await panel(page).getByRole('switch').first().click()
  // The eye shows only in draw mode, so it says the pen is ready.
  await expect(panel(page).getByRole('button', { name: 'Show or hide drawings' })).toBeVisible()
  await page.keyboard.press('r')
  await page.mouse.move(300, 300)
  await page.mouse.down()
  await page.mouse.move(520, 460, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => ink(page)).toBeGreaterThan(200)
  await page.waitForTimeout(800)

  await page.reload()
  await expect.poll(() => ink(page), { timeout: 10_000 }).toBeGreaterThan(200)
})
