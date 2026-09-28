/**
 * Spacing between provider calls. A run (a broadcast, a birthday) paces at 8/s,
 * under Resend's 10 requests/second per team. The hourly sequence goes far
 * slower on purpose: it shares that limit with the broadcast drain, and a 429
 * ends its email for the pass.
 *
 * Its own module, with no imports, so the test setup can swap the sleep
 * without loading the server graph. See docs/decisions.md, "Tests never sleep".
 */
export const RUN_GAP_MS = 125;
export const SEQUENCE_GAP_MS = 500;

/** Spaces provider calls: each send may start no sooner than `gapMs` after the last one started. */
export class Pacer {
  /** How a pacer waits. The test setup replaces it, so no spec sleeps for a real gap. */
  static sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  private nextSlot = Date.now();
  constructor(private readonly gapMs: number) {}

  /** The earliest the next send may start: what a deadline has to be checked against. */
  readyAt(): number {
    return Math.max(Date.now(), this.nextSlot);
  }

  /** Waits for this send's slot, counting the provider's own latency toward the gap. */
  async wait(): Promise<void> {
    const wait = this.nextSlot - Date.now();
    if (wait > 0) await Pacer.sleep(wait);
    this.nextSlot = Date.now() + this.gapMs;
  }
}
