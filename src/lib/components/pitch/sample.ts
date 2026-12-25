import { offerUrl, SAMPLE_OFFER_TOKEN } from '#lib/guest-links.js';

/**
 * The sample restaurant the deck is told through: its offer, its welcome text (the landing page
 * and the handbook show it too) and the places its codes go. Made up, so no figure or traffic count here is a claim about a real place.
 */

export const SAMPLE = {
  name: 'Trattoria Sole',
  offer: 'Buy one pizza, get one free',
};

/**
 * A welcome text in the order the real one is assembled (name, gift, code, link, STOP notice)
 * and at real length. Plain ASCII, so its length is its GSM-7 character count.
 */
export const SAMPLE_WELCOME_SMS = `${SAMPLE.name} VIP: Free tiramisu on your next order. Code: TIRAMISU ${offerUrl('https://example.com', SAMPLE_OFFER_TOKEN)} Reply STOP to opt out`;

export type PlacementGroup = 'yours' | 'neighbours' | 'institutions';

export interface Placement {
  group: PlacementGroup;
  place: string;
  audience: string;
  /** The short line printed above the offer on the restaurant's own pieces. */
  hook?: string;
  /** What a piece placed elsewhere says. */
  wording?: string;
}

const SCAN = 'Scan the code.';
const offer = SAMPLE.offer.toLowerCase();

/** Ranked by how many eyes pass each spot, the most first. */
export const PLACEMENTS: Placement[] = [
  {
    group: 'yours',
    place: 'Front window, at eye level',
    audience: 'Everyone who walks or waits outside',
    hook: 'First time here?',
  },
  {
    group: 'yours',
    place: 'Counter, by the register',
    audience: 'Takeout guests with two minutes to kill',
    hook: 'While you wait',
  },
  {
    group: 'yours',
    place: 'Delivery bag / box sticker',
    audience: 'Delivery guests who never see your counter',
    hook: 'Next one’s on us',
  },
  {
    group: 'yours',
    place: 'Catering tray card',
    audience: 'A room full of people who just ate your food',
    hook: 'Liked lunch?',
  },
  {
    group: 'yours',
    place: 'Table tent',
    audience: 'Guests already seated',
    hook: 'Before you leave',
  },
  {
    group: 'neighbours',
    place: 'The shop next door',
    audience: 'Neighbours with time on their hands',
    wording: `Your neighbour: ${offer}. ${SCAN}`,
  },
  {
    group: 'institutions',
    place: 'The nearest big employer',
    audience: 'Lunch and after-shift crowds',
    wording: `Staff offer: ${offer}. ${SCAN}`,
  },
  {
    group: 'institutions',
    place: 'The local school PTO',
    audience: 'Families on dine-out night',
    wording: `Pizza night: ${offer}. ${SCAN}`,
  },
];
