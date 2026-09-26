/**
 * The worst cases every text is measured against. A text spends septets on its
 * links, so the specs also send from an origin longer than production's: a
 * text that fits `customersfly.com` proves nothing about a longer host.
 */
// The retired Pages preview host. Worker Preview hosts
// (`pr-<n>-customersfly.customersfly.workers.dev`) are eleven characters longer,
// and the birthday, reminder and referral-reward texts do not yet fit one
// segment there. Previews send no texts, so only the preview counts are off.
export const PREVIEW_ORIGIN = 'https://pr-142-customersfly-com.pages.dev';

export const LONG_NAME = 'The Extraordinarily Long Restaurant Name Company Limited';
export const LONG_OFFER =
  'A completely free three course dinner for two including a bottle of wine';
