import { beforeEach, describe, expect, it, vi } from 'vitest';
import { restaurant } from '$lib/server/db/schema';
import { findRow, resetDb } from '../../../../tests/support/db';
import { formEvent, routeEvent } from '../../../../tests/support/requests';
import { thrownBy } from '../../../../tests/support/thrown';
import { makeMember, makeRestaurant, makeUser } from '../../../../tests/support/seed';
import { actions, load } from './+page.server';

// Every entry point re-checks the membership named in the URL (a POST runs no
// parent load), and the logo's replace order is store-new, point-row, delete-old.

type Bucket = { put: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };

/** A bucket whose writes are spies, so a test can see the row as each one found it. */
function spyBucket(): Bucket {
  return { put: vi.fn(async () => undefined), delete: vi.fn(async () => undefined) };
}

const pngFile = () => new File([new Uint8Array(16)], 'logo.png', { type: 'image/png' });

async function eventFor(
  user: unknown,
  slug: string,
  opts: { file?: File | null; bucket?: Bucket | null; fields?: Record<string, string> } = {}
) {
  const platform =
    opts.bucket === null ? undefined : { env: { UPLOADS: opts.bucket ?? spyBucket() } };
  return {
    ...(await routeEvent('/dashboard/[slug]/settings', {
      user,
      params: { slug },
      fields: { ...opts.fields, ...(opts.file ? { logo: opts.file } : {}) }
    })),
    platform
  } as unknown as Parameters<typeof load>[0] & Parameters<typeof actions.uploadLogo>[0];
}

const logoKeyOf = async (id: string) => (await findRow(restaurant, id)).logoKey;

