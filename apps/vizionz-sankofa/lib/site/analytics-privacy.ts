// Pages whose address can carry a private link. Page-view analytics are not
// sent for them at all (the link token lives in the address fragment).

export const PRIVATE_ANALYTICS_PATHS = ['/records-update']

export function isPrivateAnalyticsUrl(url: string): boolean {
  let path = url
  try { path = new URL(url, 'https://example.invalid').pathname } catch { /* keep raw */ }
  return PRIVATE_ANALYTICS_PATHS.some((p) => path === p || path.startsWith(p + '/'))
}
