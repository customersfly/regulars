import { beforeEach, describe, expect, it } from 'vitest';
import { emailSpy, resetProviders, smsSpy } from '../../tests/support/providers';
import { Pass, UNIT } from './pass';

describe('a pass', () => {
  beforeEach(resetProviders);

  it('reserves a share for the stages behind, in units and in time', () => {
    const pass = new Pass({ units: 100, spanMs: 60_000 });
    const limit = pass.leaving(0.25);

    expect(limit.floor).toBe(25);
    expect(limit.until).toBe(pass.deadline - 15_000);
  });

  it('affords work only above the floor, and only before the limit’s clock', () => {
    const pass = new Pass({ units: 10, spanMs: 60_000 });
    const limit = pass.leaving(0.5);

    expect(pass.affords(limit, UNIT.sms)).toBe(true);
    pass.charge(4);
    // 6 left, floor 5: an email fits, a text does not.
    expect(pass.affords(limit, UNIT.email)).toBe(true);
    expect(pass.affords(limit, UNIT.sms)).toBe(false);
    expect(pass.affords(limit, UNIT.email, limit.until)).toBe(false);
  });

  it('is spent for a stage at its floor, whatever the clock says', () => {
    const pass = new Pass({ units: 10, spanMs: 60_000 });
    const limit = pass.leaving(0.5);
    pass.charge(5);
    expect(pass.spent(limit)).toBe(true);
    expect(pass.spent(pass.leaving(0))).toBe(false);
  });

  it('only ever learns more about its providers', () => {
    const pass = new Pass({ units: 10, spanMs: 60_000 });
    expect(pass.learned()).toBe(0);
    pass.smsExhausted.add('r1');
    pass.emailThrottled = true;
    expect(pass.learned()).toBe(2);
  });

  it('stops sending on a channel once it learns the channel is shut', () => {
    const pass = new Pass({ units: 10, spanMs: 60_000 });
    expect(pass.mails()).toBe(true);
    expect(pass.texts('r1')).toBe(true);

    pass.smsExhausted.add('r1');
    // One restaurant's day, not the pass's: the others still text.
    expect(pass.texts('r1')).toBe(false);
    expect(pass.texts('r2')).toBe(true);
    expect(pass.texts()).toBe(true);

    pass.emailThrottled = true;
    expect(pass.mails()).toBe(false);
  });

  it('sends nothing on a channel with no provider configured', async () => {
    (await emailSpy()).isEmailConfigured.mockReturnValue(false);
    (await smsSpy()).isSmsConfigured.mockReturnValue(false);
    const pass = new Pass({ units: 10, spanMs: 60_000 });
    expect(pass.mails()).toBe(false);
    expect(pass.texts()).toBe(false);
  });
});
