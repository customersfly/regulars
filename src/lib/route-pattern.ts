/**
 * A route id without its layout groups: `/(site)/admin/[id]` is `/admin/[id]`,
 * the pattern of the address. A group says which layout a page wears, so code
 * that asks where a request is reads past it, and moving a page between groups
 * changes nothing it decides. No route at all is the empty string.
 */
export function routePattern(routeId: string | null): string {
  return routeId ? routeId.replace(/\/\([^/]+\)/g, '') || '/' : '';
}
