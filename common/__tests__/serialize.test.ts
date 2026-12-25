import { describe, it, expect } from 'vitest'
import { createSession, createTask } from '../session'
import {
  serializeSession,
  deserializeSession,
  SessionParseError,
} from '../serialize'

function sample() {
  const s = createSession({ target: 'http://localhost:3000', targetKind: 'localhost' })
  s.tasks.push(createTask({ route: '/checkout', title: 'Dead button' }))
  return s
}

describe('serialize', () => {
  it('round-trips a session', () => {
    const s = sample()
    const restored = deserializeSession(serializeSession(s))
    expect(restored).toEqual(s)
  })

  it('throws on malformed JSON', () => {
    expect(() => deserializeSession('{not json')).toThrow(SessionParseError)
  })

  it('throws on wrong schemaVersion', () => {
    const s = sample()
    const bad = JSON.parse(serializeSession(s))
    bad.schemaVersion = 999
    expect(() => deserializeSession(JSON.stringify(bad))).toThrow(SessionParseError)
  })

  it('throws when required fields are missing', () => {
    const s = sample()
    const bad = JSON.parse(serializeSession(s))
    delete bad.tasks
    expect(() => deserializeSession(JSON.stringify(bad))).toThrow(SessionParseError)
  })
})
