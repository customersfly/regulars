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
const OTP_EXPIRY_SECONDS = 600;

/**
 * The three roles, spelled out for the admin plugin. Only `admin` carries any
 * permissions: owner and staff hold an empty grant, so every admin-plugin
 * endpoint (create user, set role, set password, revoke sessions, impersonate)
 * refuses them. Their actual abilities are scoping rules this app enforces —
 * see the guards in hooks.server.ts and the redeem page.
 *
 * Declaring them here also makes 'owner' and 'staff' valid role values to the
 * type system; without a roles map only the built-in 'user' and 'admin' are.
 */
const ROLES = {
  admin: adminAc,
  owner: defaultAc.newRole({ user: [], session: [] }),
  staff: defaultAc.newRole({ user: [], session: [] })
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

/** Reads and clears the failure recorded for the request being handled. */
export function takeOtpEmailFailure(): string | undefined {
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
  // Passwords exist only for the shared per-restaurant staff credential, which
  // an admin creates. Nobody signs themselves up: every account is provisioned
  // by CustomersFly (functional spec §7).
  emailAndPassword: { enabled: true, disableSignUp: true },
  user: {
    additionalFields: {
      // The restaurant an owner or staff credential belongs to. Null for
      // CustomersFly admins, who are not scoped to one. `input: false` keeps it
      // out of user-supplied payloads — it is only ever set by admin APIs.
      restaurantId: { type: 'string', input: false, required: false }
    }
  },
  plugins: [
    // defaultRole is a backstop only — every account is created by an admin who
    // states the role explicitly.
    admin({ roles: ROLES, adminRoles: ['admin'], defaultRole: 'owner' }),
    emailOTP({
      // No self-signup: an OTP for an unknown email sends nothing and returns
      // success anyway, so the login page can't be used to enumerate accounts.
      disableSignUp: true,
      expiresIn: OTP_EXPIRY_SECONDS,
      async sendVerificationOTP({ otp, email, type }) {
        // Sign-in is the only OTP flow we expose. Email verification and
        // password reset would both mint a credential account for an owner who
        // deliberately has none.
        if (type !== 'sign-in') return;
        // Awaiting the send leaks timing (unknown emails return sooner) — the
        // accepted trade for a low-volume staff/owner login.
        const result = await sendEmail(email, signInOtpEmail({ otp, expiresMinutes: 10 }));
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

export type SessionUser = typeof auth.$Infer.Session.user;
export type Session = typeof auth.$Infer.Session.session;

/** Roles in this app. `admin` is CustomersFly; the other two are per-restaurant. */
export type Role = 'admin' | 'owner' | 'staff';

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
