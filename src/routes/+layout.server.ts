import type { LayoutServerLoad } from './$types';

// The site header reads `page.data.user` to show the signed-in state.
export const load: LayoutServerLoad = ({ locals }) => ({ user: locals.user });
