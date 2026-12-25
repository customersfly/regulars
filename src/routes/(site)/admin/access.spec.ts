import { expect } from 'vitest';
import { asRequest } from '../../../tests/support/request.ts';
import { makeMember, makeRestaurant } from '../../../tests/support/rows.ts';
import { test } from '../../../tests/support/test.ts';
import { getConsole } from './admin.remote.ts';
import { getOverview } from './restaurants/[id]/restaurant.remote.ts';

// The guard is inside each remote function, since the hook does not authorize remote calls.

test('the console refuses an owner and answers a signed-out call with a 401', async ({
  owner,
  admin,
}) => {
  await expect(
    asRequest({ user: owner, isRemoteRequest: true }, () => getConsole()),
  ).rejects.toMatchObject({ status: 403 });
  await expect(asRequest({ isRemoteRequest: true }, () => getConsole())).rejects.toMatchObject({
    status: 401,
  });
  await expect(
    asRequest({ user: admin, isRemoteRequest: true }, () => getConsole()),
  ).resolves.toMatchObject({
    restaurants: [],
    jobs: [],
  });
});

test('a restaurant page refuses an owner, even of that restaurant', async ({ owner, admin }) => {
  const r = await makeRestaurant();
  await makeMember(owner, r);
  const overview = (user: typeof owner) =>
    asRequest({ user, isRemoteRequest: true }, () => getOverview(r.id));
  await expect(overview(owner)).rejects.toMatchObject({ status: 403 });
  await expect(overview(admin)).resolves.toMatchObject({ restaurant: { id: r.id } });
});
