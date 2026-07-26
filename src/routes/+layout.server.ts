import type { LayoutServerLoad } from './$types';

// This is the source of truth for "who is signed in" across the UI (see
// header.svelte). That works because no route is prerendered: on a prerendered
// route this would run at BUILD time with no cookies and bake `user` in as
// undefined, so opting any page into prerendering means rethinking how the
// header learns about the session.
export const load: LayoutServerLoad = ({ locals }) => {
  return { user: locals.user };
};
