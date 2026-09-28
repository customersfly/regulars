/**
 * Every handbook topic's heading, keyed by its anchor. The one place a topic is
 * named: `Topic` and `Step` print it as the heading and the contents list it,
 * so the two cannot drift. Plain data, with no component imports, so the
 * primitives can read it without a cycle through `sections.ts`.
 */
export const HANDBOOK_TOPICS = {
  // How it works
  'the-loop': 'The guest experience',
  'the-journey': 'From scan to review',
  'what-we-measure': 'What the results mean',
  'the-schedules': 'The three schedules',
  channels: 'Email and text',
  roles: 'Who can do what',
  // Onboarding
  'before-you-start': 'Before you start',
  create: 'Create the restaurant',
  'invite-owner': 'Invite the owner',
  'qr-and-card': 'Print the QR code',
  handover: 'Hand over',
  verify: 'Verify the setup',
  // What the owner sees
  'what-they-see': 'Results',
  'the-numbers': 'Rates and counts',
  'review-baseline': 'Review history',
  'owner-editable': 'Settings',
  'owner-campaigns': 'Campaigns',
  'owner-qr': 'Downloads and partners',
  // Running it
  'daily-check': 'Daily check',
  'failed-sends': 'Failed sends',
  'sms-reality': 'SMS delivery and budgets',
  'opt-outs': 'Opt-outs',
  pausing: 'Pausing a restaurant',
  broadcasts: 'One-time campaigns',
  'records-exports': 'Records and exports',
  leads: 'Demo leads and contact messages',
  'where-the-rest-lives': 'Developer references'
} as const;

export type HandbookTopicId = keyof typeof HANDBOOK_TOPICS;
