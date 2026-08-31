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
 * badge — so `?for=Corner%20Pizza` still works as a name typed on the spot and
 * never silently becomes a different restaurant's profile.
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
 * No profile ships today. The map is the extension point: add a `Prospect`
 * here and `/pitch?for=<slug>` picks it up — the title badge names them, the
 * placements and pieces slides speak about their street, and the `block` slide
 * appears if they carry competitor figures (see `deck.ts`).
 */
export const PROSPECTS: Record<string, Prospect> = {};

/**
 * Exact slug match after trim + lowercase; anything else is null, which the
 * deck treats as "no profile" and the title slide shows verbatim.
 */
export function resolveProspect(raw: string | null | undefined): Prospect | null {
  if (!raw) return null;
  return PROSPECTS[raw.trim().toLowerCase()] ?? null;
}
