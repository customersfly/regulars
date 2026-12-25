import * as v from 'valibot';
import { expect, it } from 'vitest';
import { SIGNUP_MESSAGES, signupSchema } from './signup.ts';

const form = (values: Record<string, unknown>) => ({
  slug: 'a-place',
  name: 'Ada',
  email: 'ada@example.com',
  phone: '(212) 555-0100',
  consent: true,
  ...values,
});

it.each([
  ['name', { name: 'A'.repeat(81) }, SIGNUP_MESSAGES.nameLong],
  ['email', { email: `${'a'.repeat(243)}@example.com` }, SIGNUP_MESSAGES.emailLong],
])('caps the %s, which is stored and printed in every email', (_, values, message) => {
  const parsed = v.safeParse(signupSchema, form(values));
  expect(parsed.issues?.map((issue) => issue.message)).toContain(message);
});
