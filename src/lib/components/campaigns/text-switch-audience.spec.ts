import { expect, it } from 'vitest';
import { STAGE_TIMING } from '#lib/stages.js';
import { clockHour } from '#lib/components/handbook/journey.js';
import { switchAudience } from './text-switch-audience.ts';

// What an owner is told before a text switch goes on: these are paid messages.

const live = { paused: false };

it('says a late invite waits for the morning and names the rewards it texts', () => {
  const { from, to } = STAGE_TIMING['referral-invite'].hours!;
  const said = switchAudience('referral', 'channels', 2, live);

  expect(said).toContain('2 texts are due now');
  expect(said).toContain('rewards not used yet');
  expect(said).toContain(`from ${clockHour(from)} to ${clockHour(to)} restaurant time`);
  // The hours are the invite's alone.
  expect(switchAudience('welcome', 'reminderChannels', 2, live)).toContain('next hourly run');
});

it('never says a paused restaurant has nobody waiting', () => {
  for (const column of ['channels', 'reminderChannels'] as const) {
    const said = switchAudience('referral', column, 0, { paused: true });
    expect(said).toContain('paused');
    expect(said).not.toContain('Nobody');
  }
});
