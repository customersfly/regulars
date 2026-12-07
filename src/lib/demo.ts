/** The demo restaurant's slug: its signup page is `/trattoria-sole/vip`. Made up, like the place. */
export const DEMO_SLUG = 'trattoria-sole';

/** How long a demo guest is kept: the purge, the cookie and the hub's copy all say this. */
export const DEMO_RETENTION_DAYS = 7;

/** The cookie a new demo signup keeps its offer token in, for the walkthrough. httpOnly. */
export const DEMO_OFFER_COOKIE = 'regulars_demo_offer';

/** As long as the guest it points at is kept. */
export const DEMO_OFFER_COOKIE_MAX_AGE = DEMO_RETENTION_DAYS * 86_400;
