import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { makeMember, makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { restaurantMember, user } from './db/schema.ts';
import { inviteOwner, listOwners, removeOwner } from './members.ts';

const ORIGIN = 'https://app.example.com';

test('inviting a new address makes the account, the membership and one email', async ({
  db,
  email,
}) => {
  const r = await makeRestaurant({ name: 'Luigi’s' });
  const outcome = await inviteOwner(r, { name: 'Lu', email: ' Lu@Example.com ' }, ORIGIN);
  expect(outcome).toEqual({ invited: true, email: 'lu@example.com', emailSent: true });
  expect(await listOwners(r.id)).toMatchObject([{ name: 'Lu', email: 'lu@example.com' }]);
  expect(email.sendEmail).toHaveBeenCalledOnce();
  expect(email.sendEmail.mock.calls[0][0]).toMatchObject({ to: 'lu@example.com' });
  expect(JSON.stringify(email.sendEmail.mock.calls[0][0])).toContain(`${ORIGIN}/login`);

  // Again: the same account, still one membership.
  await inviteOwner(r, { name: 'Lu', email: 'lu@example.com' }, ORIGIN);
  expect(await db.$count(user, eq(user.email, 'lu@example.com'))).toBe(1);
  expect(await db.$count(restaurantMember)).toBe(1);
});

test('an owner of somewhere else gains this restaurant; an admin is refused', async ({
  owner,
  admin,
}) => {
  const theirs = await makeRestaurant();
  await makeMember(owner, theirs);
  const r = await makeRestaurant();
  expect(await inviteOwner(r, { name: 'O', email: owner.email }, ORIGIN)).toHaveProperty(
    'invited',
    true,
  );
  expect(await listOwners(theirs.id)).toHaveLength(1);
  expect(await inviteOwner(r, { name: 'A', email: admin.email }, ORIGIN)).toMatchObject({
    problems: [['form', expect.any(String)]],
  });
  expect(await listOwners(r.id)).toMatchObject([{ email: owner.email }]);
});

test('refuses a missing name and a malformed address on their fields', async ({ db: _db }) => {
  const r = await makeRestaurant();
  expect(await inviteOwner(r, { name: ' ', email: 'nope' }, ORIGIN)).toMatchObject({
    problems: [
      ['name', expect.any(String)],
      ['email', expect.any(String)],
    ],
  });
});

test('removing an owner ends the membership and keeps the account', async ({ db, owner }) => {
  const r = await makeRestaurant();
  const other = await makeRestaurant();
  await makeMember(owner, r);
  await makeMember(owner, other);
  expect(await removeOwner(r.id, owner.id)).toBe(owner.email);
  expect(await removeOwner(r.id, owner.id)).toBeNull();
  expect(await listOwners(other.id)).toHaveLength(1);
  expect(await db.$count(user, eq(user.id, owner.id))).toBe(1);
});
