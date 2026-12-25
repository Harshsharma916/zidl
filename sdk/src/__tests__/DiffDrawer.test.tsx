import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DiffDrawer } from '@/components/DevScribePanel/modules/Chat'

const sample = [
  'diff --git a/src/App.tsx b/src/App.tsx',
  'index 8f3a21c..b7d9e04 100644',
  '--- a/src/App.tsx',
  '+++ b/src/App.tsx',
  '@@ -1,2 +1,3 @@',
  ' import { useState } from "react";',
  '-export const label = "Buy now";',
  '+export const label = "Buy today";',
  '+export const subtitle = "Limited time";',
].join('\n')

function rowsOf(container: HTMLElement) {
  return [...container.querySelectorAll('[data-kind]')].map((el) => ({
    kind: el.getAttribute('data-kind'),
    text: el.textContent,
  }))
}

const props = { path: 'src/App.tsx', right: 320, onClose: vi.fn() }

describe('DiffDrawer', () => {
  it('tags each row so added, removed and context lines are coloured apart', () => {
    const { container } = render(<DiffDrawer {...props} diff={sample} />)
    const rows = rowsOf(container)

    expect(rows.map((r) => r.kind)).toEqual(['hunk', 'context', 'del', 'add', 'add'])
  })

  it('drops the git preamble that only repeats the path shown above', () => {
    const { container } = render(<DiffDrawer {...props} diff={sample} />)

    expect(container.textContent).not.toContain('diff --git')
    expect(container.textContent).not.toContain('index 8f3a21c')
    // The +++/--- pair named the same file the header already shows.
    expect(rowsOf(container).some((r) => r.kind === 'meta')).toBe(false)
  })

  it('keeps the ---/+++ pair when they name two files, as a rename does', () => {
    const renamed = ['--- a/src/Old.tsx', '+++ b/src/App.tsx', '@@ -1 +1 @@', ' x'].join('\n')
    const { container } = render(<DiffDrawer {...props} diff={renamed} />)

    const meta = rowsOf(container).filter((r) => r.kind === 'meta')
    expect(meta.map((r) => r.text)).toEqual(['--- a/src/Old.tsx'])
  })

  it('counts the edits, not the header lines', () => {
    render(<DiffDrawer {...props} diff={sample} />)

    expect(screen.getByText('+2')).toBeInTheDocument()
    expect(screen.getByText('−1')).toBeInTheDocument()
  })

  it('shows a placeholder as plain prose rather than a coloured diff', () => {
    const { container } = render(<DiffDrawer {...props} diff="Diff too large to store." />)

    expect(screen.getByText('Diff too large to store.')).toBeInTheDocument()
    expect(container.querySelector('[data-kind]')).toBeNull()
  })

  it('strips the +/- marker from the code, leaving it to the sign column', () => {
    const { container } = render(<DiffDrawer {...props} diff={sample} />)
    const add = rowsOf(container).find((r) => r.kind === 'add')

    expect(add?.text).toBe('+export const label = "Buy today";')
  })
})
