import { and, inArray, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { restaurant } from './db/schema';
import { isEmailConfigured } from './email/resend';
import type { Channel } from './ledger';
import { emailEligible, smsEligible } from './sending';
import { isSmsConfigured } from './sms/twilio';

/**
 * One hourly run of the message sequence: what it may still spend, when it
 * must stop, and what it has learned about its providers. Every stage and the
 * referral rewards spend from the same pass, in the same units, so none can
 * take the whole run. See docs/decisions.md, "The reminder window is three days
 * wide and every stage drains under a budget".
 */

/**
 * What each piece of work costs, in units shared by every stage. An email leg
 * is a claim, a call and a settle; a text adds two budget upserts. A reward's
 * run claim is one. A leg is charged after it runs; affordability is decided
 * on its worst case, or the budget is not a ceiling.
 */
export const UNIT = { email: 1, sms: 2, claim: 1 } as const;

/**
 * The spacing between the pass's provider calls. Far below Resend's 10 rps on
 * purpose: the sequence shares the account with the broadcast drain, and a 429
 * ends the pass's email.
 */
export const GAP_MS = 500;

/** Where one stage has to hand over, in both currencies. */
export interface StageLimit {
  /** Units this stage may not touch. */
  floor: number;
  /** Wall clock at which it must stop, whatever it has left to spend. */
  until: number;
}

export class Pass {
  /** Units left to spend. */
  units: number;
  /** Wall clock at which the whole run stops. */
  readonly deadline: number;
  private readonly start: number;
  private readonly span: number;

  /** Restaurants whose day of texts ran out this pass. */
  readonly smsExhausted = new Set<string>();
  /** Twilio declined on its own limits: no more texts this pass. */
  smsThrottled = false;
  /** Resend declined on our limits: no more email this pass. */
  emailThrottled = false;

  constructor(opts: { units: number; spanMs: number }) {
    this.start = opts.units;
    this.span = opts.spanMs;
    this.units = opts.units;
    this.deadline = Date.now() + opts.spanMs;
  }

  /**
   * A stage's limit that leaves `reserve` of the run, in both currencies, to
   * the stages behind it: reserving one is reserving neither, since an
   * email-only run spends the clock long before the budget.
   */
  leaving(reserve: number): StageLimit {
    return {
      floor: Math.floor(this.start * reserve),
      until: this.deadline - Math.floor(this.span * reserve)
    };
  }

  /** Whether `cost` fits above the limit's floor, before its clock runs out at `at`. */
  affords(limit: StageLimit, cost: number, at = Date.now()): boolean {
    return this.units - limit.floor >= cost && at < limit.until;
  }

  /** Whether a stage under this limit is out of room altogether. */
  spent(limit: StageLimit): boolean {
    return this.units <= limit.floor || Date.now() >= limit.until;
  }

  charge(units: number): void {
    this.units -= units;
  }

  /** Whether this pass may still send email: a provider to call, and not throttled. */
  mails(): boolean {
    return !this.emailThrottled && isEmailConfigured();
  }

  /** Whether this pass may still text, and text this restaurant when one is named. */
  texts(restaurantId?: string): boolean {
    if (this.smsThrottled || !isSmsConfigured()) return false;
    return restaurantId === undefined || !this.smsExhausted.has(restaurantId);
  }

  /** How much it has learned that narrows what is owed; it only ever grows. */
  learned(): number {
    return this.smsExhausted.size + Number(this.smsThrottled) + Number(this.emailThrottled);
  }
}

/**
 * Owed on some channel `knob` sends on that this pass can still send: the guest
 * is eligible there and `noRowOn` holds for it. "Some channel", not all: a guest
 * whose email went out is still owed their text. An arm this pass cannot send
 * (no provider, throttled, the restaurant's texts spent) is dropped, or its rows
 * win every page and hold it against everything behind them. Needs `customer`
 * and `restaurant` in scope.
 */
export function owedThisPass(pass: Pass, knob: SQL, noRowOn: (channel: Channel) => SQL): SQL {
  const exhausted = [...pass.smsExhausted];
  return (
    or(
      // 'sms' is a legal value of the column, so the email arm consults the knob too.
      pass.mails()
        ? and(inArray(knob, ['email', 'both']), emailEligible(), noRowOn('email'))
        : undefined,
      pass.texts()
        ? and(
            inArray(knob, ['sms', 'both']),
            smsEligible(),
            noRowOn('sms'),
            exhausted.length > 0 ? notInArray(restaurant.id, exhausted) : undefined
          )
        : undefined
    ) ??
    // No arm at all is nothing owed, not everything.
    sql`false`
  );
}

/**
 * A pass that knows nothing yet, for a count that must not be narrowed by what
 * a run has learned (an age-out count is about loss, not about work).
 */
export const freshPass = () => new Pass({ units: 0, spanMs: 0 });
