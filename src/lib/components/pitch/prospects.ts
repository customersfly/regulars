/**
 * Prospect profiles for the pitch deck (`/pitch?for=<slug>`).
 *
 * Static and client-safe on purpose: the deck is a sales instrument shown in
 * person or by link, a profile is a handful of public business facts about the
 * prospect's street, and a database row would buy nothing but a form. Nothing
 * here may be private — no contact details, no figures the prospect shared
 * with us — because the page is reachable by anyone who has the link.
 *
 * `?for=` is matched as an exact slug. Anything else keeps the original
 * behaviour — the value is shown verbatim in the title slide's "Prepared for"
 * badge — so `?for=Lisa's` still works as a name and never silently becomes a
 * different restaurant's profile.
 */

export interface BlockEntry {
  name: string;
  /** Google star average. */
  rating: number;
  /** Google review count. */
  reviews: number;
  /** The prospect's own row, highlighted in the chart. Exactly one per block. */
  you?: boolean;
}

export type PlacementGroup = 'yours' | 'neighbours' | 'institutions';

export interface Placement {
  /** 1 = the most eyes; unique and ascending within a list. */
  tier: number;
  /** Where it sits — the prospect's own property, a neighbour, or an institution. */
  group: PlacementGroup;
  place: string;
  /**
   * Who passes it and how often. Absent on the generic list, which names no
   * street — a number here is a claim about a real place.
   */
  traffic?: string;
  audience: string;
  /** What the printed piece says. */
  wording: string;
  /**
   * The short line printed above the offer on the piece itself ("Waiting for
   * the 73?"). Only the prospect's own placements get printed, so only they
   * carry one.
   */
  hook?: string;
}

export interface Offer {
  headline: string;
  sub: string;
}

export interface Prospect {
  /** The `?for=` key: lowercase, `[a-z0-9-]`. */
  slug: string;
  /**
   * The provisioned restaurant's slug — `/{restaurantSlug}/vip` is the signup
   * page the pieces' QR codes point at, so the deck's examples scan for real.
   * Not the `?for=` key: that names a profile, this names a restaurant.
   */
  restaurantSlug: string;
  name: string;
  /** Fits on a box sticker. */
  shortName: string;
  town: string;
  offer: Offer;
  /** Google ratings and counts for the prospect and its nearest competitors. */
  block?: BlockEntry[];
  blockNote?: string;
  placements?: Placement[];
}

export const DEFAULT_OFFER: Offer = {
  headline: 'Buy one pizza, get one free',
  sub: 'Scan, tell us where to send it, and it is yours next visit.'
};

/**
 * What the pieces and placements slides say when nobody is named. The fictional
 * demo restaurant rather than "your restaurant", so the generic deck is one
 * consistent restaurant from the guest slide through to the pieces.
 */
export const GENERIC: Pick<Prospect, 'name' | 'shortName' | 'offer' | 'restaurantSlug'> = {
  name: 'Trattoria Sole',
  shortName: 'Trattoria Sole',
  // DEMO_SLUG in $lib/server/demo.ts, which a client module cannot import. The
  // generic deck's codes open the live demo's signup page.
  restaurantSlug: 'trattoria-sole',
  offer: DEFAULT_OFFER
};

const SCAN = 'Scan the code.';

/** The generic placements carry no traffic figures: they name no street. */
export const GENERIC_PLACEMENTS: Placement[] = [
  {
    tier: 1,
    group: 'yours',
    place: 'Front window, at eye level',
    audience: 'Everyone who walks or waits outside',
    wording: `First time here? ${DEFAULT_OFFER.headline}. ${SCAN}`,
    hook: 'First time here?'
  },
  {
    tier: 2,
    group: 'yours',
    place: 'Counter, by the register',
    audience: 'Takeout guests with two minutes to kill',
    wording: `While you wait: ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`,
    hook: 'While you wait'
  },
  {
    tier: 3,
    group: 'yours',
    place: 'Delivery bag / box sticker',
    audience: 'Delivery guests who never see your counter',
    wording: `Next one's on us — ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`,
    hook: "Next one's on us"
  },
  {
    tier: 4,
    group: 'yours',
    place: 'Catering tray card',
    audience: 'A room full of people who just ate your food',
    wording: `Liked lunch? ${DEFAULT_OFFER.headline}. ${SCAN}`,
    hook: 'Liked lunch?'
  },
  {
    tier: 5,
    group: 'yours',
    place: 'Table tent',
    audience: 'Guests already seated',
    wording: `Before you leave: ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`,
    hook: 'Before you leave'
  },
  {
    tier: 6,
    group: 'neighbours',
    place: 'The shop next door',
    audience: 'Neighbours with time on their hands',
    wording: `Your neighbour: ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`
  },
  {
    tier: 7,
    group: 'institutions',
    place: 'The nearest big employer',
    audience: 'Lunch and after-shift crowds',
    wording: `Staff offer: ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`
  },
  {
    tier: 8,
    group: 'institutions',
    place: 'The local school PTO',
    audience: 'Families on dine-out night',
    wording: `Pizza night: ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`
  }
];

