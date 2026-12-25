import { describe, it, expect, afterEach } from 'vitest'
import type { Pin } from '@common/session'
import { resolveAnchor } from '@/components/DevScribePanel/modules/PinCapture/utils/anchors'

afterEach(() => {
  document.body.innerHTML = ''
})

const pin = (cssPath: string): Pin =>
  ({ locator: '', locatorMethod: 'css', cssPath }) as Pin

// antd's tabs mint their panel ids from a module-global counter that advances on
// every mount (`rc-tabs-${uuid}`), so a pin captured inside a tabbed modal is
// rooted at an id that no longer exists the second time that modal is opened.
// Pins already in the store carry the poisoned path, so the capture-side fix
// cannot reach them — this is what brings them back.
describe('resolveAnchor with a per-mount counter in the stored path', () => {
  const panel = (uuid: number) => `
    <div id="rc-tabs-${uuid}-panel-1" class="ant-tabs-tabpane">
      <div class="ant-form-item"><div class="ant-col">Email</div></div>
    </div>`

  it('re-finds the element after the tabs counter advances', () => {
    document.body.innerHTML = panel(2)
    const target = document.querySelector('.ant-col')!

    const stored = pin(
      '#rc-tabs-1-panel-1 > div.ant-form-item > div.ant-col',
    )

    expect(resolveAnchor(stored)).toBe(target)
  })

  it('still resolves an exact match without loosening anything', () => {
    document.body.innerHTML = panel(1)
    const target = document.querySelector('.ant-col')!

    expect(
      resolveAnchor(pin('#rc-tabs-1-panel-1 > div.ant-form-item > div.ant-col')),
    ).toBe(target)
  })

  // Loosening trades an exact id for a shape. Two tabs instances on the page both
  // answer to that shape, and picking either one anchors the pin to a component
  // the developer did not mark — the file's whole premise is that no pin beats a
  // wrong pin.
  it('returns null when the loosened path matches more than one element', () => {
    document.body.innerHTML = panel(2) + panel(3)

    expect(
      resolveAnchor(pin('#rc-tabs-1-panel-1 > div.ant-form-item > div.ant-col')),
    ).toBeNull()
  })

  // rc-select numbers with underscores off the same kind of counter that
  // rc-tabs numbers with hyphens.
  it('re-finds an underscore-separated counter id', () => {
    document.body.innerHTML = `
      <div id="rc_select_5" class="ant-select">
        <span class="ant-select-selector">Choose</span>
      </div>`

    expect(resolveAnchor(pin('#rc_select_2 > span.ant-select-selector'))).toBe(
      document.querySelector('span'),
    )
  })

  it('leaves a path with an author-written id alone', () => {
    document.body.innerHTML = `<div id="reqFields"><span>Email</span></div>`

    expect(resolveAnchor(pin('#reqFields > span'))).toBe(
      document.querySelector('span'),
    )
    expect(resolveAnchor(pin('#reqFieldsGone > span'))).toBeNull()
  })
})

// Modal libraries keep a closed dialog mounted, so a session that opens several
// of them accumulates hidden copies of the same component. The path a pin
// recorded was unambiguous when it was captured — the duplicates did not exist
// yet — and `querySelector` answers with the first in document order, which is
// the stale hidden one. A hard reload clears the pile, which is why the pin
// comes back after one and dies again as soon as the modal is reopened.
describe('resolveAnchor with duplicate matches on the page', () => {
  // jsdom does no layout: an element is "on screen" here only if it says so.
  const table = (label: string, box: Partial<DOMRect>) => {
    const wrap = document.createElement('div')
    wrap.className = 'ant-modal-wrap'
    wrap.innerHTML = `
      <div class="ant-table-content"><table><tbody class="ant-table-tbody">
        <tr class="ant-table-row"><td class="ant-table-cell">${label}</td></tr>
      </tbody></table></div>`
    document.body.appendChild(wrap)
    const cell = wrap.querySelector('td')!
    cell.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 0, height: 0, ...box }) as DOMRect
    return cell
  }

  const PATH =
    'div.ant-table-content > table > tbody.ant-table-tbody > tr.ant-table-row:nth-of-type(1) > td.ant-table-cell:nth-of-type(1)'

  it('picks the rendered copy over a stale hidden one that comes first', () => {
    table('stale', { width: 0, height: 0 })
    const live = table('live', { width: 120, height: 32 })

    expect(resolveAnchor(pin(PATH))).toBe(live)
  })

  it('returns null when two copies are on screen at once', () => {
    table('one', { width: 120, height: 32 })
    table('two', { width: 120, height: 32 })

    expect(resolveAnchor(pin(PATH))).toBeNull()
  })

  // One match and nothing to choose between: hand it back and let anchorRect
  // apply its own empty-box rule, exactly as before.
  it('returns a lone match even when it is not rendered', () => {
    const only = table('only', { width: 0, height: 0 })

    expect(resolveAnchor(pin(PATH))).toBe(only)
  })
})
