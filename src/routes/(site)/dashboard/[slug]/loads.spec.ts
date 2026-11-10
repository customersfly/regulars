import { describe, expect } from 'vitest';
import { routeEvent, settle } from '../../../../tests/support/requests';
import { makeMember, makeRestaurant, makeUser, makeWelcome } from '../../../../tests/support/seed';
import { test } from '../../../../tests/support/test';
import { load as layoutLoad } from './+layout.server';
import { load as resultsLoad } from './+page.server';
import { load as campaignsLoad } from './campaigns/+page.server';
import { load as composerLoad } from './campaigns/[campaignId]/+page.server';
import { load as automationLoad } from './campaigns/automations/[type]/+page.server';
import { load as settingsLoad } from './settings/+page.server';

/**
 * Every owner page load guards itself. For a GET the hook does not 404 a
 * non-member: it leaves `locals.restaurant` unset for the load's own
 * `restaurantOf` to refuse, and a client can skip the `[slug]` layout load
 * (a `__data.json` request with `x-sveltekit-invalidated`), so no page may lean
 * on the layout. The endpoints have their own table in downloads.spec.
 *
 * The admin `[id]` loads have no row here: an admin reaches every restaurant,
 * so there is no non-member to refuse.
 */

type Load = (event: never) => unknown;

const LOADS: Record<string, { route: string; params?: Record<string, string>; load: Load }> = {
  'the restaurant layout': { route: '/dashboard/[slug]', load: layoutLoad },
  'the results page': { route: '/dashboard/[slug]', load: resultsLoad },
  'the settings page': { route: '/dashboard/[slug]/settings', load: settingsLoad },
  'the campaigns list': { route: '/dashboard/[slug]/campaigns', load: campaignsLoad },
  'the composer': {
    route: '/dashboard/[slug]/campaigns/[campaignId]',
    params: { campaignId: 'new' },
    load: composerLoad
  },
  'an automation page': {
    route: '/dashboard/[slug]/campaigns/automations/[type]',
    params: { type: 'welcome' },
    load: automationLoad
  }
};

async function open(user: unknown, which: string, slug: string) {
  const { route, params, load } = LOADS[which];
  const event = await routeEvent(route, { user, params: { slug, ...params } });
  return settle(() => load(event as never));
}

describe('owner page loads', () => {
  test.for(Object.keys(LOADS))(
    'refuses a non-member %s its members open',
    async (which, { owner }) => {
      const theirs = await makeRestaurant();
      await makeWelcome(theirs.id);
      const member = await makeUser();
      await makeMember(member.id, theirs.id);
      await makeMember(owner.id, (await makeRestaurant()).id);

      expect(await open(member, which, theirs.slug)).toMatchObject({ kind: 'data' });
      expect(await open(owner, which, theirs.slug)).toMatchObject({ kind: 'error', status: 404 });
    }
  );
});
