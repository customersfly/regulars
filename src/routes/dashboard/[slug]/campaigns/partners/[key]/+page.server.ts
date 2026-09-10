import { requireMembership } from '$lib/server/membership';
import { partnerActions, partnerPageData } from '$lib/server/automation-routes';
import type { Actions, PageServerLoad } from './$types';

// Wiring only, exactly as the automations' page is. Which restaurant an owner
// may touch is decided by requireMembership against the slug in the path; which
// sign is decided by the key, and never by anything posted. An admin reaches
// this page at this same URL for any restaurant (decisions.md §38). `resolve`
// is what carries that check into every action — a POST runs no parent load,
// so it is the only thing standing in front of them.

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  return partnerPageData(rest, event.params.key, event.url.origin);
};

export const actions: Actions = partnerActions({
  resolve: (event) => requireMembership(event, event.params.slug ?? ''),
  key: (event) => event.params.key ?? ''
});
