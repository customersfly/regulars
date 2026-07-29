import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { auth } from '$lib/server/auth';
import { membershipsFor } from '$lib/server/membership';
import { loginUrlFor } from '$lib/server/redirect';

export const load: PageServerLoad = async (event) => {
  const { user } = event.locals;
  if (!user) redirect(302, loginUrlFor(event.url));

  // An account can reach several restaurants now, so this is a list. The page
  // still shows one line when there is one, which is the ordinary case.
  const restaurants = await membershipsFor(user.id);

  return { user, restaurants };
};

export const actions: Actions = {
  signOut: async (event) => {
    await auth.api.signOut({
      headers: event.request.headers
    });
    redirect(302, '/login');
  }
};
