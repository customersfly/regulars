import { STOP_NOTICE } from '#lib/sms.js';

/**
 * The guest journey the handbook draws: three doors into one signup, then
 * every text in the order it can arrive. Copy and timings live here, apart
 * from the markup, so `sections.spec.ts` can hold the timings equal to
 * `STAGES`. Framework-free and
 * never imports `#lib/server`: the figure renders in the browser.
 */

export const SAMPLE_RESTAURANT = 'Trattoria Sole';
export const SAMPLE_REWARD = '$5 off $15';

/** The stages' windows, as `stages.ts` has them; the spec holds the two equal. */
export const WINDOWS = {
  reminder: { fromDays: 4, toDays: 7 },
  'referral-invite': { fromHours: 1, toHours: 24 },
  'review-request': { fromDays: 1, toDays: 3 }
} as const;

/** The restaurant's local hours a referral invite may go out in, as `stages.ts` has them. */
export const INVITE_HOURS = { from: 9, to: 21 } as const;

/** A local hour as the figure says it: 9 is "9am", 21 is "9pm". */
export const clockHour = (hour: number) =>
  hour < 12 ? `${hour}am` : `${hour === 12 ? 12 : hour - 12}pm`;

/** A text as the templates assemble one: the restaurant's name, the parts, STOP. */
const sms = (...parts: string[]) => [`${SAMPLE_RESTAURANT}:`, ...parts, STOP_NOTICE].join(' ');

export interface JourneyDoor {
  key: 'restaurant' | 'partner' | 'friend';
  title: string;
  /** The link the door opens, with its placeholders. */
  path: string;
  detail: string;
}

export interface JourneyNode {
  key: 'reminder' | 'first-use' | 'referral-invite' | 'review-request' | 'referral-reward';
  title: string;
  /** The rail figure: how long after its clock. */
  when: string;
  /** The clock the figure counts from. */
  clock: string;
  condition: string;
  /** The doors the node reaches. Only the invite names fewer than all three. */
  doors: readonly JourneyDoor['key'][];
  /** The channels a message goes out on. Absent on the pivot, which sends nothing. */
  channels?: { text: 'on' | 'off' };
  /** The text as sent, in the template's order. */
  sample?: string;
}

export const INTRO = `One guest at ${SAMPLE_RESTAURANT}, from the scan to the review request. Tiles without a door label apply to every guest.`;

export const DOORS: readonly JourneyDoor[] = [
  {
    key: 'restaurant',
    title: 'In-store QR',
    path: '/{slug}/vip',
    detail: "Printed for the restaurant's own tables and counter. The guest is direct."
  },
  {
    key: 'partner',
    title: 'Partner QR',
    path: '/{slug}/vip?via={key}',
    detail:
      'Printed for a partner location. The guest is credited to that partner. An unknown key counts as direct.'
  },
  {
    key: 'friend',
    title: "A friend's link",
    path: '/r/{code}',
    detail:
      'Shared by a guest who was invited to refer. Opens the signup with the code and beats a partner code.'
  }
];

export const MERGE =
  "All three doors open the same signup page. A friend's link beats a partner code, an unknown key counts as direct, and attribution is written once, at the first signup.";

export const SIGNUP = {
  title: 'Signup and welcome',
  body: 'Name, email, phone, optional birthday and one consent. The welcome email and text go out in the same minute, inside the signup itself, with the offer link.',
  notes: [
    'A returning guest gets the welcome email again and no second text. One who unsubscribed gets a link to rejoin instead.',
    'A paused restaurant records the guest and sends nothing.'
  ],
  channels: { text: 'on' }
} as const;

const EVERY_DOOR = ['restaurant', 'partner', 'friend'] as const;

