import { invalid, redirect } from '@sveltejs/kit';
import { form, getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { requestSignInCode, verifySignInCode } from '#lib/server/auth.js';
import { homeFor } from '#lib/server/dashboard.js';
import { safeNext } from '#lib/server/guards.js';
import { EMAIL_RE } from '#lib/validation.js';

/**
 * The two sign-in steps. Public by design: no guard, the rate limits live in `requestSignInCode`
 * and `verifySignInCode`, and neither step says whether an address has an account.
 */

const text = v.pipe(v.optional(v.string(), ''), v.trim());

// `resend` is only echoed: it tells the page which step a refusal without JavaScript came from.
export const requestCode = form(
  v.object({ email: text, resend: text }),
  async ({ email }, issue) => {
    const address = email.toLowerCase();
    if (!EMAIL_RE.test(address)) {
      invalid(issue.email('Enter your email address, like name@example.com.'));
    }
    const outcome = await requestSignInCode(address, getRequestEvent().getClientAddress());
    // About the request, not the address: shown as an alert with the field left valid.
    if (outcome === 'limited')
      invalid('Too many sign-in codes were asked for. Try again in an hour.');
    return { email: address };
  },
);

export const verifyCode = form(
  v.object({ email: text, code: text, next: text }),
  async ({ email, code, next }, issue) => {
    const possible = /^\d{6}$/.test(code) && EMAIL_RE.test(email);
    const outcome =
      possible && (await verifySignInCode(email, code, getRequestEvent().getClientAddress()));
    if (outcome === 'limited') invalid('Too many wrong codes were entered. Try again in an hour.');
    // One answer for every way a code can be wrong, so the form reveals no accounts.
    if (!outcome) {
      invalid(
        issue.code('That code is wrong or has expired. Check the latest email or send a new code.'),
      );
    }
    redirect(303, safeNext(next) ?? (await homeFor(email)));
  },
);
