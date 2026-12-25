import { useEffect, useState } from 'react'
import {
  defaultEntitlements,
  fetchEntitlements,
  type Entitlements,
} from '../utils/entitlements'

/**
 * The plan and feature flags for the configured Zidl key. Starts at the default
 * plan and upgrades once the server answers; `fetchEntitlements` never rejects,
 * so a flaky server simply leaves the defaults in place.
 */
export function useEntitlements(config: {
  apiBase?: string
  zidlKey?: string
}): Entitlements {
  // With a key, it is unconfirmed until the server answers; nothing else may
  // use it before then (see keyUsable in the overlay).
  const [ent, setEnt] = useState<Entitlements>(() => ({
    ...defaultEntitlements(),
    ...(config.apiBase && config.zidlKey ? { keyStatus: 'checking' as const } : {}),
  }))
  useEffect(() => {
    let alive = true
    fetchEntitlements(config.apiBase, config.zidlKey).then((e) => {
      if (alive) setEnt(e)
    })
    return () => {
      alive = false
    }
  }, [config.apiBase, config.zidlKey])
  return ent
}
