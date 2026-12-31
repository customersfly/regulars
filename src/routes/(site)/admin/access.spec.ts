import { expect } from 'vitest';
import { demoLead } from '#lib/server/db/schema.js';
import { asRequest } from '../../../tests/support/request.ts';
import { makeMember, makeRestaurant } from '../../../tests/support/rows.ts';
import { test } from '../../../tests/support/test.ts';
import { getConsole } from './admin.remote.ts';
import { removeLead } from './leads/leads.remote.ts';
import { getOverview } from './restaurants/[id]/restaurant.remote.ts';

// Kit's own handler behind a remote form (`__.fn`), as the remote endpoint calls it.
type Internals = { __: { fn: (data: object, meta: object, formData: null) => Promise<object> } };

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

test('only an admin deletes a demo lead, and only the one named', async ({ db, owner, admin }) => {
  const [asked, other] = await db
    .insert(demoLead)
    .values([
      { name: 'Dana', email: 'dana@restaurant.test' },
      { name: 'Sam', email: 'sam@restaurant.test' },
    ])
    .returning();
  const remove = (user: typeof owner) =>
    asRequest({ user, isRemoteRequest: true }, () =>
      (removeLead as unknown as Internals).__.fn({ id: asked.id }, {}, null),
    );
  const left = async () => (await db.select().from(demoLead)).map((lead) => lead.id);

  await expect(remove(owner)).rejects.toMatchObject({ status: 403 });
  expect(await left()).toHaveLength(2);
  await remove(admin);
  expect(await left()).toEqual([other.id]);
  await expect(remove(admin)).resolves.toMatchObject({
    issues: [{ message: expect.stringContaining('no longer on this list') }],
  });
});
