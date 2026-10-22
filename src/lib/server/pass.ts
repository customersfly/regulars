import { notInArray } from 'drizzle-orm';
import { restaurant } from './db/schema';
import {
  countLeg,
  deliver,
  noSends,
  type Channel,
  type Leg,
  type LegOutcome,
  type SendCounts
} from './delivery';
import { Pacer, SEQUENCE_GAP_MS } from './pacer';
import { isEmailConfigured } from './email/resend';
import type { OpenChannels } from './sending';
import { isSmsConfigured } from './sms/twilio';
import { logError } from './log';

/**
 * One hourly run of the message sequence: the clock it must stop by, the pacer
 * every provider call waits on, and what it has learned about its providers.
 * The referral rewards and every stage work under the same pass, each leaving
 * the ones behind it a share of the clock, so none can take the whole run.
 */

/** What one part of the pass did. */
export interface StageSummary extends SendCounts {
  /** Rows selected, summed over pages; a row a page could not progress is counted again. */
  due: number;
  /** Legs claimed, each once. */
  claimed: number;
  /** Claimed, then settled without a send: an opt-out, an unusable number, a re-check. */
  skipped: number;
  /**
   * A provider refused on its own rate limit. `stopped` cannot report this: a
   * throttled pass stops selecting what that provider is owed, so the stage
   * finishes clean while those guests are still owed it.
   */
  throttled: boolean;
}

export const emptyStage = (): StageSummary => ({
  ...noSends(),
  due: 0,
  claimed: 0,
  skipped: 0,
  throttled: false
});

export class Pass {
  /** Wall clock at which the whole pass stops. */
  readonly deadline: number;
  private readonly span: number;
  readonly pacer = new Pacer(SEQUENCE_GAP_MS);

  /** Restaurants whose day of texts ran out this pass. */
  readonly smsExhausted = new Set<string>();
  /** Twilio declined on its own limits: no more texts this pass. */
  smsThrottled = false;
  /** Resend declined on our limits: no more email this pass. */
  emailThrottled = false;

  constructor(spanMs: number) {
    this.span = spanMs;
    this.deadline = Date.now() + spanMs;
  }

  /** When a stage must hand over, leaving `reserve` of the pass's clock to the stages behind it. */
  leaving(reserve: number): number {
    return this.deadline - Math.floor(this.span * reserve);
  }

  /** Whether a leg can still start before `until`: the pacer's next slot, not the clock, or it would start after the handover. */
  before(until: number): boolean {
    return this.pacer.readyAt() < until;
  }

  /** `owedOn`'s channels as this pass stands: a closed channel's rows would head every page. */
  open(): OpenChannels {
    return {
      email: !this.emailThrottled && isEmailConfigured(),
      // An empty list is `true` in drizzle, not an error.
      sms:
        !this.smsThrottled && isSmsConfigured() && notInArray(restaurant.id, [...this.smsExhausted])
    };
  }

  /** How much it has learned that narrows what is owed; it only ever grows. */
  learned(): number {
    return this.smsExhausted.size + Number(this.smsThrottled) + Number(this.emailThrottled);
  }

  /** Whether this pass still sends on `channel`, to this restaurant. */
  sendsOn(channel: Channel, restaurantId: string): boolean {
    if (channel === 'email') return !this.emailThrottled && isEmailConfigured();
    return !this.smsThrottled && isSmsConfigured() && !this.smsExhausted.has(restaurantId);
  }

  /**
   * Sends one leg for `summary`'s stage, unless its channel is shut. False only
   * when the stage's clock (`until`) has run out, so the caller hands over. A
   * throw is kept to this leg: it goes unclaimed and a later pass picks it up.
   */
  async send(
    summary: StageSummary,
    until: number,
    restaurantId: string,
    leg: Leg
  ): Promise<boolean> {
    // Before the budget, so an environment with no Twilio secrets cannot spend
    // a restaurant's daily texts proving it cannot text.
    if (!this.sendsOn(leg.channel, restaurantId)) {
      // Per stage as well as per pass, or a stage inheriting a throttle would finish looking untroubled.
      if (leg.channel === 'email' ? this.emailThrottled : this.smsThrottled)
        summary.throttled = true;
      return true;
    }
    if (!this.before(until)) return false;

    try {
      const outcome = await deliver({ ...leg, pacer: this.pacer });
      this.record(summary, leg.channel, restaurantId, outcome);
    } catch (e) {
      summary.errors++;
      logError('sequence: send failed', e);
    }
    return true;
  }

  /** Counts one leg into its stage, and learns what it says about the provider. */
  private record(
    summary: StageSummary,
    channel: Channel,
    restaurantId: string,
    outcome: LegOutcome
  ) {
    countLeg(summary, channel, outcome);
    switch (outcome.status) {
      case 'sent':
      case 'failed':
        summary.claimed++;
        return;
      case 'skipped':
        summary.claimed++;
        summary.skipped++;
        return;
      case 'unsent':
        // Claimed and given back, so the row stays owed; the pass stops asking.
        summary.claimed++;
        if (outcome.reason === 'throttled') {
          summary.throttled = true;
          if (channel === 'email') this.emailThrottled = true;
          else this.smsThrottled = true;
        }
        return;
      case 'no-budget':
        this.smsExhausted.add(restaurantId);
        return;
    }
  }
}
