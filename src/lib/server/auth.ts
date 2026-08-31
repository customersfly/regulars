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

// Sign-in code lifetime. Ten minutes rather than the plugin's five: the code is
// typed on a different device than the one that reads the email often enough
// that five is tight.
//
// Exported because three surfaces state it and none of them may guess: the
// plugin that enforces it, the email that promises it, and the login page,
// which counts it down beside the code entry. Its load carries the number over
// rather than writing "10" a fourth time.
export const OTP_EXPIRY_SECONDS = 600;

/**
 * The two roles, spelled out for the admin plugin. Only `admin` carries any
 * permissions: owner holds an empty grant, so every admin-plugin endpoint
 * (create user, set role, set password, revoke sessions, impersonate) refuses
 * it. An owner's actual abilities are scoping rules this app enforces — see
 * the guards in hooks.server.ts.
 *
 * Declaring them here also makes 'owner' a valid role value to the type
 * system; without a roles map only the built-in 'user' and 'admin' are.
 */
const ROLES = {
  admin: adminAc,
  owner: defaultAc.newRole({ user: [], session: [] })
};

/**
 * How a failed sign-in code email gets back to the login page.
 *
 * Better Auth generates the OTP itself and only hands it to the callback below,
 * then discards whatever that callback does: it runs through
 * `runInBackgroundOrAwait`, whose catch only logs, and the endpoint answers
 * `{ success: true }` either way. There is no return value to inspect and no
 * exception to catch, so the failure has to travel out of band.
 *
 * Keyed on the request rather than kept in `locals`: this concerns exactly one
 * action, and `App.Locals` is shared by every route in the app. A WeakMap needs
 * no cleanup — the entry dies with the request it belongs to.
 */
const otpEmailFailures = new WeakMap<Request, string>();

function currentRequest(): Request | undefined {
  try {
    return getRequestEvent().request;
  } catch {
    // Outside a request context, which this flow never is.
    return undefined;
  }
}

/**
 * Reads and clears the failure recorded for the request being handled.
 * Deliberately not exported: it is only meaningful in the instant after a send
 * resolves, so `sendSignInCode` owns the pairing and nobody else can mis-order
 * it. It also consumes the value, so a second caller would see nothing.
 */
function takeOtpEmailFailure(): string | undefined {
  const request = currentRequest();
  if (!request) return undefined;
  const error = otpEmailFailures.get(request);
  otpEmailFailures.delete(request);
  return error;
}

export const auth = betterAuth({
  baseURL: env.ORIGIN,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: 'pg' }),
  // No passwords at all: owners and admins sign in with an emailed code, and
  // there is no credential record to guess, leak or reset. The staff login was
  // the one password-backed account, and it went with staff redemption.
  // No `additionalFields` for the restaurant: which restaurants an account can
  // reach lives in `restaurant_member`, because an owner may have several. Role
  // stays on the user (the admin plugin owns it) and says what kind of account
  // this is; membership says which restaurants. See requireMembership.
  plugins: [
    // defaultRole is a backstop only — every account is created by an admin who
    // states the role explicitly.
    admin({ roles: ROLES, adminRoles: ['admin'], defaultRole: 'owner' }),
    emailOTP({
      // No self-signup: an OTP for an unknown email sends nothing and returns
      // success anyway, so the login page can't be used to enumerate accounts.
      disableSignUp: true,
      // Do NOT set `advanced.backgroundTasks.handler` on this instance (e.g. to
      // hand sends to waitUntil). Better Auth only awaits the callback below
      // when no handler is configured; with one, the send is fired off and this
      // request finishes first, so sendSignInCode would report success for
      // every failed email and the login page would go back to lying.
      expiresIn: OTP_EXPIRY_SECONDS,
      async sendVerificationOTP({ otp, email, type }) {
        // Sign-in is the only OTP flow we expose. Email verification and
        // password reset would both mint a credential account for an owner who
        // deliberately has none.
        if (type !== 'sign-in') return;
        // Awaiting the send leaks timing (unknown emails return sooner) — the
        // accepted trade for a low-volume staff/owner login.
        const result = await sendEmail(
          email,
          signInOtpEmail({ otp, expiresMinutes: OTP_EXPIRY_SECONDS / 60 })
        );
        if (result.ok) return;
        // Throwing here would vanish — see otpEmailFailures above.
        const request = currentRequest();
        if (request) otpEmailFailures.set(request, result.error ?? 'Unknown error');
        console.error(`auth: sign-in OTP email failed: ${result.error}`);
      }
    }),
    sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
  ]
});

/**
 * Emails a sign-in code, reporting whether it actually went out.
 *
 * The send and the failure check are one call on purpose. The failure arrives
 * out of band and is only readable in the moment after the send resolves, so
 * leaving the two halves for callers to order correctly would be a trap that
 * nothing type-checks. Here there is no order to get wrong.
 *
 * An unknown email counts as sent: nothing goes out and nothing is recorded,
 * and the caller must not be able to tell that apart from a real send — that is
 * what stops the login form answering "does this address have an account?".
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

/**
 * Better Auth's machine-readable reason for a failure, e.g. 'INVALID_OTP' or
 * 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL'. Prefer this over matching on the
 * human-readable message, and over treating every APIError alike — one endpoint
 * throws the same class for duplicate records, permission failures, and
 * misconfigured roles.
 */
export function apiErrorCode(e: unknown): string | undefined {
  if (!(e instanceof APIError)) return undefined;
  return (e.body as { code?: string } | undefined)?.code;
}
