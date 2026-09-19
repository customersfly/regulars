import { env } from '$env/dynamic/private';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin } from 'better-auth/plugins/admin';
import { adminAc, defaultAc } from 'better-auth/plugins/admin/access';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { APIError } from 'better-auth/api';
import { getRequestEvent } from '$app/server';
import { db } from '$lib/server/db';
import { sendEmail } from '$lib/server/email/resend';
import { signInOtpEmail } from '$lib/server/email/templates/sign-in-otp';

// Exported so the plugin, the email and the login page's countdown all state
// the same number; the page must never write "10" of its own.
export const OTP_EXPIRY_SECONDS = 600;

// Owner holds an empty grant, so every admin-plugin endpoint refuses it; an
// owner's abilities are the scoping rules in hooks.server.ts.
const ROLES = {
  admin: adminAc,
  owner: defaultAc.newRole({ user: [], session: [] })
};

// Better Auth discards whatever `sendVerificationOTP` does and answers
// `{ success: true }` either way, so a failed send travels out of band, keyed
// on the request.
const otpEmailFailures = new WeakMap<Request, string>();

function currentRequest(): Request | undefined {
  try {
    return getRequestEvent().request;
  } catch {
    return undefined;
  }
}

/** Reads and clears the failure recorded for the request being handled. */
function takeOtpEmailFailure(): string | undefined {
  const request = currentRequest();
  if (!request) return undefined;
  const error = otpEmailFailures.get(request);
  otpEmailFailures.delete(request);
  return error;
}

/**
 * Every HTTP endpoint the email-OTP plugin registers. The app reaches these
 * operations through `auth.api.*` in form actions, behind its own rate limits;
 * over HTTP they would skip those limits. `disabledPaths` applies to the HTTP
 * router only. Re-check this list when upgrading better-auth.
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
  baseURL: env.ORIGIN,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: 'pg' }),
  disabledPaths: OTP_HTTP_PATHS,
  // No passwords at all. No `additionalFields` for the restaurant either: which
  // restaurants an account reaches lives in `restaurant_member`.
  plugins: [
    admin({ roles: ROLES, adminRoles: ['admin'], defaultRole: 'owner' }),
    emailOTP({
      // No self-signup: an OTP for an unknown email sends nothing and returns
      // success anyway, so the login page cannot enumerate accounts.
      disableSignUp: true,
      // Do NOT set `advanced.backgroundTasks.handler`: Better Auth only awaits
      // the callback below when no handler is configured, and sendSignInCode
      // would then report success for every failed email.
      expiresIn: OTP_EXPIRY_SECONDS,
      async sendVerificationOTP({ otp, email, type }) {
        // Email verification and password reset would mint a credential account.
        if (type !== 'sign-in') return;
        // Awaiting the send leaks timing (unknown emails return sooner); accepted.
        const result = await sendEmail(
          email,
          signInOtpEmail({ otp, expiresMinutes: OTP_EXPIRY_SECONDS / 60 })
        );
        if (result.ok) return;
        // Throwing here would vanish; see otpEmailFailures.
        const request = currentRequest();
        if (request) otpEmailFailures.set(request, result.error ?? 'Unknown error');
        console.error(`auth: sign-in OTP email failed: ${result.error}`);
      }
    }),
    sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
  ]
});

/**
 * Emails a sign-in code, reporting whether it actually went out. An unknown
 * email counts as sent: the caller must not be able to tell it from a real send.
 */
export async function sendSignInCode(email: string): Promise<boolean> {
  try {
    await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
  } catch (e) {
    console.error(`auth: sending sign-in code failed: ${e instanceof Error ? e.message : e}`);
    return false;
  }
  return !takeOtpEmailFailure();
}

export type SessionUser = typeof auth.$Infer.Session.user;
export type Session = typeof auth.$Infer.Session.session;

/** Roles in this app. `admin` is CustomersFly; owners hold restaurants. */
export type Role = 'admin' | 'owner';

export function isAdmin(user: { role?: string | null } | undefined): boolean {
  return user?.role === 'admin';
}

/** Better Auth's machine-readable reason for a failure, e.g. 'INVALID_OTP'. */
export function apiErrorCode(e: unknown): string | undefined {
  if (!(e instanceof APIError)) return undefined;
  return (e.body as { code?: string } | undefined)?.code;
}
