import type { LayoutServerLoad } from './$types';

// Caution: on prerendered routes this runs at BUILD time with no cookies,
// so `user` is baked in as undefined there. Anything personalized that can appear on a
// prerendered page must read the client-side session instead (see header.svelte).
export const load: LayoutServerLoad = ({ locals }) => {
  return { user: locals.user };
};
