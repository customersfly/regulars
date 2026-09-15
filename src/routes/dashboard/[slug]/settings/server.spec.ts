import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { resetDb } from '../../../../tests/support/db';
import { makeMember, makeRestaurant, makeUser } from '../../../../tests/support/seed';
import { actions, load } from './+page.server';

/**
 * The owner's own settings. Two things are guarded here: that every entry
 * point — the load and every action — re-checks the membership named in the
 * URL (a POST runs no parent load, so the layout's guard is not in the way),
 * and that the logo's replace order is store-new → point-row → delete-old, so
 * a failure can never leave the row referencing an object that is already gone.
 */

type Bucket = { put: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };

function fakeBucket(): Bucket {
  return { put: vi.fn(async () => undefined), delete: vi.fn(async () => undefined) };
}

function pngFile(bytes = 16): File {
  return new File([new Uint8Array(bytes)], 'logo.png', { type: 'image/png' });
}

function eventFor(
  user: unknown,
  slug: string,
  opts: { file?: File | null; bucket?: Bucket | null; fields?: Record<string, string> } = {}
) {
  const form = new FormData();
  if (opts.file) form.set('logo', opts.file);
  for (const [k, v] of Object.entries(opts.fields ?? {})) form.set(k, v);
  const platform =
    opts.bucket === null ? undefined : { env: { UPLOADS: opts.bucket ?? fakeBucket() } };
  return {
    locals: { user },
    params: { slug },
    url: new URL(`https://test.local/dashboard/${slug}/settings`),
    request: { formData: async () => form },
    platform
  } as unknown as Parameters<typeof load>[0] & Parameters<typeof actions.uploadLogo>[0];
}