/**
 * Lisa's Family Pizzeria, 368 Trapelo Rd, Belmont MA — Waverley Square.
 *
 * Block figures are Google Maps ratings and review counts for Trapelo Rd, read
 * August 2026. Traffic figures: MBTA route 73 is a Key Bus Route with a stop
 * (2133, "Trapelo Rd @ Waverley St") at the storefront, running every 15 min
 * or better since December 2025; its 6,424 weekday riders is the last
 * published route-wide count and is pre-COVID, which the copy says. Trapelo Rd
 * processes 2,500+ vehicles per peak hour at Lexington St (CTPS subarea
 * study). McLean Hospital: 1,900+ full-time staff, cafeteria open weekdays
 * until 3:30 PM. Butler Elementary: 321 students. Laundarama (354 Trapelo) is
 * the neighbouring storefront, open 5 AM to midnight.
 */
const LISAS: Prospect = {
  slug: 'lisas',
  restaurantSlug: 'lisa-s-family-pizzeria',
  name: "Lisa's Family Pizzeria",
  shortName: "Lisa's",
  town: 'Belmont, MA',
  offer: DEFAULT_OFFER,
  block: [
    { name: 'Belmont Pizza', rating: 4.5, reviews: 373 },
    { name: "Theo's Pizza", rating: 4.3, reviews: 229 },
    { name: "Lisa's Family Pizzeria", rating: 4.4, reviews: 204, you: true },
    { name: "Domino's", rating: 4.0, reviews: 155 }
  ],
  blockNote:
    'Di Fara Pizza by Wonder opened at 493 Trapelo in February 2026. Your Yelp listing is 3.3★ and unclaimed.',
  placements: [
    {
      tier: 1,
      group: 'yours',
      place: 'Front window, facing bus stop 2133',
      traffic:
        'Route 73 stops at the door every 15 minutes — about 6,400 riders a weekday before COVID. Trapelo Rd carries 2,500+ vehicles an hour at peak, queuing at the Lexington St light.',
      audience: 'Commuters waiting at the stop; drivers stopped at the light',
      wording: `Waiting for the 73? ${DEFAULT_OFFER.headline}. ${SCAN}`,
      hook: 'Waiting for the 73?'
    },
    {
      tier: 2,
      group: 'yours',
      place: 'Counter, by the register',
      traffic: 'Every pickup and walk-in',
      audience: 'Takeout guests with two minutes to kill',
      wording: `While you wait: ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`,
      hook: 'While you wait'
    },
    {
      tier: 3,
      group: 'yours',
      place: 'Delivery bag / box sticker',
      traffic: 'Every delivery, including Slice, DoorDash and Grubhub orders',
      audience: 'Delivery guests who never see your counter',
      wording: `Next one's on us — ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`,
      hook: "Next one's on us"
    },
    {
      tier: 4,
      group: 'yours',
      place: 'Catering tray card',
      traffic: 'Office and McLean staff lunches',
      audience: 'A room full of people who just ate your food',
      wording: `Liked lunch? ${DEFAULT_OFFER.headline} at Lisa's. ${SCAN}`,
      hook: 'Liked lunch?'
    },
    {
      tier: 5,
      group: 'yours',
      place: 'Party room sign',
      traffic: 'Birthdays, teams, family parties',
      audience: 'Parents and guests who came for someone else',
      wording: `Bring the party home: ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`,
      hook: 'Bring the party home'
    },
    {
      tier: 6,
      group: 'neighbours',
      place: 'Laundarama, next door',
      traffic: 'Open 5 AM to midnight',
      audience: 'People with forty minutes and nothing to do',
      wording: `Wash on? Dinner's sorted. ${DEFAULT_OFFER.headline} next door. ${SCAN}`
    },
    {
      tier: 7,
      group: 'neighbours',
      place: 'Bus-loop shops, Waverley Square',
      traffic: 'Counter cards at the neighbouring shops',
      audience: 'Square regulars',
      wording: `Your neighbour on Trapelo: ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`
    },
    {
      tier: 8,
      group: 'neighbours',
      place: 'Star Market, 0.3 miles',
      traffic: 'Community board',
      audience: 'Weekly grocery shoppers',
      wording: `Skip cooking tonight. ${DEFAULT_OFFER.headline} at Lisa's. ${SCAN}`
    },
    {
      tier: 9,
      group: 'institutions',
      place: 'McLean Hospital',
      traffic: '1,900+ staff; the cafeteria closes at 3:30 PM',
      audience: 'Afternoon and evening shifts',
      wording: `Cafeteria closed at 3:30? We're open till 9. ${DEFAULT_OFFER.headline}. ${SCAN}`
    },
    {
      tier: 10,
      group: 'institutions',
      place: 'Butler Elementary PTO',
      traffic: '321 students',
      audience: 'Families on dine-out night',
      wording: `Butler families: ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`
    },
    {
      tier: 11,
      group: 'institutions',
      place: 'Town Field / Belmont Youth Baseball & Softball',
      traffic: 'Banner QR at the field',
      audience: 'Post-game families',
      wording: `Post-game pizza: buy one, get one free. ${SCAN}`
    },
    {
      tier: 12,
      group: 'institutions',
      place: 'Council on Aging',
      traffic: 'Senior programs',
      audience: 'Lunch and early-dinner regulars',
      wording: `Senior lunch: ${DEFAULT_OFFER.headline.toLowerCase()}. ${SCAN}`
    }
  ]
};

export const PROSPECTS: Record<string, Prospect> = {
  [LISAS.slug]: LISAS
};

/**
 * Exact slug match after trim + lowercase; anything else is null, which the
 * deck treats as "no profile" and the title slide shows verbatim.
 */
export function resolveProspect(raw: string | null | undefined): Prospect | null {
  if (!raw) return null;
  return PROSPECTS[raw.trim().toLowerCase()] ?? null;
}
