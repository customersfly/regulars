import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { APIError } from 'better-auth/api';
import type { Actions, PageServerLoad } from './$types';
import { apiErrorCode, auth, sendSignInCode, OTP_EXPIRY_SECONDS } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { landingPath, safeRedirect } from '$lib/server/redirect';
import { EMAIL_RE } from '$lib/server/validation';

// One message for every way a code can be wrong; distinguishing them would make
// the form an account-existence oracle.
const BAD_CODE = 'That code is wrong or has expired. Request a new one below.';

/** A refusal names the step the form returns to, and keeps the address typed. */
const refuse = (status: number, step: 'email' | 'code', email: string, message: string) =>
  fail(status, { step, email, message });

const emailFrom = (form: FormData) => (form.get('email')?.toString() ?? '').trim().toLowerCase();

// Read from our own table: the new session cookie only exists on the response.
async function landingPathFor(email: string): Promise<string> {
  const [row] = await db
    .select({ role: user.role })
    .from(user)
    .where(eq(user.email, email))
    .limit(1);
  return landingPath(row);
}

export const load: PageServerLoad = (event) => {
  if (event.locals.user) {
    redirect(
      302,
      safeRedirect(event.url.searchParams.get('redirect')) ?? landingPath(event.locals.user)
    );
  }
  // Carried over rather than written into the page, which cannot import `$lib/server`.
  return { codeExpirySeconds: OTP_EXPIRY_SECONDS };
};

export const actions: Actions = {
  sendOtp: async (event) => {
    const email = emailFrom(await event.request.formData());

    if (!EMAIL_RE.test(email)) {
      return refuse(400, 'email', email, 'Please enter a valid email address.');
    }

    // The only way to request a code: the plugin's HTTP endpoints are switched off
    // (`OTP_HTTP_PATHS` in auth.ts), so nothing reaches the mailer without these limits.
    const withinIp = await consumeRateLimit(`otp:ip:${event.getClientAddress()}`, 10, 3600);
    const withinEmail = await consumeRateLimit(`otp:email:${email}`, 5, 3600);
    const withinGlobal = await consumeRateLimit('otp:global', 500, 86_400);
    if (!withinIp || !withinEmail || !withinGlobal) {
      return refuse(
        429,
        'email',
        email,
        'Too many sign-in codes requested. Please try again in an hour.'
      );
    }

    if (!(await sendSignInCode(email))) {
      return refuse(
        500,
        'email',
        email,
        "We couldn't send your code just now. Please try again in a moment."
      );
    }

    // An unknown email reaches here having sent nothing, and is answered exactly
    // like a real one.
    return { step: 'code' as const, email };
  },

  verifyOtp: async (event) => {
    const formData = await event.request.formData();
    const email = emailFrom(formData);
    const otp = (formData.get('otp')?.toString() ?? '').trim();
    const target = safeRedirect(formData.get('redirect')?.toString());

    if (!email || !otp) return refuse(400, 'code', email, BAD_CODE);

    try {
      await auth.api.signInEmailOTP({ body: { email, otp } });
    } catch (e) {
      if (apiErrorCode(e) === 'TOO_MANY_ATTEMPTS') {
        return refuse(
          400,
          'email',
          email,
          'Too many incorrect codes. Request a new one to try again.'
        );
      }
      if (e instanceof APIError) return refuse(400, 'code', email, BAD_CODE);
      console.error(`login: verifying sign-in code failed: ${e instanceof Error ? e.message : e}`);
      return refuse(500, 'code', email, 'Something went wrong signing you in. Please try again.');
    }

    redirect(303, target ?? (await landingPathFor(email)));
  }
};
