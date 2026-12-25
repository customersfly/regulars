/** The handbook's sections in page order: each id is its `<section>`'s, and the rail lists them. */
export const HANDBOOK_SECTIONS = [
  {
    id: 'how-it-works',
    title: 'How it works',
    blurb: 'Signup, gifts, messaging, measurement and access.',
  },
  {
    id: 'onboarding',
    title: 'Onboarding a restaurant',
    blurb: 'Create, give access, print and hand over. Check the setup before the first guest.',
  },
  {
    id: 'owner-dashboard',
    title: 'What the owner sees',
    blurb: 'Results, settings, campaigns and downloads.',
  },
  {
    id: 'running-it',
    title: 'Running it day to day',
    blurb: 'The schedule, failed sends, consent, campaigns and records.',
  },
] as const;
