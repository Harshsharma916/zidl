import { describe, it, expect, afterEach } from 'vitest'
import { BASE_VIEW_CONTEXT, getViewContext } from '@/utils/viewContext'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('getViewContext', () => {
  it('reports the base page when nothing modal is open', () => {
    document.body.innerHTML = '<main><h1>Dashboard</h1></main>'
    expect(getViewContext(document)).toBe(BASE_VIEW_CONTEXT)
  })

  it('identifies an open native <dialog>', () => {
    document.body.innerHTML = '<dialog open data-testid="settings"><p>hi</p></dialog>'
    expect(getViewContext(document)).toBe('testid:settings')
  })

  it('ignores a native <dialog> that is closed', () => {
    document.body.innerHTML = '<dialog data-testid="settings"><p>hi</p></dialog>'
    expect(getViewContext(document)).toBe(BASE_VIEW_CONTEXT)
  })

  it('identifies an ARIA modal by its accessible name', () => {
    document.body.innerHTML = '<div role="dialog" aria-label="Edit profile"></div>'
    expect(getViewContext(document)).toBe('label:Edit profile')
  })

  it('falls back to the dialog heading when there is no explicit name', () => {
    document.body.innerHTML = '<div aria-modal="true"><h2>  Delete   account </h2></div>'
    expect(getViewContext(document)).toBe('heading:Delete account')
  })

  it('resolves aria-labelledby to the referenced element text', () => {
    document.body.innerHTML =
      '<div role="dialog" aria-labelledby="t1"></div><span id="t1">Invite teammate</span>'
    expect(getViewContext(document)).toBe('label:Invite teammate')
  })

  // A modal that is in the DOM but display:none (a very common "closed" state
  // for library modals) must not count as the current view.
  it('ignores a dialog hidden by display:none, its ancestor, or aria-hidden', () => {
    document.body.innerHTML = `
      <div role="dialog" aria-label="A" style="display:none"></div>
      <div style="display:none"><div role="dialog" aria-label="B"></div></div>
      <div role="dialog" aria-label="C" aria-hidden="true"></div>
      <div role="dialog" aria-label="D" hidden></div>`
    expect(getViewContext(document)).toBe(BASE_VIEW_CONTEXT)
  })

  it('uses the top-most dialog when several are stacked', () => {
    document.body.innerHTML =
      '<div role="dialog" aria-label="First"></div><div role="dialog" aria-label="Second"></div>'
    expect(getViewContext(document)).toBe('label:Second')
  })

  // Zidl's own UI lives in a shadow root under #zidl-root, but be defensive:
  // the overlay's own dialogs must never redefine the host page's context.
  it("ignores dialogs inside Zidl's own overlay host", () => {
    document.body.innerHTML =
      '<div id="zidl-root"><div role="dialog" aria-label="Task"></div></div>'
    expect(getViewContext(document)).toBe(BASE_VIEW_CONTEXT)
  })

  // The whole point: the key must be identical across close/reopen so a pin
  // captured in a modal comes back when that same modal is reopened.
  it('produces a stable key across close and reopen of the same modal', () => {
    document.body.innerHTML = '<div role="dialog" aria-label="Edit profile"></div>'
    const first = getViewContext(document)
    document.body.innerHTML = ''
    expect(getViewContext(document)).toBe(BASE_VIEW_CONTEXT)
    document.body.innerHTML = '<div role="dialog" aria-label="Edit profile"></div>'
    expect(getViewContext(document)).toBe(first)
  })

  it('distinguishes two different modals on the same route', () => {
    document.body.innerHTML = '<div role="dialog" aria-label="Edit profile"></div>'
    const edit = getViewContext(document)
    document.body.innerHTML = '<div role="dialog" aria-label="Delete account"></div>'
    expect(getViewContext(document)).not.toBe(edit)
  })
})
