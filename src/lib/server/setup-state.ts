import { redeemsOnline, modeOf } from '$lib/redemption';

/**
 * What is still missing from a restaurant's setup. No `pausedAt` check (a state
 * the admin chose) and no "missing welcome campaign" check: the create route
 * deletes the restaurant if `provisionAutomations` throws, and
 * `repairAutomations` restores a welcome left with every offer retired.
 */

export type SetupCheckKey = 'ordering-url' | 'address' | 'review-link' | 'contact-email' | 'owner';

export interface SetupCheck {
  key: SetupCheckKey;
  /** The check named as the gap: a chip, and the checklist's missing lines. */
  label: string;
  /** The check named as the thing, for surfaces that list settled checks under a tick. */
  have: string;
  /** What silently stops working, for the detail page. */
  consequence: string;
}

export interface SetupInput {
  isDemo: boolean;
  /** The column as stored; an unparseable value is treated as online, the strict reading. */
  redemption: string;
  orderingUrl: string | null;
  address: string | null;
  googleReviewUrl: string | null;
  contactEmail: string | null;
  hasOwner: boolean;
}

/** Every check, with its copy, in the order they are shown. */
export const SETUP_CHECKS: readonly SetupCheck[] = [
  {
    key: 'ordering-url',
    have: 'Ordering site',
    label: 'No ordering site',
    consequence:
      'The online door of every offer link has nowhere to send guests. An online-only restaurant answers 404, and one with both doors shows only "Redeem in store". Welcome messages are still going out.'
  },
  {
    key: 'address',
    have: 'Postal address',
    label: 'No postal address',
    consequence:
      "Guest emails carry CustomersFly's address instead of the restaurant's. CAN-SPAM wants the advertiser's, and for a restaurant's offer that is the restaurant."
  },
  {
    key: 'review-link',
    have: 'Review link',
    label: 'No review link',
    consequence:
      'No review request will ever be sent. The sequence skips the stage silently: no failed row, nothing to retry.'
  },
  {
    key: 'contact-email',
    have: 'Reply-to address',
    label: 'No reply-to address',
    consequence:
      'A guest who replies to an offer reaches nobody. Our sending address does not receive mail.'
  },
  {
    key: 'owner',
    have: 'Owner invited',
    label: 'No owner invited',
    consequence: 'Nobody at the restaurant can see their results.'
  }
];

export type SetupState =
  { kind: 'demo' } | { kind: 'ready' } | { kind: 'gaps'; gaps: SetupCheck[] };

/**
 * The demo gets its own verdict: it deliberately has no owner and no address,
 * so neither "ready" nor a gap list would be true of it.
 */
export function setupGaps(input: SetupInput): SetupState {
  if (input.isDemo) return { kind: 'demo' };

  const missing: Record<SetupCheckKey, boolean> = {
    'ordering-url': redeemsOnline(modeOf(input.redemption)) && !input.orderingUrl,
    address: !input.address,
    'review-link': !input.googleReviewUrl,
    'contact-email': !input.contactEmail,
    owner: !input.hasOwner
  };

  const gaps = SETUP_CHECKS.filter((check) => missing[check.key]);
  return gaps.length === 0 ? { kind: 'ready' } : { kind: 'gaps', gaps };
}
