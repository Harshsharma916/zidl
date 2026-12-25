// Route keys look like `/orders?tab,id`: pathname plus the query-param NAMES
// that were present. The values were never captured, so the panel shows the
// names rather than pretending to know the url.
export function routeLabel(route: string): string {
  const q = route.indexOf("?");
  if (q === -1) return route;
  const params = route.slice(q + 1).split(",").filter(Boolean).join(", ");
  return params ? `${route.slice(0, q)} (params: ${params})` : route.slice(0, q);
}