/** SvelteKit's `error`/`redirect` throw; this reads what they threw. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number; location?: string };
  }
}

async function logoKeyOf(id: string) {
  const [row] = await db
    .select({ logoKey: restaurant.logoKey })
    .from(restaurant)
    .where(eq(restaurant.id, id));
  return row?.logoKey;
}

describe('/dashboard/[slug]/settings', () => {
  beforeEach(resetDb);

  describe('load', () => {
    it('hands a member their restaurant, its logo, ordering site and reply address', async () => {
      const rest = await makeRestaurant({ logoKey: 'old.png', contactEmail: 'hello@bella.test' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const data = (await load(eventFor(owner, rest.slug))) as {
        slug: string;
        logoKey: string | null;
        orderingUrl: string;
        contactEmail: string;
        sendingAddress: string;
        logoAccept: string;
      };

      expect(data.slug).toBe(rest.slug);
      expect(data.logoKey).toBe('old.png');
      expect(data.orderingUrl).toBe(rest.orderingUrl);
      expect(data.contactEmail).toBe('hello@bella.test');
      // The From address the page shows beside it, from `.env.test`'s
      // EMAIL_FROM. Read from the environment rather than hardcoded in the
      // page, so a deployment that changes it cannot leave the page describing
      // a header it no longer sends.
      expect(data.sendingAddress).toBe('vip@test.local');
      expect(data.logoAccept).toContain('image/png');
    });

    it('hands the page an empty string, not null, when no reply address is set', async () => {
      // The field is bound to it; `null` would render the string "null".
      const rest = await makeRestaurant({ contactEmail: null });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const data = (await load(eventFor(owner, rest.slug))) as { contactEmail: string };

      expect(data.contactEmail).toBe('');
    });

    it("refuses another restaurant's settings", async () => {
      const mine = await makeRestaurant();
      const theirs = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, mine.id);

      expect((await thrownBy(() => load(eventFor(owner, theirs.slug))))?.status).toBe(404);
    });

    it('hands an admin any restaurant, membership or not', async () => {
      // An admin is an owner of every restaurant on this surface (decisions.md §38).
      const rest = await makeRestaurant({ logoKey: 'old.png' });
      const admin = await makeUser({ role: 'admin' });

      const data = (await load(eventFor(admin, rest.slug))) as {
        slug: string;
        logoKey: string | null;
      };

      expect(data.slug).toBe(rest.slug);
      expect(data.logoKey).toBe('old.png');
    });

    it('sends a signed-out visitor to the login page', async () => {
      const rest = await makeRestaurant();
      const thrown = await thrownBy(() => load(eventFor(undefined, rest.slug)));
      expect(thrown?.status).toBe(302);
      expect(thrown?.location).toContain('/login');
    });

    it('is not for the staff login', async () => {
      const rest = await makeRestaurant();
      const staff = await makeUser({ role: 'staff' });
      await makeMember(staff.id, rest.id);
      expect((await thrownBy(() => load(eventFor(staff, rest.slug))))?.status).toBe(403);
    });
  });

  describe('saveOrderingUrl', () => {
    async function orderingUrlOf(id: string) {
      const [row] = await db
        .select({ orderingUrl: restaurant.orderingUrl })
        .from(restaurant)
        .where(eq(restaurant.id, id));
      return row?.orderingUrl;
    }

    it('lets a member point their offer links at a new ordering site', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = await actions.saveOrderingUrl(
        eventFor(owner, rest.slug, { fields: { orderingUrl: 'https://order.new.test/menu' } })
      );

      expect(result).toEqual({ orderingSaved: true });
      expect(await orderingUrlOf(rest.id)).toBe('https://order.new.test/menu');
    });

    it('validates exactly like the admin form: required, absolute http(s)', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const empty = (await actions.saveOrderingUrl(
        eventFor(owner, rest.slug, { fields: { orderingUrl: '' } })
      )) as { status: number; data: { orderingMessage: string } };
      expect(empty.status).toBe(400);

      const relative = (await actions.saveOrderingUrl(
        eventFor(owner, rest.slug, { fields: { orderingUrl: 'order.new.test' } })
      )) as { status: number; data: { orderingMessage: string } };
      expect(relative.status).toBe(400);
      expect(relative.data.orderingMessage).toContain('full http(s) address');

      // Neither attempt moved the stored value.
      expect(await orderingUrlOf(rest.id)).toBe(rest.orderingUrl);
    });

    it('lets an in-store-only restaurant clear the link, and no other', async () => {
      // No door lands there, so an empty box is a real state rather than a
      // mistake — the same rule the admin form applies. A restaurant with the
      // online door keeps the requirement.
      const counter = await makeRestaurant({ redemption: 'in-store' });
      const owner = await makeUser();
      await makeMember(owner.id, counter.id);

      const cleared = await actions.saveOrderingUrl(
        eventFor(owner, counter.slug, { fields: { orderingUrl: '' } })
      );
      expect(cleared).toEqual({ orderingSaved: true });
      expect(await orderingUrlOf(counter.id)).toBeNull();

      // Present but broken is still refused in every mode.
      const broken = (await actions.saveOrderingUrl(
        eventFor(owner, counter.slug, { fields: { orderingUrl: 'order.new.test' } })
      )) as { status: number };
      expect(broken.status).toBe(400);

      const both = await makeRestaurant({ redemption: 'both' });
      await makeMember(owner.id, both.id);
      const refused = (await actions.saveOrderingUrl(
        eventFor(owner, both.slug, { fields: { orderingUrl: '' } })
      )) as { status: number };
      expect(refused.status).toBe(400);
      expect(await orderingUrlOf(both.id)).toBe(both.orderingUrl);
    });

    it('will not save onto another restaurant', async () => {
      // A POST runs no parent load, so the action's own requireMembership is
      // the whole guard.
      const mine = await makeRestaurant();
      const theirs = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, mine.id);

      const thrown = await thrownBy(() =>
        actions.saveOrderingUrl(
          eventFor(owner, theirs.slug, { fields: { orderingUrl: 'https://hijacked.test' } })
        )
      );

      expect(thrown?.status).toBe(404);
      expect(await orderingUrlOf(theirs.id)).toBe(theirs.orderingUrl);
    });
  });

  describe('saveContactEmail', () => {
    async function contactEmailOf(id: string) {
      const [row] = await db
        .select({ contactEmail: restaurant.contactEmail })
        .from(restaurant)
        .where(eq(restaurant.id, id));
      return row?.contactEmail;
    }

    it('points guest replies at a new address, lower-cased like the admin form', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = await actions.saveContactEmail(
        eventFor(owner, rest.slug, { fields: { contactEmail: '  Hello@Bella.TEST ' } })
      );

      expect(result).toEqual({ contactSaved: true, cleared: false });
      expect(await contactEmailOf(rest.id)).toBe('hello@bella.test');
    });

    it('lets an owner clear it, and says which way it went', async () => {
      // A real state the rest of the system handles — `setupGaps` lists it as
      // a gap, the templates omit the header — so refusing a blank here would
      // invent a requirement the admin form does not have and would trap an
      // owner who typed the wrong address. `cleared` is what lets the page say
      // "replies now reach nobody" instead of "saved".
      const rest = await makeRestaurant({ contactEmail: 'old@bella.test' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = await actions.saveContactEmail(
        eventFor(owner, rest.slug, { fields: { contactEmail: '   ' } })
      );

      expect(result).toEqual({ contactSaved: true, cleared: true });
      expect(await contactEmailOf(rest.id)).toBeNull();
    });

    it('rejects an address that is not one, and keeps the stored value', async () => {
      const rest = await makeRestaurant({ contactEmail: 'old@bella.test' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = (await actions.saveContactEmail(
        eventFor(owner, rest.slug, { fields: { contactEmail: 'not-an-address' } })
      )) as { status: number; data: { contactMessage: string } };

      expect(result.status).toBe(400);
      expect(result.data.contactMessage).toContain('valid email address');
      expect(await contactEmailOf(rest.id)).toBe('old@bella.test');
    });

    it('will not save onto another restaurant', async () => {
      // A POST runs no parent load, so the action's own requireMembership is
      // the whole guard.
      const mine = await makeRestaurant();
      const theirs = await makeRestaurant({ contactEmail: 'theirs@bella.test' });
      const owner = await makeUser();
      await makeMember(owner.id, mine.id);

      const thrown = await thrownBy(() =>
        actions.saveContactEmail(
          eventFor(owner, theirs.slug, { fields: { contactEmail: 'hijacked@evil.test' } })
        )
      );

      expect(thrown?.status).toBe(404);
      expect(await contactEmailOf(theirs.id)).toBe('theirs@bella.test');
    });
  });

  describe('saveAccent', () => {
    async function accentOf(id: string) {
      const [row] = await db
        .select({ accent: restaurant.accent })
        .from(restaurant)
        .where(eq(restaurant.id, id));
      return row?.accent;
    }

    it('stores a known ink, and stores the house amber as no choice at all', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      expect(
        await actions.saveAccent(eventFor(owner, rest.slug, { fields: { accent: 'navy' } }))
      ).toEqual({ accentSaved: true });
      expect(await accentOf(rest.id)).toBe('navy');

      // "Never chose" and "chose the default" are one state, not two that look
      // identical and diverge the day the default changes.
      await actions.saveAccent(eventFor(owner, rest.slug, { fields: { accent: 'amber' } }));
      expect(await accentOf(rest.id)).toBeNull();
    });

    it('refuses a colour that is not on the measured list, and keeps the stored one', async () => {
      // A free value could not be promised to hold AA on the guest cream.
      const rest = await makeRestaurant({ accent: 'forest' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = (await actions.saveAccent(
        eventFor(owner, rest.slug, { fields: { accent: '#ff00ff' } })
      )) as { status: number; data: { accentMessage: string } };

      expect(result.status).toBe(400);
      expect(await accentOf(rest.id)).toBe('forest');
    });

    it('will not save onto another restaurant', async () => {
      const mine = await makeRestaurant();
      const theirs = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, mine.id);

      const thrown = await thrownBy(() =>
        actions.saveAccent(eventFor(owner, theirs.slug, { fields: { accent: 'plum' } }))
      );

      expect(thrown?.status).toBe(404);
      expect(await accentOf(theirs.id)).toBeNull();
    });
  });

  describe('uploadLogo', () => {
    it('stores the file, points the row at it, then deletes the old object — in that order', async () => {
      const rest = await makeRestaurant({ logoKey: 'old.png' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);
      const bucket = fakeBucket();
      const order: string[] = [];
      bucket.put.mockImplementation(async () => {
        order.push('put');
      });
      bucket.delete.mockImplementation(async () => {
        order.push(`delete:${await logoKeyOf(rest.id)}`);
      });

      const result = await actions.uploadLogo(
        eventFor(owner, rest.slug, { file: pngFile(), bucket })
      );

      expect(result).toEqual({ uploaded: true });
      const key = await logoKeyOf(rest.id);
      expect(key).toMatch(/\.png$/);
      expect(key).not.toBe('old.png');
      expect(bucket.put).toHaveBeenCalledWith(key, expect.anything(), {
        httpMetadata: { contentType: 'image/png' }
      });
      expect(bucket.delete).toHaveBeenCalledWith('old.png');
      // The delete saw the row already pointing at the new key.
      expect(order).toEqual(['put', `delete:${key}`]);
    });

    it('rejects a file that is not a raster image, without touching the bucket', async () => {
      const rest = await makeRestaurant({ logoKey: 'old.png' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);
      const bucket = fakeBucket();
      const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });

      const result = await actions.uploadLogo(eventFor(owner, rest.slug, { file: svg, bucket }));

      expect(result).toMatchObject({ status: 400 });
      expect(bucket.put).not.toHaveBeenCalled();
      expect(await logoKeyOf(rest.id)).toBe('old.png');
    });

    it('asks for a file when none was chosen', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = await actions.uploadLogo(eventFor(owner, rest.slug, { file: null }));

      expect(result).toMatchObject({ status: 400, data: { message: 'Choose an image first.' } });
    });

    it('reports an unconfigured bucket rather than pretending', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = await actions.uploadLogo(
        eventFor(owner, rest.slug, { file: pngFile(), bucket: null })
      );

      expect(result).toMatchObject({ status: 500 });
      expect(await logoKeyOf(rest.id)).toBeNull();
    });

    it('will not upload onto another restaurant', async () => {
      const mine = await makeRestaurant();
      const theirs = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, mine.id);
      const bucket = fakeBucket();

      const thrown = await thrownBy(() =>
        actions.uploadLogo(eventFor(owner, theirs.slug, { file: pngFile(), bucket }))
      );

      expect(thrown?.status).toBe(404);
      expect(bucket.put).not.toHaveBeenCalled();
    });
  });

  describe('removeLogo', () => {
    it('clears the column and then deletes the object', async () => {
      const rest = await makeRestaurant({ logoKey: 'old.png' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);
      const bucket = fakeBucket();
      let keyAtDelete: string | null | undefined = 'unset';
      bucket.delete.mockImplementation(async () => {
        keyAtDelete = await logoKeyOf(rest.id);
      });

      const result = await actions.removeLogo(eventFor(owner, rest.slug, { bucket }));

      expect(result).toEqual({ removed: true });
      expect(await logoKeyOf(rest.id)).toBeNull();
      expect(bucket.delete).toHaveBeenCalledWith('old.png');
      expect(keyAtDelete).toBeNull();
    });

    it('is a no-op when there is nothing to remove', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);
      const bucket = fakeBucket();

      const result = await actions.removeLogo(eventFor(owner, rest.slug, { bucket }));

      expect(result).toEqual({ removed: true });
      expect(bucket.delete).not.toHaveBeenCalled();
    });
  });
});
