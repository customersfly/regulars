import { requireMembership } from '$lib/server/membership';
import {
  automationActions,
  automationPageData,
  automationTypeFrom
} from '$lib/server/automation-routes';
import type { Actions, PageServerLoad } from './$types';

// Wiring only. `resolve` carries requireMembership into every action the factory builds;
// a POST runs no parent load, so it is the only thing in front of them.

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  const type = automationTypeFrom(event.params.type);
  return automationPageData(rest, type, event.url.origin);
};

export const actions: Actions = automationActions({
  resolve: (event) => requireMembership(event, event.params.slug ?? ''),
  type: (event) => automationTypeFrom(event.params.type)
});
