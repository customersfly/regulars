import { actions } from '../../routes/[slug]/vip/+page.server';
import { formEvent } from './requests';

type SignupEvent = Parameters<(typeof actions)['default']>[0];

/**
 * The signup page's action, posted as a guest would, from 203.0.113.7, with the
 * consent box ticked. The guest's details are fixed per spec file; a call may
 * override any field. The one request cast the signup specs share.
 */
export function signUpAs(guest: { name: string; email: string; phone: string }) {
  return (slug: string, over: Record<string, string> = {}) =>
    actions.default({
      params: { slug },
      ...formEvent(`https://test.local/${slug}/vip`, { ...guest, consent: 'on', ...over }),
      getClientAddress: () => '203.0.113.7',
      cookies: { set: () => {}, get: () => undefined }
    } as unknown as SignupEvent);
}
