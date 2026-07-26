import { redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { auth } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { loginUrlFor } from '$lib/server/redirect';

export const load: PageServerLoad = async (event) => {
  const { user } = event.locals;
  if (!user) redirect(302, loginUrlFor(event.url));

  const [home] = user.restaurantId
    ? await db
        .select({ name: restaurant.name, slug: restaurant.slug })
        .from(restaurant)
        .where(eq(restaurant.id, user.restaurantId))
        .limit(1)
    : [];

  return { user, restaurant: home ?? null };
};

export const actions: Actions = {
  signOut: async (event) => {
    await auth.api.signOut({
      headers: event.request.headers
    });
    redirect(302, '/login');
  }
};
