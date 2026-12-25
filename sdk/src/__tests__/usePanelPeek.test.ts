import { describe, it, expect, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { PEEK_CLASS, usePanelPeek } from '../components/DevScribePanel/modules/PinCapture/hooks/usePanelPeek'

function setup() {
  const container = document.createElement('div')
  const panel = document.createElement('aside')
  panel.setAttribute('data-zidl-occluder', '')
  panel.getBoundingClientRect = () => ({ left: 644, top: 0, width: 380, height: 768 }) as DOMRect
  container.appendChild(panel)
  document.body.appendChild(container)
  const hook = renderHook(({ k }: { k: string }) => usePanelPeek(container, k), { initialProps: { k: 'a' } })
  return { container, ...hook }
}

const move = (x: number) => window.dispatchEvent(new MouseEvent('pointermove', { clientX: x }) as PointerEvent)

afterEach(() => { document.body.innerHTML = '' })

describe('usePanelPeek', () => {
  it('hides the chrome on toggle and brings it back on a second toggle', () => {
    const { container, result } = setup()
    act(() => result.current.toggle())
    expect(result.current.peeking).toBe(true)
    expect(container.classList.contains(PEEK_CLASS)).toBe(true)
    act(() => result.current.toggle())
    expect(container.classList.contains(PEEK_CLASS)).toBe(false)
  })

  it('ends on Esc without letting the key reach anything else', () => {
    const { result } = setup()
    act(() => result.current.toggle())
    let reached = false
    const later = () => { reached = true }
    document.addEventListener('keydown', later)
    act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    document.removeEventListener('keydown', later)
    expect(result.current.peeking).toBe(false)
    expect(reached).toBe(false)
  })

  it('ends when the pointer moves back over where the panel was', () => {
    const { result } = setup()
    act(() => result.current.toggle())
    act(() => move(300))
    expect(result.current.peeking).toBe(true)
    act(() => move(700))
    expect(result.current.peeking).toBe(false)
  })

  it('ends when another task is selected', () => {
    const { result, rerender } = setup()
    act(() => result.current.toggle())
    rerender({ k: 'b' })
    expect(result.current.peeking).toBe(false)
  })
})
