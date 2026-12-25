import { defineEnvVars } from '@sveltejs/kit/env';
import * as v from 'valibot';

/**
 * Every variable the app reads, served by `$app/env/private`. `.env.example` explains each.
 * All are optional and read as '' when unset, so a build and the test suite need no secrets;
 * the code that needs one checks for a blank and says what is missing.
 */
const optional = (description: string) => ({ description, schema: v.optional(v.string(), '') });

export const variables = defineEnvVars({
  DATABASE_URL: optional('Postgres connection string. Blank in dev runs on a local PGlite file.'),
  ORIGIN: optional('Public origin of this deployment, e.g. https://regulars.example.com.'),
  BETTER_AUTH_SECRET: optional('Session signing secret, at least 32 random characters.'),

  RESEND_API_KEY: optional(
    'Resend API key. Blank prints email to the terminal in dev, sends none deployed.',
  ),
  EMAIL_FROM: optional('Sending address on a Resend-verified domain.'),
  SEND_ONLY_TO: optional('Domains or addresses email may go to, comma-separated. Blank is all.'),
  RESEND_WEBHOOK_SECRET: optional('Signing secret (whsec_...) for the Resend webhook.'),
  LEAD_NOTIFY_EMAIL: optional('Where contact messages and demo leads are sent, comma-separated.'),

  TWILIO_ACCOUNT_SID: optional('Twilio account SID (AC...).'),
  TWILIO_API_KEY_SID: optional('Twilio API key SID (SK...).'),
  TWILIO_API_KEY_SECRET: optional('Twilio API key secret.'),
  TWILIO_MESSAGING_SERVICE_SID: optional('Twilio Messaging Service SID (MG...).'),
  SMS_COUNTRY_CODES: optional('Calling codes texts may go to, comma-separated. Blank is 1.'),

  GOOGLE_PLACES_API_KEY: optional('Google Places key for place search and review counts.'),

  JOBS_SECRET: optional('Bearer secret the jobs Worker sends to /api/jobs/*.'),
  SENDS_PER_REQUEST: optional('Provider calls one request may make. Blank is 40 (Workers Free).'),
});
