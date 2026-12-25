import { test, expect, type Page } from '@playwright/test'

const panel = (page: Page) => page.locator('#zidl-root')

/** The local board as stored in this browser. */
const savedBoard = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const open = indexedDB.open('Zidl')
        open.onsuccess = () => {
          const read = open.result.transaction('meta').objectStore('meta').get('demoBoard')
          read.onsuccess = () => {
            open.result.close()
            resolve(read.result?.value ?? '')
          }
        }
      }),
  )

test('with no key and no server, a pinned task is still there after a reload', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => {
    const { protocol, hostname } = new URL(r.url())
    if (/^(https?|wss?):$/.test(protocol) && !['localhost', '127.0.0.1'].includes(hostname)) outside.push(r.url())
  })

  await page.goto('/')
  await panel(page).getByRole('button', { name: 'Zidl', exact: true }).click()
  await panel(page).getByRole('button', { name: 'Pin bug' }).click()
  await expect(panel(page).getByTestId('zidl-capture')).toBeVisible()
  await page.getByTestId('buy').click({ force: true })
  await panel(page).getByPlaceholder('Short summary of the task').fill('Buy button does nothing')
  await panel(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(panel(page).getByText('Buy button does nothing')).toBeVisible()

  // The save lands a few milliseconds after the task shows; a script can outrun it.
  await expect.poll(() => savedBoard(page)).toContain('Buy button does nothing')
  await page.reload()
  await expect(panel(page).getByText('Buy button does nothing')).toBeVisible()

  expect(outside).toEqual([])
})
