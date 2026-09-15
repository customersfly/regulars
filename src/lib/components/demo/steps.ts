/**
 * The walkthrough's four beats, written once; their order is their number, and
 * the hub takes the owner act's step number from a fixed offset (`steps.spec.ts`
 * pins the arrangement). Imports no component, so the spec can pin its shape
 * without rendering a `.svelte` file.
 */
export interface DemoStep {
  /** One or two words; the rail has room for no more. */
  label: string;
  act: 'guest' | 'owner';
  /** Whose screen this is, in the visitor's terms. */
  role: string;
  title: string;
  copy: string;
  /** Roughly how long the beat takes. */
  takes: string;
}

export const DEMO_STEPS: DemoStep[] = [
  {
    label: 'Sign up',
    act: 'guest',
    role: 'You play the guest',
    title: 'Scan the table card and join',
    copy: "Trattoria Sole's own signup page, the one a real guest reaches from the code on the table. Submit it and a welcome text and a welcome email go out on the spot, to the number and the address you enter.",
    takes: 'about a minute'
  },
  {
    label: 'Message',
    act: 'guest',
    role: 'Still the guest',
    title: 'Read what lands on your phone',
    copy: 'Your text and your email both carry your own tracked link and the promo code. The follow-ups that come days later are here too, rendered by the same templates that send the real ones.',
    takes: 'a minute'
  },
  {
    label: 'Use it',
    act: 'guest',
    role: 'Still the guest',
    title: 'Open your link and choose a door',
    copy: "The link opens your gifts: pick one, with two ways to use it. Order online sends you to the restaurant's ordering site (a stand-in page here, since Trattoria Sole is not real). Redeem in store shows staff a countdown on your phone. Either one is the engagement signal, counted once.",
    takes: 'a few seconds'
  },
  {
    label: 'Dashboard',
    act: 'owner',
    role: "Now you're the owner",
    title: 'Watch your own visit land',
    copy: 'Your signup and whichever door you took appear on the owner dashboard, on top of six months of sample numbers. Signups, link clicks, in-store redemptions, the share of gifts used and Google reviews: the five things it reports for a restaurant with both doors, and nothing else.',
    takes: 'as long as you like'
  }
];

export type DemoStepNumber = 1 | 2 | 3 | 4;