describe('/dashboard/[slug]/settings', () => {
  beforeEach(resetDb);

  describe('load', () => {
    it('hands a member their ordering site and reply address', async () => {
      const rest = await makeRestaurant({ contactEmail: 'hello@bella.test' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const data = (await load(await eventFor(owner, rest.slug))) as {
        orderingUrl: string;
        contactEmail: string;
        sendingAddress: string;
        logoAccept: string;
      };

      expect(data.orderingUrl).toBe(rest.orderingUrl);
      expect(data.contactEmail).toBe('hello@bella.test');
      // `.env.test`'s EMAIL_FROM, read from the environment rather than hardcoded in the page.
      expect(data.sendingAddress).toBe('vip@test.local');
      expect(data.logoAccept).toContain('image/png');
    });

    it('hands the page an empty string, not null, when no reply address is set', async () => {
      // The field is bound to it; `null` would render the string "null".
      const rest = await makeRestaurant({ contactEmail: null });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const data = (await load(await eventFor(owner, rest.slug))) as { contactEmail: string };

      expect(data.contactEmail).toBe('');
    });

    it("refuses another restaurant's settings", async () => {
      const mine = await makeRestaurant();
      const theirs = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, mine.id);

      expect((await thrownBy(async () => load(await eventFor(owner, theirs.slug))))?.status).toBe(
        404
      );
    });

    it('hands an admin any restaurant, membership or not', async () => {
      const rest = await makeRestaurant({ contactEmail: 'hello@bella.test' });
      const admin = await makeUser({ role: 'admin' });

      const data = (await load(await eventFor(admin, rest.slug))) as { contactEmail: string };

      expect(data.contactEmail).toBe('hello@bella.test');
    });

    it('sends a signed-out visitor to the login page', async () => {
      const rest = await makeRestaurant();
      const thrown = await thrownBy(async () => load(await eventFor(undefined, rest.slug)));
      expect(thrown?.status).toBe(302);
      expect(thrown?.location).toContain('/login');
    });

    it('is not for the staff login', async () => {
      const rest = await makeRestaurant();
      const staff = await makeUser({ role: 'staff' });
      await makeMember(staff.id, rest.id);
      expect((await thrownBy(async () => load(await eventFor(staff, rest.slug))))?.status).toBe(
        403
      );
    });
  });

  describe('saveOrderingUrl', () => {
    const orderingUrlOf = async (id: string) => (await findRow(restaurant, id)).orderingUrl;

    it('lets a member point their offer links at a new ordering site', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = await actions.saveOrderingUrl(
        await eventFor(owner, rest.slug, { fields: { orderingUrl: 'https://order.new.test/menu' } })
      );

      expect(result).toEqual({ orderingSaved: true });
      expect(await orderingUrlOf(rest.id)).toBe('https://order.new.test/menu');
    });

    it('validates exactly like the admin form: required, absolute http(s)', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const empty = (await actions.saveOrderingUrl(
        await eventFor(owner, rest.slug, { fields: { orderingUrl: '' } })
      )) as { status: number; data: { orderingMessage: string } };
      expect(empty.status).toBe(400);

      const relative = (await actions.saveOrderingUrl(
        await eventFor(owner, rest.slug, { fields: { orderingUrl: 'order.new.test' } })
      )) as { status: number; data: { orderingMessage: string } };
      expect(relative.status).toBe(400);
      expect(relative.data.orderingMessage).toContain('full http(s) address');

      expect(await orderingUrlOf(rest.id)).toBe(rest.orderingUrl);
    });

    it('lets an in-store-only restaurant clear the link, and no other', async () => {
      const counter = await makeRestaurant({ redemption: 'in-store' });
      const owner = await makeUser();
      await makeMember(owner.id, counter.id);

      const cleared = await actions.saveOrderingUrl(
        await eventFor(owner, counter.slug, { fields: { orderingUrl: '' } })
      );
      expect(cleared).toEqual({ orderingSaved: true });
      expect(await orderingUrlOf(counter.id)).toBeNull();

      const broken = (await actions.saveOrderingUrl(
        await eventFor(owner, counter.slug, { fields: { orderingUrl: 'order.new.test' } })
      )) as { status: number };
      expect(broken.status).toBe(400);

      const both = await makeRestaurant({ redemption: 'both' });
      await makeMember(owner.id, both.id);
      const refused = (await actions.saveOrderingUrl(
        await eventFor(owner, both.slug, { fields: { orderingUrl: '' } })
      )) as { status: number };
      expect(refused.status).toBe(400);
      expect(await orderingUrlOf(both.id)).toBe(both.orderingUrl);
    });

    it('will not save onto another restaurant', async () => {
      const mine = await makeRestaurant();
      const theirs = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, mine.id);

      const thrown = await thrownBy(async () =>
        actions.saveOrderingUrl(
          await eventFor(owner, theirs.slug, { fields: { orderingUrl: 'https://hijacked.test' } })
        )
      );

      expect(thrown?.status).toBe(404);
      expect(await orderingUrlOf(theirs.id)).toBe(theirs.orderingUrl);
    });
  });

  describe('saveContactEmail', () => {
    const contactEmailOf = async (id: string) => (await findRow(restaurant, id)).contactEmail;

    it('points guest replies at a new address, lower-cased like the admin form', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = await actions.saveContactEmail(
        await eventFor(owner, rest.slug, { fields: { contactEmail: '  Hello@Bella.TEST ' } })
      );

      expect(result).toEqual({ contactSaved: true, cleared: false });
      expect(await contactEmailOf(rest.id)).toBe('hello@bella.test');
    });

    it('lets an owner clear it, and says which way it went', async () => {
      // `cleared` is what lets the page say "replies now reach nobody" instead of "saved".
      const rest = await makeRestaurant({ contactEmail: 'old@bella.test' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = await actions.saveContactEmail(
        await eventFor(owner, rest.slug, { fields: { contactEmail: '   ' } })
      );

      expect(result).toEqual({ contactSaved: true, cleared: true });
      expect(await contactEmailOf(rest.id)).toBeNull();
    });

    it('rejects an address that is not one, and keeps the stored value', async () => {
      const rest = await makeRestaurant({ contactEmail: 'old@bella.test' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = (await actions.saveContactEmail(
        await eventFor(owner, rest.slug, { fields: { contactEmail: 'not-an-address' } })
      )) as { status: number; data: { contactMessage: string } };

      expect(result.status).toBe(400);
      expect(result.data.contactMessage).toContain('valid email address');
      expect(await contactEmailOf(rest.id)).toBe('old@bella.test');
    });

    it('will not save onto another restaurant', async () => {
      const mine = await makeRestaurant();
      const theirs = await makeRestaurant({ contactEmail: 'theirs@bella.test' });
      const owner = await makeUser();
      await makeMember(owner.id, mine.id);

      const thrown = await thrownBy(async () =>
        actions.saveContactEmail(
          await eventFor(owner, theirs.slug, { fields: { contactEmail: 'hijacked@evil.test' } })
        )
      );

      expect(thrown?.status).toBe(404);
      expect(await contactEmailOf(theirs.id)).toBe('theirs@bella.test');
    });
  });

  describe('saveAccent', () => {
    const accentOf = async (id: string) => (await findRow(restaurant, id)).accent;

    it('stores a known ink, and stores the house amber as no choice at all', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      expect(
        await actions.saveAccent(await eventFor(owner, rest.slug, { fields: { accent: 'navy' } }))
      ).toEqual({ accentSaved: true });
      expect(await accentOf(rest.id)).toBe('navy');

      // "Never chose" and "chose the default" are one state.
      await actions.saveAccent(await eventFor(owner, rest.slug, { fields: { accent: 'amber' } }));
      expect(await accentOf(rest.id)).toBeNull();
    });

    it('refuses a colour that is not on the measured list, and keeps the stored one', async () => {
      const rest = await makeRestaurant({ accent: 'forest' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = (await actions.saveAccent(
        await eventFor(owner, rest.slug, { fields: { accent: '#ff00ff' } })
      )) as { status: number; data: { accentMessage: string } };

      expect(result.status).toBe(400);
      expect(await accentOf(rest.id)).toBe('forest');
    });

    it('will not save onto another restaurant', async () => {
      const mine = await makeRestaurant();
      const theirs = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, mine.id);

      const thrown = await thrownBy(async () =>
        actions.saveAccent(await eventFor(owner, theirs.slug, { fields: { accent: 'plum' } }))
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
      const bucket = spyBucket();
      const order: string[] = [];
      bucket.put.mockImplementation(async () => {
        order.push('put');
      });
      bucket.delete.mockImplementation(async () => {
        order.push(`delete:${await logoKeyOf(rest.id)}`);
      });

      const result = await actions.uploadLogo(
        await eventFor(owner, rest.slug, { file: pngFile(), bucket })
      );

      expect(result).toEqual({ uploaded: true });
      const key = await logoKeyOf(rest.id);
      expect(key).toMatch(/\.png$/);
      expect(key).not.toBe('old.png');
      expect(bucket.put).toHaveBeenCalledWith(key, expect.anything(), {
        httpMetadata: { contentType: 'image/png' }
      });
      expect(bucket.delete).toHaveBeenCalledWith('old.png');
      expect(order).toEqual(['put', `delete:${key}`]);
    });

    it('rejects a file that is not a raster image, without touching the bucket', async () => {
      const rest = await makeRestaurant({ logoKey: 'old.png' });
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);
      const bucket = spyBucket();
      const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });

      const result = await actions.uploadLogo(
        await eventFor(owner, rest.slug, { file: svg, bucket })
      );

      expect(result).toMatchObject({ status: 400 });
      expect(bucket.put).not.toHaveBeenCalled();
      expect(await logoKeyOf(rest.id)).toBe('old.png');
    });

    it('asks for a file when none was chosen', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = await actions.uploadLogo(await eventFor(owner, rest.slug, { file: null }));

      expect(result).toMatchObject({ status: 400, data: { message: 'Choose an image first.' } });
    });

    it('reports an unconfigured bucket rather than pretending', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);

      const result = await actions.uploadLogo(
        await eventFor(owner, rest.slug, { file: pngFile(), bucket: null })
      );

      expect(result).toMatchObject({ status: 500 });
      expect(await logoKeyOf(rest.id)).toBeNull();
    });

    it('will not upload onto another restaurant', async () => {
      const mine = await makeRestaurant();
      const theirs = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, mine.id);
      const bucket = spyBucket();

      const thrown = await thrownBy(async () =>
        actions.uploadLogo(await eventFor(owner, theirs.slug, { file: pngFile(), bucket }))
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
      const bucket = spyBucket();
      let keyAtDelete: string | null | undefined = 'unset';
      bucket.delete.mockImplementation(async () => {
        keyAtDelete = await logoKeyOf(rest.id);
      });

      const result = await actions.removeLogo(await eventFor(owner, rest.slug, { bucket }));

      expect(result).toEqual({ removed: true });
      expect(await logoKeyOf(rest.id)).toBeNull();
      expect(bucket.delete).toHaveBeenCalledWith('old.png');
      expect(keyAtDelete).toBeNull();
    });

    it('is a no-op when there is nothing to remove', async () => {
      const rest = await makeRestaurant();
      const owner = await makeUser();
      await makeMember(owner.id, rest.id);
      const bucket = spyBucket();

      const result = await actions.removeLogo(await eventFor(owner, rest.slug, { bucket }));

      expect(result).toEqual({ removed: true });
      expect(bucket.delete).not.toHaveBeenCalled();
    });
  });
});
