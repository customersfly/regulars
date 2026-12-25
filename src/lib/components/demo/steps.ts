import { DEMO_SLUG } from '#lib/demo.js';
import { offerPath, signupPath } from '#lib/guest-links.js';

/**
 * The walkthrough's four steps, written once: the hub's list, the stepper on every demo page
 * and the hub's resume button all read them. Their order is their number. Imports no component.
 */

export type StepKey = 'join' | 'welcome' | 'gift' | 'dashboard';

export interface DemoStep {
  key: StepKey;
  /** One word: the stepper has room for no more. */
  label: string;
  title: string;
  copy: string;
}

export const DEMO_STEPS: readonly DemoStep[] = [
  {
    key: 'join',
    label: 'Join',
    title: 'Scan the QR code and join',
    copy: 'The restaurant’s own signup page, the one a guest opens from the QR code on the table. Join, and the welcome goes out on the spot.',
  },
  {
    key: 'welcome',
    label: 'Welcome',
    title: 'Read the welcome',
    copy: 'The email and the text the signup sent, as they arrive, and the messages a real guest would get later.',
  },
  {
    key: 'gift',
    label: 'Gift',
    title: 'Open your gift and use it',
    copy: 'Pick one of two gifts, then use it: order online, or show it to staff in store.',
  },
  {
    key: 'dashboard',
    label: 'Results',
    title: 'See it on the owner’s dashboard',
    copy: 'Your signup and your tap land in the owner’s results, on top of months of sample history.',
  },
];

/** How far a visitor has come: nothing yet, joined with a gift waiting, or the gift used. */
export type DemoProgress = 'none' | 'joined' | 'used';

/** Either door counts: the demo restaurant has both. */
export function demoProgress(
  visitor: { clickedAt: Date | null; redeemedAt: Date | null } | null,
): DemoProgress {
  if (!visitor) return 'none';
  return visitor.clickedAt || visitor.redeemedAt ? 'used' : 'joined';
}

/** Steps behind the visitor. Nothing records the welcome as read, so using the gift settles it. */
export const STEPS_DONE: Record<DemoProgress, number> = { none: 0, joined: 1, used: 3 };

/** Where the hub sends a visitor back in. */
export function resumeStep(progress: DemoProgress): Exclude<StepKey, 'gift'> {
  return progress === 'used' ? 'dashboard' : progress === 'joined' ? 'welcome' : 'join';
}

/** Where a step lives. The gift needs the visitor's own link, so without one it has none. */
export function stepHref(key: StepKey, token: string | null): string | null {
  switch (key) {
    case 'join':
      return signupPath(DEMO_SLUG);
    case 'welcome':
      return '/demo/messages';
    case 'gift':
      return token ? offerPath(token) : null;
    case 'dashboard':
      return '/demo/dashboard';
  }
}

export const stepNumber = (key: StepKey): number => DEMO_STEPS.findIndex((s) => s.key === key) + 1;
