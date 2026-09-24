import { actions } from '../../routes/[slug]/vip/+page.server';

type SignupEvent = Parameters<(typeof actions)['default']>[0];

/**
 * The signup page's action, posted as a guest would, from 203.0.113.7. The
 * guest's details are fixed per spec file; a call may override any field and
 * leave the consent box unticked. The one request cast the signup specs share.
 */
export function signUpAs(guest: { name: string; email: string; phone: string }) {
  return (slug: string, over: Record<string, string> = {}, opts: { consent?: boolean } = {}) => {
    const form = new FormData();
    form.set('name', guest.name);
    form.set('email', guest.email);
    form.set('phone', guest.phone);
    if (opts.consent !== false) form.set('consent', 'on');
    for (const [key, value] of Object.entries(over)) form.set(key, value);

    return actions.default({
      params: { slug },
      url: new URL(`https://test.local/${slug}/vip`),
      request: { formData: async () => form },
      getClientAddress: () => '203.0.113.7',
      cookies: { set: () => {}, get: () => undefined }
    } as unknown as SignupEvent);
  };
}
