/**
 * The two landing pages and the sections the header and footer link to on each,
 * in page order. Each id is the `id` on that section's element; the header's
 * scroll-spy reads them too.
 */
export const RESTAURANT_LANDING = {
  path: '/restaurants',
  sections: [
    { id: 'how-it-works', title: 'How it works' },
    { id: 'results', title: 'The dashboard' },
    { id: 'included', title: 'What’s included' }
  ]
};

export const PRACTICE_LANDING = {
  path: '/',
  /** The page's one call to action: /contact, told who is asking (`isPractice`). */
  contact: '/contact?for=practice',
  sections: [
    { id: 'what-you-get', title: 'What you get' },
    { id: 'how-it-works', title: 'How it works' }
  ]
};

/**
 * Whether a page belongs to the practice landing and wears its palette, header
 * and footer: the landing itself, and /contact when its call to action sent
 * the visitor. `route` is the address pattern (`routePattern`).
 */
export function isPractice(route: string, query: Pick<URLSearchParams, 'get'>): boolean {
  return (
    route === PRACTICE_LANDING.path || (route === '/contact' && query.get('for') === 'practice')
  );
}
