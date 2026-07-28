import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { customerCsvRows, listCustomers } from '$lib/server/customers';
import { listOffers, offerCsvRows } from '$lib/server/redemptions';
import { DEFAULT_PER_PAGE } from '$lib/server/paging';
import { resetDb } from './support/db';
import { makeCustomer, makeOffer, makeRestaurant, makeWelcome } from './support/seed';

/**
 * Guards that belong to the repository rather than to any one module.
 */

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|svelte)$/.test(entry) && !/\.spec\.ts$/.test(entry)) out.push(path);
  }
  return out;
}

describe('the database driver', () => {
  it('is never asked for a transaction', () => {
    // neon-http has no interactive transactions, which is why this codebase is
    // built on compensating writes and compare-and-set. PGlite *does* support
    // them, so the test suite would happily run code that cannot work in
    // production — this is the guard that keeps that gap visible.
    const offenders = sourceFiles('src')
      .filter((file) => /\.transaction\(/.test(readFileSync(file, 'utf8')))
      .map((file) => file.replaceAll('\\', '/'));

    expect(offenders).toEqual([]);
  });
});

describe('secrets never reach a payload', () => {
  beforeEach(resetDb);

  const page = { page: 1, perPage: DEFAULT_PER_PAGE, offset: 0 };

  it('keeps the unsubscribe token and the offer token out of every admin list and export', async () => {
    // Both are live credentials: the unsubscribe token is the entire
    // authentication for the public opt-out page, and the offer token is the
    // guest's own offer URL. Asserted behaviourally, on the real payloads, so
    // a refactor of the column lists cannot quietly reintroduce them.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });

    const payloads = JSON.stringify([
      await listCustomers(rest.id, page),
      await customerCsvRows(rest.id),
      await listOffers(rest.id, page, 'all'),
      await offerCsvRows(rest.id)
    ]);

    expect(cust.unsubscribeToken).toBeTruthy();
    expect(off.token).toBeTruthy();
    expect(payloads).not.toContain(cust.unsubscribeToken);
    expect(payloads).not.toContain(off.token);

    // Meanwhile the things that are meant to be there, are — otherwise this
    // test would pass just as well against empty output.
    expect(payloads).toContain(cust.email);
    expect(payloads).toContain(off.code);
  });
});
