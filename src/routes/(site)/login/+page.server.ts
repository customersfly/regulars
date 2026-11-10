import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { APIError } from 'better-auth/api';
import { logError } from '#lib/server/log.js';
import type { Actions, PageServerLoad } from './$types';
import { landingPath, safeRedirect } from '#lib/server/access.js';
import { auth, sendSignInCode, OTP_EXPIRY_SECONDS } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import { EMAIL_RE, formText } from '#lib/server/validation.js';

// One message for every way a code can be wrong, too many tries included (only
// a real account has a code to run out of tries on); distinguishing them would
// make the form an account-existence oracle.
const BAD_CODE = 'That code is wrong or has expired. Request a new one below.';

/**
 * Who is signing in, as both forms post it: the address, and where they were
 * headed (empty unless it is a path of ours). Every answer hands both back, so
 * a form posted before the page's script has loaded, a full-page post that
 * drops the query string, still lands the visitor where they were going.
 */
const visitor = (form: FormData) => ({
  email: formText(form, 'email').toLowerCase(),
  redirect: safeRedirect(formText(form, 'redirect')) ?? ''
});

/**
 * A refusal names the step the form returns to, and keeps what the visitor
 * posted. `field` is the input the refusal is about, drawn invalid under it; a
 * refusal about the request itself (a limit) names none and is shown above the
 * button, with the field left valid.
 */
const refuse = (
  status: number,
  step: 'email' | 'code',
  who: ReturnType<typeof visitor>,
  message: string,
  field: 'email' | 'code' | null = null
) => fail(status, { step, ...who, message, field });

export const load: PageServerLoad = (event) => {
  if (event.locals.user) {
    redirect(
      302,
      safeRedirect(event.url.searchParams.get('redirect')) ?? landingPath(event.locals.user)
    );
  }
  // Carried over rather than written into the page, which cannot import `#lib/server`.
  return { codeExpirySeconds: OTP_EXPIRY_SECONDS };
};

export const actions: Actions = {
  sendOtp: async (event) => {
    const who = visitor(await event.request.formData());
    const { email } = who;

    if (!EMAIL_RE.test(email)) {
      return refuse(400, 'email', who, 'Please enter a valid email address.', 'email');
    }

    // The only way to request a code: the plugin's HTTP endpoints are switched off
    // (`OTP_HTTP_PATHS` in auth.ts), so nothing reaches the mailer without these limits.
    // Narrowest first, stopping at the first refusal: a client over its own
    // cap must not go on spending the one every sign-in shares.
    const allowed =
      (await consumeRateLimit(`otp:ip:${event.getClientAddress()}`, 10, 3600)) &&
      (await consumeRateLimit(`otp:email:${email}`, 5, 3600)) &&
      (await consumeRateLimit('otp:global', 500, 86_400));
    if (!allowed) {
      return refuse(
        429,
        'email',
        who,
        'Too many sign-in codes requested. Please try again in an hour.'
      );
    }

    // An unknown email sends nothing, and a real one's send can fail; both are
    // answered exactly like a code that went out. The page offers a resend.
    await sendSignInCode(email);
    return { step: 'code' as const, ...who };
  },

  verifyOtp: async (event) => {
    const formData = await event.request.formData();
    const who = visitor(formData);
    const { email } = who;
    const otp = formText(formData, 'otp');

    if (!email || !otp) return refuse(400, 'code', who, BAD_CODE, 'code');

    try {
      await auth.api.signInEmailOTP({ body: { email, otp } });
    } catch (e) {
      if (e instanceof APIError) return refuse(400, 'code', who, BAD_CODE, 'code');
      logError('login: verifying sign-in code failed', e);
      return refuse(500, 'code', who, 'We couldn’t sign you in just now. Try again in a minute.');
    }

    // The role from our table: Better Auth's return type does not carry the admin plugin's field.
    const [account] = await db.select({ role: user.role }).from(user).where(eq(user.email, email));
    redirect(303, who.redirect || landingPath(account));
  }
};
