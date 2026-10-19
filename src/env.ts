import { defineEnvVars } from '@sveltejs/kit/env';

/**
 * Every variable is optional and an unset one reads as `''`, as
 * `$env/dynamic/private` did: the code checks for a blank (`isEmailConfigured`,
 * the cron and webhook secrets), and `db/index.ts` throws on its own.
 * `.env.example` is where each one is explained at length.
 */
const optional = (description: string) => ({
  description,
  schema: (value: string | undefined) => value ?? ''
});

export const variables = defineEnvVars({
  DATABASE_URL: optional('Postgres connection string. Also used by the Drizzle scripts.'),
  ORIGIN: optional('Better Auth base URL for this environment, e.g. http://localhost:5173.'),
  BETTER_AUTH_SECRET: optional('High-entropy auth secret, at least 32 characters in production.'),
  GOOGLE_PLACES_API_KEY: optional(
    'Places lookup and scheduled review snapshots. Blank disables lookup and refresh.'
  ),
  RESEND_API_KEY: optional('Resend API key. Blank disables email.'),
  EMAIL_FROM: optional(
    'Sender address on a Resend-verified domain; the display name is per message.'
  ),
  LEAD_NOTIFY_EMAIL: optional(
    'Comma-separated internal recipients for leads, contact messages and job alerts. Blank disables them.'
  ),
  TWILIO_ACCOUNT_SID: optional(
    'Twilio AC... account SID. Blank (with the other Twilio values) disables SMS.'
  ),
  TWILIO_API_KEY_SID: optional('Twilio API key SID.'),
  TWILIO_API_KEY_SECRET: optional('Twilio API key secret.'),
  TWILIO_MESSAGING_SERVICE_SID: optional(
    'Twilio MG... messaging service: the verified sender and STOP/HELP handling.'
  ),
  TWILIO_FROM_NUMBER: optional('Bare sender number, used only when there is no messaging service.'),
  CRON_SECRET: optional(
    'Shared with the cron Worker for /api/cron/*. Blank makes those endpoints return 503.'
  ),
  RESEND_WEBHOOK_SECRET: optional(
    'Resend webhook signing secret (whsec_...) for /api/resend. Blank rejects events with 401.'
  )
});
