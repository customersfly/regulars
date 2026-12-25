import { form } from '$app/server';
import * as v from 'valibot';
import { resubscribe, unsubscribe } from '#lib/server/email-preference.js';

/**
 * `/unsubscribe` and `/resubscribe`'s one write, posted as the state asked for. Public by
 * design: the token is the credential, and an unknown one is answered like a real one so the
 * form says nothing about which tokens exist.
 */
export const setEmailPreference = form(
  v.object({
    token: v.pipe(v.optional(v.string(), ''), v.trim()),
    direction: v.picklist(['unsubscribe', 'resubscribe']),
  }),
  async ({ token, direction }) => {
    await (direction === 'unsubscribe' ? unsubscribe(token) : resubscribe(token));
    return { done: direction };
  },
);
