import { requireMembership } from '$lib/server/membership';
import {
  automationActions,
  automationPageData,
  automationTypeFrom
} from '$lib/server/automation-routes';
import type { Actions, PageServerLoad } from './$types';

// Wiring only. Which restaurant an owner may touch is decided by
// requireMembership, against the slug in the path; everything else lives in
// automation-routes.ts. An admin reaches this page at this same URL, for any
// restaurant, through requireMembership (decisions.md §38). Note `resolve`
// is what carries that check into every action the factory builds — a POST
// runs no parent load, so this is the only thing standing in front of them.

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  const type = automationTypeFrom(event.params.type);
  return automationPageData(rest, type, event.url.origin);
};

export const actions: Actions = automationActions({
  resolve: (event) => requireMembership(event, event.params.slug ?? ''),
  type: (event) => automationTypeFrom(event.params.type)
});
