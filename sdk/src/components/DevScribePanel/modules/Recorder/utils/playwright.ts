import type { Step } from '@common/session'

// A recording, rendered as a spec the developer can paste into their suite.
// Anything that could not be resolved becomes a visible `// TODO` rather than
// being silently dropped — a gap in the export must look like a gap.

const q = (s: string) => JSON.stringify(s)

// Escape a URL for single-quoted JavaScript string: escape backslashes first,
// then single quotes, so that e.g. `http://localhost/search?q='cats'` becomes
// a valid string literal `'http://localhost/search?q=\'cats\''`.
const escapeUrl = (url: string) => url.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

// `locator` is Playwright syntax for every strategy but `css`, where it is a raw
// selector — those need page.locator(). cssPath is the same shape, so it serves
// as the fallback when no Playwright-syntax locator was built.
function target(step: Step): string | null {
  if (step.locator && step.locatorMethod && step.locatorMethod !== 'css') {
    return `page.${step.locator}`
  }
  const css = step.cssPath ?? (step.locatorMethod === 'css' ? step.locator : undefined)
  return css ? `page.locator(${q(css)})` : null
}

function action(step: Step): string | null {
  switch (step.kind) {
    case 'click':
      return '.click()'
    case 'input':
      return `.fill(${q(step.value ?? '')})`
    case 'select':
      return `.selectOption({ label: ${q(step.value ?? '')} })`
    case 'key':
      return `.press(${q(step.key ?? 'Enter')})`
    default:
      return null
  }
}

export function toPlaywright(steps: Step[]): string {
  const lines: string[] = []
  let lastUrl = ''

  steps.forEach((step, i) => {
    // The first step establishes where the recording starts; later steps whose
    // url differs become further gotos — not just `navigate` steps. A hard
    // navigation (form submit, `location.href =`, a plain `<a href>`, a
    // reload) tears the page down without ever producing a `navigate` step
    // (those only come from watchRoute's pushState/replaceState/popstate
    // hooks), so the url change on the next captured step is the only signal
    // left that a goto is needed.
    if (i === 0 || step.url !== lastUrl) {
      lines.push(`  await page.goto('${escapeUrl(step.url)}')`)
      lastUrl = step.url
    }
    if (step.kind === 'navigate') return
    if (step.kind === 'view') {
      lines.push(`  // ${step.label}`)
      return
    }
    const where = target(step)
    const what = action(step)
    if (!where || !what) {
      lines.push(`  // TODO: ${step.label}`)
      return
    }
    lines.push(`  await ${where}${what}`)
  })

  return [
    "import { test, expect } from '@playwright/test'",
    '',
    "test('reaches the bug', async ({ page }) => {",
    ...lines,
    '})',
    '',
  ].join('\n')
}
