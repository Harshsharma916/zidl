import { useEffect, useState } from 'react'
import { getRoute, watchRoute } from '../utils/hostRoute'

/**
 * The host page's current route key, kept live across SPA navigation.
 *
 * Route keys carry query-param *names*, not values (see `utils/hostRoute`), so
 * two visits to the same screen with different ids share one key — which is
 * what pins, drawings and notes are stored against.
 */
export function useHostRoute(win: Window): string {
  const [route, setRoute] = useState(() => getRoute(win))
  useEffect(() => watchRoute(win, setRoute), [win])
  return route
}
