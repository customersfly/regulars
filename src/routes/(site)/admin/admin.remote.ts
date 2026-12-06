import { query } from '$app/server';
import { jobRuns } from '#lib/server/admin-lists.js';
import { requireAdmin } from '#lib/server/guards.js';
import { attention, restaurantCards } from '#lib/server/restaurants.js';

/** The console's front page: every restaurant's card, most in need first, and the jobs. */
export const getConsole = query(async () => {
	requireAdmin();
	const [cards, jobs] = await Promise.all([restaurantCards(), jobRuns()]);
	// The failed-sends slot: empty until the sends page lands, which fills it per restaurant
	// (`message` rows with status 'failed'). The sort and the cards already read it.
	const failedSends = new Map<string, number>();
	const restaurants = cards
		.map((card) => ({ ...card, failedSends: failedSends.get(card.id) ?? 0 }))
		.sort((a, b) => attention(a) - attention(b));
	return { restaurants, jobs };
});
