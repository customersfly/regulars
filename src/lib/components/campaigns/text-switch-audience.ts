import { clockHour } from '#lib/components/handbook/journey.js';
import { countOf } from '#lib/format.js';
import { STAGE_TIMING } from '#lib/stages.js';

type Column = 'channels' | 'reminderChannels' | 'reviewChannels';

/** The text switch's confirmation, in words: who turning `column` on would text, given the count. */
export function switchAudience(
  type: string,
  column: Column,
  n: number,
  { paused, active }: { paused: boolean; active: boolean },
): string {
  if (column === 'channels' && type === 'welcome') {
    return 'Nobody already on your list is texted by this. The welcome text goes out as guests join, to those who agree to texts.';
  }
  if (column === 'channels' && type === 'birthday') {
    return 'Nobody is texted at once. From now on, guests who agreed to texts also get a text on their birthday.';
  }
  const window = {
    channels: 'the invite window',
    reminderChannels: 'the reminder window',
    reviewChannels: 'the review request window',
  }[column];
  // The count is 0 through a pause whoever is waiting, so it says nothing about them.
  if (paused) {
    const waiting =
      column === 'channels' ? `${window}, and those with a reward not used yet,` : window;
    return `Your restaurant is paused, so nothing goes out at once. When the pause is lifted, guests still inside ${waiting} are texted too.`;
  }
  // So it is while the programme is off, which holds back its invites and rewards alone.
  if (column === 'channels' && !active) {
    return `Refer a friend is off, so nothing goes out at once. When you switch it on, guests inside ${window}, and those with a reward not used yet, are texted too.`;
  }
  if (column !== 'channels') {
    return n === 0
      ? `Nobody is inside ${window} right now, so nothing goes out at once.`
      : `${countOf(n, 'guest')} ${n === 1 ? 'is' : 'are'} inside ${window} now and would be texted on the next hourly run, not only guests from here on.`;
  }
  const later = 'Each reward a guest earns from now on goes by text too.';
  if (n === 0) {
    return `Nobody is inside ${window} right now and no reward is waiting, so nothing goes out at once. ${later}`;
  }
  return `${countOf(n, 'text')} ${n === 1 ? 'is' : 'are'} due now: invites to guests inside ${window}, and rewards not used yet. Rewards go out on the next hourly run. Invites go out ${inviteHours()}, so a late one waits for the morning. ${later}`;
}

function inviteHours(): string {
  const { hours } = STAGE_TIMING['referral-invite'];
  return hours
    ? `from ${clockHour(hours.from)} to ${clockHour(hours.to)} restaurant time`
    : 'at any hour';
}
