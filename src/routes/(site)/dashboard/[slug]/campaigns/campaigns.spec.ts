import { expect } from 'vitest';
import type { SessionUser } from '#lib/server/auth.js';
import { createAutomations, listAutomations } from '#lib/server/automations.js';
import { db } from '#lib/server/db/index.js';
import { asRequest } from '../../../../../tests/support/request.ts';
import {
  makeCampaign,
  makeCustomer,
  makeMember,
  makeOffer,
  makeOfferItems,
  makeRestaurant,
} from '../../../../../tests/support/rows.ts';
import { test } from '../../../../../tests/support/test.ts';
import { addGift } from '#lib/components/campaigns/gifts.remote.js';
import { getAutomation, getTextSwitchCount } from './automations/[type]/automation.remote.ts';
import { getCampaigns } from './campaigns.remote.ts';
import { getComposer, saveCampaign, sendCampaign } from './[campaignId]/campaign.remote.ts';

// What the campaign screens' remote wrappers add to the plain functions (campaigns, broadcasts
// and automations specs): who may call them, and where each refusal lands.

type Internals = { __: { fn: (data: object, meta: object, formData: null) => Promise<Output> } };
type Output = { result?: unknown; issues?: { path: (string | number)[]; message: string }[] };

const as = <T>(user: SessionUser | null, fn: () => Promise<T>) =>
  asRequest({ user, isRemoteRequest: true }, fn);
const post = (user: SessionUser, form: unknown, data: object) =>
  as(user, () => (form as Internals).__.fn(data, {}, null));

const DRAFT = {
  name: 'Slow Tuesday',
  channels: 'email' as const,
  subject: 'Hello',
  body: 'Come in.',
};

async function myRestaurant(owner: SessionUser) {
  const r = await makeRestaurant();
  await makeMember(owner, r);
  await createAutomations(db(), r.id, { description: 'A free tiramisu', promoCode: null });
  return r;
}

test('signed out, every campaign read is refused', async ({ db: _db }) => {
  const r = await makeRestaurant();
  await expect(as(null, () => getCampaigns(r.slug))).rejects.toMatchObject({ status: 401 });
  await expect(
    as(null, () => getAutomation({ slug: r.slug, type: 'welcome' })),
  ).rejects.toMatchObject({ status: 401 });
});

test("an owner cannot read or write another restaurant's campaign", async ({ owner }) => {
  const mine = await myRestaurant(owner);
  const theirs = await makeRestaurant();
  const draft = await makeCampaign(theirs, { type: 'broadcast', status: 'draft', ...DRAFT });

  await expect(
    as(owner, () => getComposer({ slug: theirs.slug, id: draft.id })),
  ).rejects.toMatchObject({ status: 404 });
  // Their campaign under my slug is not mine either.
  await expect(
    as(owner, () => getComposer({ slug: mine.slug, id: draft.id })),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    post(owner, saveCampaign, { slug: theirs.slug, id: draft.id, ...DRAFT }),
  ).rejects.toMatchObject({ status: 404 });
  const { issues } = await post(owner, sendCampaign, { slug: mine.slug, id: draft.id });
  expect(issues).toMatchObject([{ path: [], message: expect.stringMatching(/already been sent/) }]);
});

test('a started campaign refuses edits, in the server’s words', async ({ owner }) => {
  const r = await myRestaurant(owner);
  const sending = await makeCampaign(r, { type: 'broadcast', status: 'sending', ...DRAFT });
  const { issues } = await post(owner, saveCampaign, {
    slug: r.slug,
    id: sending.id,
    ...DRAFT,
    subject: 'Changed',
  });
  expect(issues).toMatchObject([
    { path: [], message: 'This campaign has started, so it can no longer be edited.' },
  ]);
});

test('a refused field lands on that field', async ({ owner }) => {
  const r = await myRestaurant(owner);
  const { issues } = await post(owner, saveCampaign, {
    slug: r.slug,
    id: 'new',
    ...DRAFT,
    subject: '',
  });
  expect(issues).toMatchObject([{ path: ['subject'], message: 'Write a subject line.' }]);
});

test('the text switch counts the guests the next run would text', async ({ owner }) => {
  const r = await myRestaurant(owner);
  const welcome = (await listAutomations(r.id)).find((a) => a.type === 'welcome')!;
  const guest = await makeCustomer(r, { smsConsentAt: new Date() });
  const offer = await makeOffer(
    guest,
    { id: welcome.campaignId },
    { issuedAt: new Date(Date.now() - 4.5 * 86_400_000) },
  );
  await makeOfferItems(offer, [{ description: 'A free tiramisu' }]);
  const count = (column: 'reminderChannels' | 'channels') =>
    as(owner, () => getTextSwitchCount({ slug: r.slug, type: 'welcome', column }));

  expect(await count('reminderChannels')).toBe(1);
  expect(await count('channels')).toBe(0);
});

test('a set refuses a gift past its limit, as the form’s message', async ({ owner }) => {
  const r = await myRestaurant(owner);
  const birthday = (await listAutomations(r.id)).find((a) => a.type === 'birthday')!;
  const { issues } = await post(owner, addGift, {
    slug: r.slug,
    id: birthday.campaignId,
    description: 'A slice of cake',
  });
  expect(issues).toMatchObject([
    { path: [], message: 'This offer has one gift. Edit it instead.' },
  ]);
  await expect(
    as(owner, () => getAutomation({ slug: r.slug, type: 'brunch' })),
  ).rejects.toMatchObject({ status: 404 });
});
