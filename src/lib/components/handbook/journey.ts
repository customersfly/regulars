/**
 * The guest journey the handbook draws: three doors into one signup, then every text in the
 * order it can arrive. The timings restate the follow-up stages' windows; change both together.
 * Shared with the browser: never imports `#lib/server`.
 */

export const SAMPLE_RESTAURANT = 'Trattoria Sole';
export const SAMPLE_REWARD = '$5 off $15';

/** The follow-up stages' windows, as the hourly job applies them. */
export const WINDOWS = {
	reminder: { fromDays: 4, toDays: 7 },
	referralInvite: { fromHours: 1, toHours: 24 },
	reviewRequest: { fromDays: 1, toDays: 3 }
} as const;

/** The restaurant-local hours a referral invite may go out in. */
export const INVITE_HOURS = { from: 9, to: 21 } as const;

/** The restaurant-local hour birthday offers start going out. */
export const BIRTHDAY_HOUR = 9;

/** A local hour as the figure says it: 9 is "9am", 21 is "9pm". */
export const clockHour = (hour: number) =>
	hour < 12 ? `${hour}am` : `${hour === 12 ? 12 : hour - 12}pm`;

/** A text as the templates assemble one: the restaurant's name, the parts, the STOP tail. */
const sms = (...parts: string[]) =>
	[`${SAMPLE_RESTAURANT}:`, ...parts, 'Reply STOP to opt out'].join(' ');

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
	/** Whether the text goes out by default. Absent on the pivot, which sends nothing. */
	text?: 'on' | 'off';
	/** The text as sent, links on this deployment's host. */
	sample?: (host: string) => string;
}

export const INTRO = `One guest at ${SAMPLE_RESTAURANT}, from the scan to the review request. Tiles without a door label apply to every guest.`;

export const DOORS: readonly JourneyDoor[] = [
	{
		key: 'restaurant',
		title: 'In-store QR',
		path: '/{slug}/vip',
		detail: 'Printed for the restaurant’s own tables and counter. The guest is direct.'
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
		title: 'A friend’s link',
		path: '/r/{code}',
		detail:
			'Shared by a guest who was invited to refer. Opens the signup with the code and beats a partner code.'
	}
];

export const MERGE =
	'All three doors open the same signup page. A friend’s link beats a partner code, an unknown key counts as direct, and attribution is written once, at the first signup.';

export const SIGNUP = {
	title: 'Signup and welcome',
	body: 'Name, email, phone, optional birthday and one consent. The welcome email and text go out in the same minute, inside the signup itself, with the offer link.',
	notes: [
		'A returning guest gets the welcome email again and no second text. One who unsubscribed gets a link to rejoin instead.',
		'A paused restaurant records the guest and sends nothing.'
	],
	sample: (host: string) =>
		sms('Free tiramisu on your next order.', `Code: TIRAMISU ${host}/go/K3xQ8vLm`)
};

const EVERY_DOOR = ['restaurant', 'partner', 'friend'] as const;

export const TIMELINE: readonly JourneyNode[] = [
	{
		key: 'reminder',
		title: 'Reminder',
		when: `${WINDOWS.reminder.fromDays}-${WINDOWS.reminder.toDays} d`,
		clock: 'after the gift goes out',
		condition:
			'Only while the gift is unused: no click and no redemption. Follows welcome, birthday and referral-reward gifts alike. Once the gift is used this never sends.',
		doors: EVERY_DOOR,
		text: 'off',
		sample: (host) =>
			sms(
				'Your gift is still waiting.',
				'Free tiramisu on your next order',
				`Code: TIRAMISU ${host}/go/K3xQ8vLm`
			)
	},
	{
		key: 'first-use',
		title: 'First use: the clock restarts here',
		when: 'Any day',
		clock: 'the visit',
		condition:
			'Online, the click that sends the guest to the ordering site, or the Call to order tap where the restaurant has a phone. In store, the tap in front of staff: a ten-minute staff screen with the gift, its code and a countdown (the gift itself never expires), then a dated “Enjoyed” stamp. First use is the earlier of the two. The two texts below are timed from it. The reminder above is not.',
		doors: EVERY_DOOR
	},
	{
		key: 'referral-invite',
		title: 'Referral invite',
		when: `${WINDOWS.referralInvite.fromHours}-${WINDOWS.referralInvite.fromHours + 1} h`,
		clock: 'after first use',
		condition: `From an hour after first use and within the day, which on the hourly job means one to two hours. Sent between ${clockHour(INVITE_HOURS.from)} and ${clockHour(INVITE_HOURS.to)} restaurant time; after a late dinner it waits for the morning. Only while Refer a friend is on (it starts off). Its window closes exactly where the review request’s opens, so no guest is owed both at once.`,
		doors: ['restaurant', 'friend'],
		text: 'on',
		sample: (host) =>
			sms(
				`Share your link. When a friend uses their welcome gift, you get ${SAMPLE_REWARD}:`,
				`${host}/r/K3XQ8V`
			)
	},
	{
		key: 'review-request',
		title: 'Google review request',
		when: `${WINDOWS.reviewRequest.fromDays}-${WINDOWS.reviewRequest.toDays} d`,
		clock: 'after first use',
		condition:
			'Welcome gifts only, every door alike. Needs a Google review link on the restaurant; without one it is skipped.',
		doors: EVERY_DOOR,
		text: 'on',
		sample: (host) =>
			sms('Thanks for coming in. Would you leave us a quick review?', `${host}/review/K3xQ8vLm`)
	},
	{
		key: 'referral-reward',
		title: 'Referral reward',
		when: 'Later',
		clock: 'a friend’s first use',
		condition:
			'When a friend who came through this guest’s link first uses their welcome gift (a click for online restaurants, a redemption in store, either for both), this guest is issued the reward on the next hourly pass. Once per friend, up to the cap on the Campaigns page (five by default), for uses up to thirty days back. The reward gift gets the reminder afterwards and nothing else.',
		doors: EVERY_DOOR,
		text: 'on',
		sample: (host) =>
			sms(
				'Alex used their gift. Your thank-you:',
				SAMPLE_REWARD,
				`Code: THANKS5 ${host}/go/M8pR2wQn`
			)
	}
];

/** Said on the reward tile: the friend is this same figure, read again from the top. */
export const LOOP = 'That friend came in through the third door at the top of this figure.';

/** The birthday text, a side branch: its own clock and no place in the sequence. */
export const BIRTHDAY = {
	title: 'Birthday',
	when: clockHour(BIRTHDAY_HOUR),
	clock: 'every birthday',
	condition: `From ${clockHour(BIRTHDAY_HOUR)} restaurant time on the birthday, once a year, only when a birthday was given at signup. A missed day is not carried over. Owners can switch it off.`,
	text: 'on' as const,
	sample: (host: string) =>
		sms('Happy birthday, Nadia.', 'A free dessert on us', `Code: BDAY ${host}/go/P4kL9sTw`)
};
