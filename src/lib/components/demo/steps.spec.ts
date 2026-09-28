import { describe, expect, it } from 'vitest';
import { demoProgress } from './steps';

describe('demoProgress', () => {
  it('counts either door as the offer used', () => {
    // The demo's own copy of the use rule: the demo restaurant has both doors.
    const at = new Date();
    const rows: [Parameters<typeof demoProgress>[0], ReturnType<typeof demoProgress>][] = [
      [null, 'none'],
      [{ clickedAt: null, redeemedAt: null }, 'offer'],
      [{ clickedAt: at, redeemedAt: null }, 'used'],
      [{ clickedAt: null, redeemedAt: at }, 'used']
    ];
    expect(rows.map(([visitor]) => demoProgress(visitor))).toEqual(rows.map((row) => row[1]));
  });
});
