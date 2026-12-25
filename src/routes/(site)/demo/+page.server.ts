import { dev } from '$app/env';
import { DEMO_RETENTION_DAYS } from '#lib/demo.js';
import { firstName } from '#lib/guest-name.js';
import { demoProgress } from '#lib/components/demo/steps.js';
import { demoVisit } from '#lib/server/demo.js';
import { configuredChannels } from '#lib/server/eligibility.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  const { restaurant, visitor } = await demoVisit(cookies);
  const open = configuredChannels();
  return {
    restaurantName: restaurant.name,
    progress: demoProgress(visitor),
    token: visitor?.token ?? null,
    /** Greeted by the first word of the name they typed, as every guest surface is. */
    name: visitor ? firstName(visitor.name) : null,
    /** What a signup here really sends, so the copy never promises a text that cannot go. */
    sends: { email: open.email, sms: open.sms === true },
    /** A development build prints what it would send when it has no provider keys. */
    local: dev,
    retentionDays: DEMO_RETENTION_DAYS,
  };
};
