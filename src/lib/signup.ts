import * as v from 'valibot';
import { toE164 } from '#lib/phone.js';
import { EMAIL_RE } from '#lib/validation.js';

/**
 * The signup form's fields and messages. Shared with the browser, which checks every field at
 * once with this schema before sending; the server's form runs the same schema and has the
 * last word.
 */

export const SIGNUP_MESSAGES = {
  name: 'Please enter your name.',
  nameLong: 'Please shorten your name to 80 characters or fewer.',
  email: 'Please enter a valid email address.',
  emailLong: 'Please use an email address of 254 characters or fewer.',
  phone: 'Please enter your phone number.',
  phoneInvalid: 'Please enter a valid phone number, with its area code.',
  birthday: 'Please pick a valid birthday month and day, or leave both empty.',
  consent: 'Please tick the box so we can send you your gift.',
} as const;

// Max day per month with no year, so February allows 29 (the column's CHECK agrees).
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Both parts of a birthday or neither, on a day the month has. */
export function birthdayOf(
  month: string,
  day: string,
): { month: number; day: number } | null | undefined {
  if (!month && !day) return null;
  const m = Number(month);
  const d = Number(day);
  const valid =
    Number.isInteger(m) &&
    Number.isInteger(d) &&
    m >= 1 &&
    m <= 12 &&
    d >= 1 &&
    d <= DAYS_IN_MONTH[m - 1];
  return valid ? { month: m, day: d } : undefined;
}

// A name greets the guest in every email; 254 is the longest address SMTP carries.
const NAME_MAX = 80;
const EMAIL_MAX = 254;

const text = v.pipe(v.optional(v.string(), ''), v.trim());

export const signupSchema = v.pipe(
  v.object({
    /** The restaurant, as the page was opened for it. */
    slug: text,
    name: v.pipe(
      text,
      v.nonEmpty(SIGNUP_MESSAGES.name),
      v.maxLength(NAME_MAX, SIGNUP_MESSAGES.nameLong),
    ),
    email: v.pipe(
      text,
      v.toLowerCase(),
      v.maxLength(EMAIL_MAX, SIGNUP_MESSAGES.emailLong),
      v.regex(EMAIL_RE, SIGNUP_MESSAGES.email),
    ),
    phone: v.pipe(
      text,
      v.nonEmpty(SIGNUP_MESSAGES.phone),
      // One message per field: an empty number is the line above's.
      v.check((phone) => !phone || toE164(phone) !== null, SIGNUP_MESSAGES.phoneInvalid),
    ),
    birthdayMonth: text,
    birthdayDay: text,
    // One tick is consent on both channels; the welcome's channels decide what goes out.
    consent: v.pipe(
      v.optional(v.boolean(), false),
      v.check((ticked) => ticked, SIGNUP_MESSAGES.consent),
    ),
    /** A partner key and a friend's code, as the page carried them: resolved again, never trusted. */
    via: text,
    ref: text,
  }),
  // A partial check runs even while other fields are wrong, so every problem shows at once.
  v.forward(
    v.partialCheck(
      [['birthdayMonth'], ['birthdayDay']],
      (input) => birthdayOf(input.birthdayMonth, input.birthdayDay) !== undefined,
      SIGNUP_MESSAGES.birthday,
    ),
    ['birthdayMonth'],
  ),
);

export type SignupForm = v.InferOutput<typeof signupSchema>;
