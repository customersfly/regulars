import { redirect } from '@sveltejs/kit';
import { CODE_EXPIRY_SECONDS } from '#lib/server/auth.js';
import { safeNext } from '#lib/server/guards.js';
import type { PageServerLoad } from './$types';

// Public: a signed-in visitor is sent on to where they were headed.
export const load: PageServerLoad = ({ locals, url }) => {
  if (locals.user) {
    const home = locals.user.role === 'admin' ? '/admin' : '/dashboard';
    redirect(302, safeNext(url.searchParams.get('next')) ?? home);
  }
  return { codeExpiryMinutes: CODE_EXPIRY_SECONDS / 60 };
};
