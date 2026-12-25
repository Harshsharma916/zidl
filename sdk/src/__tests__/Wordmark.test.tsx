import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DevScribeButton } from '@/components/ui/DevScribeButton'
import { Wordmark } from '@/components/ui/Wordmark'

describe('Wordmark', () => {
  it('draws the name as a shape that takes the text colour', () => {
    render(<Wordmark height={12} />)
    const svg = screen.getByRole('img', { name: 'Zidl' })
    expect(svg).toHaveAttribute('height', '12')
    expect(svg.querySelector('path')).toHaveAttribute('fill', 'currentColor')
  })

  it('names the launcher button exactly once', () => {
    render(<DevScribeButton animating={false} />)
    expect(screen.getByRole('button')).toHaveAccessibleName('Zidl')
  })
})

// The old display font is commercial, so it can never come back into this source.
it('ships no unlicensed wordmark font', () => {
  const banned = ['ben', 'zin'].join('')
  const src = path.resolve(__dirname, '..')
  const files = (readdirSync(src, { recursive: true, withFileTypes: true }) as unknown as import('node:fs').Dirent[])
    .filter((f) => f.isFile())
    .map((f) => path.join(f.parentPath, f.name))
  const hits = files.filter(
    (f) => f.toLowerCase().includes(banned) || (/\.(css|tsx?)$/.test(f) && readFileSync(f, 'utf8').toLowerCase().includes(banned)),
  )
  expect(hits).toEqual([])
})
