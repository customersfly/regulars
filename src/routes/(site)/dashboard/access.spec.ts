import { expect } from 'vitest';
import { asRequest } from '../../../tests/support/request.ts';
import { makeMember, makeRestaurant } from '../../../tests/support/rows.ts';
import { test } from '../../../tests/support/test.ts';
import { load as chooser } from './+page.server.ts';
import { load as band } from './[slug]/+layout.server.ts';
import { GET as qrPng } from './[slug]/qr/+server.ts';
import { getResults } from './[slug]/results.remote.ts';
import { getSettings } from './[slug]/settings/settings.remote.ts';

// Every load, endpoint and remote function guards itself: the hook authorizes nothing.

const asLoad = (fn: unknown, slug?: string) =>
  (fn as (event: object) => Promise<unknown>)({ params: slug ? { slug } : {} });

test('signed out, a dashboard page goes to sign in and a remote read gets a 401', async ({
  db: _db,
}) => {
  const r = await makeRestaurant();
  await expect(
    asRequest({ url: `/dashboard/${r.slug}` }, () => asLoad(band, r.slug)),
  ).rejects.toMatchObject({ status: 302, location: `/login?next=%2Fdashboard%2F${r.slug}` });
  await expect(
    asRequest({ isRemoteRequest: true }, () => getResults(r.slug)),
  ).rejects.toMatchObject({ status: 401 });
});

test('an owner reads their own restaurant and gets 404 for another', async ({ owner }) => {
  const mine = await makeRestaurant();
  const theirs = await makeRestaurant({ qrPdfKey: 'card-x.pdf' });
  await makeMember(owner, mine);
  const as = <T>(fn: () => Promise<T>, url = '/') =>
    asRequest({ user: owner, isRemoteRequest: true, url }, fn);

  await expect(as(() => getResults(mine.slug))).resolves.toMatchObject({
    stats: { signups: 0 },
    card: { ready: false },
  });
  await expect(as(() => getResults(theirs.slug))).rejects.toMatchObject({ status: 404 });
  await expect(as(() => getSettings(theirs.slug))).rejects.toMatchObject({ status: 404 });
  const download = (slug: string) =>
    asRequest({ user: owner, url: `/dashboard/${slug}/qr` }, () =>
      (qrPng as (event: object) => Promise<Response>)({
        params: { slug },
        url: new URL(`http://localhost/dashboard/${slug}/qr`),
      }),
    );
  await expect(download(theirs.slug)).rejects.toMatchObject({ status: 404 });
  const png = await download(mine.slug);
  expect(png.headers.get('cache-control')).toBe('private, no-store');
  expect(png.headers.get('content-disposition')).toContain(`${mine.slug}-signup-qr.png`);
});

test('one restaurant goes straight through; an admin always gets the chooser', async ({
  owner,
  admin,
}) => {
  const r = await makeRestaurant();
  await makeMember(owner, r);
  await expect(asRequest({ user: owner }, () => asLoad(chooser))).rejects.toMatchObject({
    status: 302,
    location: `/dashboard/${r.slug}`,
  });
  await expect(asRequest({ user: admin }, () => asLoad(chooser))).resolves.toMatchObject({
    admin: true,
    restaurants: [{ slug: r.slug }],
  });
});
