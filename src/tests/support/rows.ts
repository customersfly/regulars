import type { SessionUser } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import {
	customer,
	restaurant,
	restaurantMember,
	user,
	type Customer,
	type Restaurant
} from '#lib/server/db/schema.js';

/**
 * Row builders with plausible defaults; pass only what the test is about. They write through
 * `db()`, so the test must destructure the `db` fixture.
 */

let counter = 0;
const next = () => (counter += 1);

export async function makeUser(
	values: { email?: string; name?: string; role?: 'admin' | null } = {}
): Promise<SessionUser> {
	const n = next();
	const [row] = await db()
		.insert(user)
		.values({
			id: crypto.randomUUID(),
			email: values.email ?? `person-${n}@example.com`,
			name: values.name ?? `Person ${n}`,
			emailVerified: true,
			role: values.role ?? null
		})
		.returning();
	return { id: row.id, email: row.email, name: row.name, role: values.role ?? null };
}

export async function makeRestaurant(
	values: Partial<typeof restaurant.$inferInsert> = {}
): Promise<Restaurant> {
	const n = next();
	const [row] = await db()
		.insert(restaurant)
		.values({ name: `Test Kitchen ${n}`, slug: `test-kitchen-${n}`, ...values })
		.returning();
	return row;
}

/** Makes `owner` one of the restaurant's owners. */
export async function makeMember(owner: { id: string }, of: { id: string }): Promise<void> {
	await db().insert(restaurantMember).values({ userId: owner.id, restaurantId: of.id });
}

export async function makeCustomer(
	of: { id: string },
	values: Partial<typeof customer.$inferInsert> = {}
): Promise<Customer> {
	const n = next();
	const [row] = await db()
		.insert(customer)
		.values({
			restaurantId: of.id,
			name: `Guest ${n}`,
			email: `guest-${n}@example.com`,
			phone: `+1617555${String(n).padStart(4, '0')}`,
			emailConsentAt: new Date(),
			unsubscribeToken: crypto.randomUUID(),
			...values
		})
		.returning();
	return row;
}
