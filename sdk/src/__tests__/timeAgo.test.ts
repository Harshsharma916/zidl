import { describe, it, expect } from 'vitest'
import { timeAgo } from '../components/DevScribePanel/utils/timeAgo'

const NOW = 1_000_000_000_000
const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const WEEK = 7 * DAY

describe('timeAgo', () => {
  it('says "just now" under a minute', () => {
    expect(timeAgo(NOW - 30 * SEC, NOW)).toBe('just now')
  })
  it('floors to whole minutes', () => {
    expect(timeAgo(NOW - 90 * SEC, NOW)).toBe('1m ago')
    expect(timeAgo(NOW - MIN, NOW)).toBe('1m ago')
  })
  it('floors to whole hours', () => {
    expect(timeAgo(NOW - 2 * HOUR, NOW)).toBe('2h ago')
    expect(timeAgo(NOW - HOUR, NOW)).toBe('1h ago')
  })
  it('floors to whole days', () => {
    expect(timeAgo(NOW - 3 * DAY, NOW)).toBe('3d ago')
    expect(timeAgo(NOW - DAY, NOW)).toBe('1d ago')
  })
  it('uses weeks past 7 days', () => {
    expect(timeAgo(NOW - 2 * WEEK, NOW)).toBe('2w ago')
    expect(timeAgo(NOW - WEEK, NOW)).toBe('1w ago')
  })
})
