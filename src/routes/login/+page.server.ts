import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { APIError } from 'better-auth/api';
import type { Actions, PageServerLoad } from './$types';
import { auth } from '$lib/server/auth';
import { ensureAdminUser } from '$lib/server/admins';
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { landingPath, safeRedirect } from '$lib/server/redirect';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// One message for every way a code can be wrong — expired, mistyped, already
// used, or for an email with no account. Distinguishing them would turn the
// form into an account-existence oracle.
const BAD_CODE = 'That code is wrong or has expired. Request a new one below.';

function apiErrorCode(e: unknown): string | undefined {
  if (!(e instanceof APIError)) return undefined;
  const body = e.body as { code?: string } | undefined;
  return body?.code;
}

/**
 * Where to send someone who has just signed in. Reading the role from our own
 * table rather than the sign-in call's return value: that value is typed
 * without our custom fields, and re-reading the session from this request's
 * headers can't work either — the new cookie only exists on the response.
 */
async function landingPathFor(email: string): Promise<string> {
  const [row] = await db.select({ role: user.role }).from(user).where(eq(user.email, email)).limit(1);
  return landingPath(row);
}

export const load: PageServerLoad = (event) => {
  if (event.locals.user) {
    redirect(302, safeRedirect(event.url.searchParams.get('redirect')) ?? landingPath(event.locals.user));
  }
  return {};
};

export const actions: Actions = {
  // Step one of the owner/admin flow: email in, code out.
  sendOtp: async (event) => {
    const formData = await event.request.formData();
    const email = (formData.get('email')?.toString() ?? '').trim().toLowerCase();

    if (!EMAIL_RE.test(email)) {
      return fail(400, { step: 'email' as const, email, message: 'Please enter a valid email address.' });
    }

    // Better Auth's own rate limiter only runs for requests routed through its
    // HTTP handler, and we call auth.api directly — so these are the only limits
    // on this endpoint. Per-IP catches someone walking a list of addresses;
    // per-email caps how much mail one address can be made to receive.
    const withinIp = await consumeRateLimit(`otp:ip:${event.getClientAddress()}`, 10, 3600);
    const withinEmail = await consumeRateLimit(`otp:email:${email}`, 5, 3600);
    if (!withinIp || !withinEmail) {
      return fail(429, {
        step: 'email' as const,
        email,
        message: 'Too many sign-in codes requested. Please try again in an hour.'
      });
    }

    // Bootstrap: a listed ADMIN_EMAILS address becomes an admin account on its
    // first sign-in attempt. No-op for everyone else.
    await ensureAdminUser(email);

    try {
      await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
    } catch (e) {
      // Only a real send failure lands here. An unknown email succeeds silently
      // (nothing sent, no account created), which is what keeps this from
      // revealing who has an account.
      console.error(`login: sending sign-in code failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, {
        step: 'email' as const,
        email,
        message: "We couldn't send your code just now. Please try again in a moment."
      });
    }

    return { step: 'code' as const, email };
  },

  // Step two: code in, session out.
  verifyOtp: async (event) => {
    const formData = await event.request.formData();
    const email = (formData.get('email')?.toString() ?? '').trim().toLowerCase();
    const otp = (formData.get('otp')?.toString() ?? '').trim();
    const target = safeRedirect(formData.get('redirect')?.toString());

    if (!email || !otp) {
      return fail(400, { step: 'code' as const, email, message: BAD_CODE });
    }

    try {
      await auth.api.signInEmailOTP({ body: { email, otp } });
    } catch (e) {
      const code = apiErrorCode(e);
      if (code === 'TOO_MANY_ATTEMPTS') {
        return fail(400, {
          step: 'email' as const,
          email,
          message: 'Too many incorrect codes. Request a new one to try again.'
        });
      }
      if (e instanceof APIError) {
        return fail(400, { step: 'code' as const, email, message: BAD_CODE });
      }
      console.error(`login: verifying sign-in code failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, {
        step: 'code' as const,
        email,
        message: 'Something went wrong signing you in. Please try again.'
      });
    }

    redirect(303, target ?? (await landingPathFor(email)));
  },

  // Shared per-restaurant staff credential. Passwords exist for this and
  // nothing else: staff sign in once on the restaurant's phone and stay in.
  signInStaff: async (event) => {
    const formData = await event.request.formData();
    const email = (formData.get('email')?.toString() ?? '').trim().toLowerCase();
    const password = formData.get('password')?.toString() ?? '';
    const target = safeRedirect(formData.get('redirect')?.toString());

    const withinLimit = await consumeRateLimit(`login:ip:${event.getClientAddress()}`, 20, 3600);
    if (!withinLimit) {
      return fail(429, {
        step: 'staff' as const,
        email,
        message: 'Too many sign-in attempts. Please try again in an hour.'
      });
    }

    try {
      await auth.api.signInEmail({ body: { email, password } });
    } catch (e) {
      if (e instanceof APIError) {
        return fail(400, {
          step: 'staff' as const,
          email,
          message: 'That email and password combination is not recognized.'
        });
      }
      console.error(`login: staff sign-in failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, {
        step: 'staff' as const,
        email,
        message: 'Something went wrong. Please try again.'
      });
    }

    redirect(303, target ?? (await landingPathFor(email)));
  }
};
