import { expect, it } from 'vitest';
import { STAGE_TIMING } from '#lib/stages.js';
import { clockHour } from '#lib/components/handbook/journey.js';
import { switchAudience } from './text-switch-audience.ts';

// What an owner is told before a text switch goes on: these are paid messages.

const live = { paused: false, active: true };

it('says a late invite waits for the morning and names the rewards it texts', () => {
  const { from, to } = STAGE_TIMING['referral-invite'].hours!;
  const said = switchAudience('referral', 'channels', 2, live);

  expect(said).toContain('2 texts are due now');
  expect(said).toContain('rewards not used yet');
  expect(said).toContain(`from ${clockHour(from)} to ${clockHour(to)} restaurant time`);
  // The hours are the invite's alone.
  expect(switchAudience('welcome', 'reminderChannels', 2, live)).toContain('next hourly run');
});

it('never says nobody is waiting while a pause or an off programme hides who is', () => {
  for (const column of ['channels', 'reminderChannels'] as const) {
    const said = switchAudience('referral', column, 0, { ...live, paused: true });
    expect(said).toContain('paused');
    expect(said).not.toContain('Nobody');
  }
  const off = switchAudience('referral', 'channels', 0, { ...live, active: false });
  expect(off).toContain('Refer a friend is off');
  expect(off).not.toContain('Nobody');
});
