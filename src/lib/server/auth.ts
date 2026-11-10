import { ORIGIN, BETTER_AUTH_SECRET } from '$app/env/private';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin } from 'better-auth/plugins/admin';
import { adminAc, defaultAc } from 'better-auth/plugins/admin/access';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { APIError } from 'better-auth/api';
import { getRequestEvent } from '$app/server';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';
import { sendEmail } from '#lib/server/email/resend.js';
import { signInOtpEmail } from '#lib/server/email/templates/sign-in-otp.js';
import { logError } from './log';

/** Shared by the plugin, the email and the login page's countdown. */
export const OTP_EXPIRY_SECONDS = 600;

// Owner holds an empty grant, so every admin-plugin endpoint refuses it.
const ROLES = {
  admin: adminAc,
  owner: defaultAc.newRole({ user: [], session: [] })
};

/**
 * Every HTTP endpoint the email-OTP plugin registers. The login form reaches
 * these operations through `auth.api.*` behind its own rate limits; over HTTP
 * they would skip them. Re-check this list when upgrading better-auth.
 */
export const OTP_HTTP_PATHS = [
  '/email-otp/send-verification-otp',
  '/email-otp/check-verification-otp',
  '/email-otp/verify-email',
  '/email-otp/request-email-change',
  '/email-otp/change-email',
  '/email-otp/request-password-reset',
  '/email-otp/reset-password',
  '/forget-password/email-otp',
  '/sign-in/email-otp'
];

export const auth = betterAuth({
  baseURL: ORIGIN,
  secret: BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: 'pg' }),
  disabledPaths: OTP_HTTP_PATHS,
  plugins: [
    admin({ roles: ROLES, adminRoles: ['admin'], defaultRole: 'owner' }),
    emailOTP({
      // No self-signup: only provisioned accounts can sign in.
      disableSignUp: true,
      expiresIn: OTP_EXPIRY_SECONDS,
      // Never called: `sendSignInCode` creates the code and mails it itself.
      async sendVerificationOTP() {}
    }),
    sveltekitCookies(getRequestEvent) // must be the last plugin
  ]
});

/**
 * Emails a sign-in code to an address that has an account. It reports nothing:
 * an unknown address, a sent code and a failed send must all read the same to
 * the form, or it reveals which addresses are accounts. A failure is logged.
 */
export async function sendSignInCode(email: string): Promise<void> {
  const [account] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  if (!account) return;

  try {
    const otp = await auth.api.createVerificationOTP({ body: { email, type: 'sign-in' } });
    const sent = await sendEmail(
      email,
      signInOtpEmail({ otp, expiresMinutes: OTP_EXPIRY_SECONDS / 60 })
    );
    if (!sent.ok) logError('auth: sign-in OTP email failed', sent.error);
  } catch (e) {
    logError('auth: creating sign-in code failed', e);
  }
}

export type SessionUser = typeof auth.$Infer.Session.user;

/** `admin` is CustomersFly; owners reach restaurants through `restaurant_member`. */
export function isAdmin(user: { role?: string | null } | undefined): boolean {
  return user?.role === 'admin';
}

/** Better Auth's machine-readable reason for a failure, e.g. 'INVALID_OTP'. */
export function apiErrorCode(e: unknown): string | undefined {
  if (!(e instanceof APIError)) return undefined;
  return (e.body as { code?: string } | undefined)?.code;
}
