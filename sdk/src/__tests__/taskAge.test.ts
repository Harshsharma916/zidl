import { describe, it, expect } from 'vitest'
import { formatAge, ageTone } from '@/components/DevScribePanel/utils/taskAge'

const MIN = 60_000
const HOUR = 60 * MIN
const NOW = 1_700_000_000_000

describe('formatAge', () => {
  it('counts hours and minutes up from the moment it was reported', () => {
    expect(formatAge(NOW, NOW)).toBe('00:00')
    expect(formatAge(NOW - 4 * MIN, NOW)).toBe('00:04')
    expect(formatAge(NOW - (6 * HOUR + 31 * MIN), NOW)).toBe('06:31')
  })

  it('keeps counting in hours past a day rather than changing units', () => {
    expect(formatAge(NOW - (30 * HOUR + 45 * MIN), NOW)).toBe('30:45')
    expect(formatAge(NOW - (508 * HOUR + 19 * MIN), NOW)).toBe('508:19')
  })

  it('floors to the minute, so a chip never rounds a task older than it is', () => {
    expect(formatAge(NOW - (59 * 1000), NOW)).toBe('00:00')
    expect(formatAge(NOW - (HOUR - 1), NOW)).toBe('00:59')
  })

  // A host clock that has been corrected backwards, or a board row written by a
  // machine running ahead, both make `reportedAt` land in the future. Counting
  // down from there would render a negative age on someone's screen.
  it('reads zero rather than negative when the timestamp is in the future', () => {
    expect(formatAge(NOW + HOUR, NOW)).toBe('00:00')
  })
})

describe('ageTone', () => {
  it('is green for the first day', () => {
    expect(ageTone(NOW - MIN, 'open', NOW)).toBe('green')
    expect(ageTone(NOW - (23 * HOUR + 59 * MIN), 'open', NOW)).toBe('green')
  })

  it('turns yellow at a day old and stays there until three', () => {
    expect(ageTone(NOW - 24 * HOUR, 'open', NOW)).toBe('gold')
    expect(ageTone(NOW - (71 * HOUR + 59 * MIN), 'open', NOW)).toBe('gold')
  })

  it('turns red at three days old', () => {
    expect(ageTone(NOW - 72 * HOUR, 'open', NOW)).toBe('red')
    expect(ageTone(NOW - 508 * HOUR, 'open', NOW)).toBe('red')
  })

  // The clock measures how long work has been waiting. A closed task is not
  // waiting, so it keeps its number and drops the alarm.
  it('is neutral on a fixed task, however old', () => {
    expect(ageTone(NOW - 508 * HOUR, 'fixed', NOW)).toBe('default')
    expect(ageTone(NOW - MIN, 'fixed', NOW)).toBe('default')
  })
})
