/**
 * The walkthrough's four beats, written once; their order is their number, and
 * the hub's per-step icons, links and calls to action are arrays in the same
 * order. The tuple type pins the count to `DemoStepNumber`: a fifth step is a
 * type error here before it is a card with no link. Imports no component.
 */
export interface DemoStep {
  /** One or two words; the rail has room for no more. */
  label: string;
  title: string;
  copy: string;
  /** Roughly how long the beat takes. */
  takes: string;
}

export const DEMO_STEPS: readonly [DemoStep, DemoStep, DemoStep, DemoStep] = [
  {
    label: 'Sign up',
    title: 'Scan the table card and join',
    copy: 'Trattoria Sole’s own signup page, the one a real guest reaches from the code on the table. Submit it and a welcome text and a welcome email go out on the spot, to the number and the address you enter.',
    takes: 'about a minute'
  },
  {
    label: 'Message',
    title: 'Read what lands on your phone',
    copy: 'Your text and your email both carry your own tracked link and the promo code. The follow-ups that come days later are here too, rendered by the same templates that send the real ones.',
    takes: 'a minute'
  },
  {
    label: 'Use it',
    title: 'Open your link and choose a door',
    copy: 'The link opens your gifts: pick one, with two ways to use it. Order online sends you to the restaurant’s ordering site (a stand-in page here, since Trattoria Sole is not real). Redeem in store shows staff a countdown on your phone. Either one is the engagement signal, counted once.',
    takes: 'a few seconds'
  },
  {
    label: 'Dashboard',
    title: 'Watch your own visit land',
    copy: 'Your signup and whichever door you took appear on the owner dashboard, on top of six months of sample numbers. Signups, link clicks, in-store redemptions, the share of gifts used and Google reviews: the five things it reports for a restaurant with both doors, and nothing else.',
    takes: 'as long as you like'
  }
];

export type DemoStepNumber = 1 | 2 | 3 | 4;

/** How far a visitor has come: nothing yet, an offer of their own, or that offer used. */
export type DemoProgress = 'none' | 'offer' | 'used';

/**
 * The visitor's progress from their demo offer. Either door counts as used:
 * the demo restaurant has both, and the walkthrough asks for whichever the
 * visitor prefers.
 */
export function demoProgress(
  visitor: { clickedAt: Date | null; redeemedAt: Date | null } | null
): DemoProgress {
  if (!visitor) return 'none';
  return visitor.clickedAt || visitor.redeemedAt ? 'used' : 'offer';
}

/**
 * Steps finished at each point. Only the offer's existence and its use are
 * recorded, so four beats collapse onto three positions; `used` settles the
 * first three and the fourth never settles, since nothing marks the dashboard
 * as read.
 */
export const STEPS_DONE: Record<DemoProgress, number> = { none: 0, offer: 1, used: 3 };
