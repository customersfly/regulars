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
  sections: [
    { id: 'what-you-get', title: 'What you get' },
    { id: 'how-it-works', title: 'How it works' }
  ]
};
