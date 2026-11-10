import { defineEnvVars } from '@sveltejs/kit/env';

/**
 * The variables `$app/env/private` serves; `.env.example` explains each one.
 * Every one is optional and reads as '' when unset, as `$env/dynamic/private`
 * did: the code checks for a blank (`isEmailConfigured`, the cron and webhook
 * secrets) and `db/index.ts` throws on its own.
 */
const optional = { schema: (value: string | undefined) => value ?? '' };

export const variables = defineEnvVars({
  DATABASE_URL: optional,
  ORIGIN: optional,
  BETTER_AUTH_SECRET: optional,
  GOOGLE_PLACES_API_KEY: optional,
  RESEND_API_KEY: optional,
  EMAIL_FROM: optional,
  SEND_ONLY_TO: optional,
  LEAD_NOTIFY_EMAIL: optional,
  TWILIO_ACCOUNT_SID: optional,
  TWILIO_API_KEY_SID: optional,
  TWILIO_API_KEY_SECRET: optional,
  TWILIO_MESSAGING_SERVICE_SID: optional,
  TWILIO_FROM_NUMBER: optional,
  CRON_SECRET: optional,
  RESEND_WEBHOOK_SECRET: optional
});
