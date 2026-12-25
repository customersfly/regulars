import { requireAdmin } from '#lib/server/guards.js';
import type { PageServerLoad } from './$types';

// The handbook has no data; this load exists for the guard.
export const load: PageServerLoad = () => {
  requireAdmin();
};