export const TIMELINE: readonly JourneyNode[] = [
  {
    key: 'reminder',
    title: 'Reminder',
    when: `${WINDOWS.reminder.fromDays}-${WINDOWS.reminder.toDays} d`,
    clock: 'after signup',
    condition:
      'Only while the gift is unused: no click and no redemption. Follows welcome, birthday and referral-reward gifts alike. Once the gift is used this never sends.',
    doors: EVERY_DOOR,
    channels: { text: 'off' },
    sample: sms(
      'Your gift is still waiting.',
      'Free tiramisu on your next order',
      'Code: TIRAMISU customersfly.com/go/K3xQ8vLm'
    )
  },
  {
    key: 'first-use',
    title: 'First use: the clock restarts here',
    when: 'Any day',
    clock: 'the visit',
    condition:
      'Online, the click that sends the guest to the ordering site, or the Call to order tap where the restaurant has a phone. In store, the tap in front of staff: a ten-minute staff screen with the gift, its code and a countdown (the gift itself never expires), then a dated “Enjoyed” stamp, the review link and, for guests who did not come through a partner, a Refer a friend button. First use is the earlier of the two. The two texts below are timed from it. The reminder above is not.',
    doors: EVERY_DOOR
  },
  {
    key: 'referral-invite',
    title: 'Referral invite',
    when: `${WINDOWS['referral-invite'].fromHours}-${WINDOWS['referral-invite'].fromHours + 1} h`,
    clock: 'after first use',
    condition: `From an hour after first use and within the day, which on the hourly job means one to two hours. Sent between ${clockHour(INVITE_HOURS.from)} and ${clockHour(INVITE_HOURS.to)} restaurant time; after a late dinner it waits for the morning rather than being dropped. Only while Refer a friend is on (it starts off) and names a reward. Its window closes exactly where the review request's opens, so no pass owes a guest both.`,
    doors: ['restaurant', 'friend'],
    channels: { text: 'on' },
    sample: sms(
      `Share your link. When a friend uses their welcome gift, you get ${SAMPLE_REWARD}:`,
      'customersfly.com/r/K3XQ8V'
    )
  },
  {
    key: 'review-request',
    title: 'Google review request',
    when: `${WINDOWS['review-request'].fromDays}-${WINDOWS['review-request'].toDays} d`,
    clock: 'after first use',
    condition:
      'Welcome gifts only, every door alike. Needs a Google review link on the restaurant; without one it is skipped. The short link forwards to Google.',
    doors: EVERY_DOOR,
    channels: { text: 'on' },
    sample: sms(
      'Thanks for coming in! Would you leave us a quick review?',
      'customersfly.com/review/K3xQ8vLm'
    )
  },
  {
    key: 'referral-reward',
    title: 'Referral reward',
    when: 'Later',
    clock: "a friend's first use",
    condition:
      "When a friend who came through this guest's link first uses their welcome gift (a click for online restaurants, a redemption in store, either for both), this guest is issued the reward on the next hourly pass. Once per friend, up to the limit on the Campaigns page (five by default), for visits up to thirty days back. The reward gift gets the reminder afterwards and nothing else.",
    doors: EVERY_DOOR,
    channels: { text: 'on' },
    sample: sms(
      'Alex used their gift. Your thank-you:',
      SAMPLE_REWARD,
      'Code: THANKS5 customersfly.com/go/M8pR2wQn'
    )
  }
];

/** Said on the reward tile: the friend is this same figure, read again from the top. */
export const LOOP = 'That friend came in through the third door at the top of this figure.';

/** The birthday text, a side branch: its own clock and no place in the sequence. */
export const BIRTHDAY = {
  title: 'Birthday',
  when: clockHour(9),
  clock: 'every birthday',
  condition:
    'From 9am restaurant time on the birthday, once a year, only when a birthday was given at signup. A missed day is not carried over. Owners can switch it off.',
  channels: { text: 'on' },
  sample: sms(
    'Happy birthday, Nadia!',
    'A free dessert on us',
    'Code: BDAY customersfly.com/go/P4kL9sTw'
  )
} as const;
