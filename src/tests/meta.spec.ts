import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { customerCsvRows, listCustomers } from '$lib/server/customers';
import { listOffers, offerCsvRows } from '$lib/server/redemptions';

import { resetDb } from './support/db';
import { FIRST_PAGE, makeCustomer, makeOffer, makeRestaurant, makeWelcome } from './support/seed';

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

/**
 * Source with comments removed, so a guard can match code rather than prose.
 * The `[^:]` guard on the line-comment pattern keeps `https://` intact.
 */
function withoutComments(source: string): string {
  return source.replaceAll(/\/\*[\s\S]*?\*\//g, '').replaceAll(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('the database driver', () => {
  it('is never asked for a transaction', () => {
    // neon-http has no interactive transactions, which is why this codebase is
    // built on compensating writes and compare-and-set. PGlite *does* support
    // them, so the test suite would happily run code that cannot work in
    // production — this is the guard that keeps that gap visible.
    //
    // Matches any *call* to something named `transaction`, not just
    // `.transaction(` — destructuring (`const { transaction } = db`) reaches
    // the same method while sliding past a dot-anchored pattern, and a guard
    // that only catches the obvious spelling is the one nobody notices has
    // stopped working.
    //
    // Comments are stripped first. Several modules explain at length why they
    // use a compensating write *instead of* a transaction, and a guard that
    // fired on the prose describing its own rationale would be deleted within
    // the week.
    const offenders = sourceFiles('src')
      .filter((file) => /\btransaction\s*\(/.test(withoutComments(readFileSync(file, 'utf8'))))
      .map((file) => file.replaceAll('\\', '/'));

    expect(offenders).toEqual([]);
  });
});

describe('the shared framework-free modules', () => {
  it('never import from $lib/server', () => {
    // `$lib/dashboard`, `$lib/wall-clock` and `$lib/sms` are shared with the
    // browser: the dashboard buckets its series client-side, and the broadcast
    // composer counts SMS septets as the owner types. A single `$lib/server`
    // import pulls the database driver into the client bundle — SvelteKit fails
    // the build, but only once someone imports the module from a component, so
    // the breakage lands on whoever adds the *next* consumer rather than on
    // whoever added the import.
    const shared = ['src/lib/dashboard', 'src/lib/wall-clock.ts', 'src/lib/sms.ts'];
    const offenders = shared
      .flatMap((path) => (statSync(path).isDirectory() ? sourceFiles(path) : [path]))
      .filter((file) => /\$lib\/server/.test(withoutComments(readFileSync(file, 'utf8'))))
      .map((file) => file.replaceAll('\\', '/'));

    expect(offenders).toEqual([]);
  });
});

describe('secrets never reach a payload', () => {
  beforeEach(resetDb);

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
      await listCustomers(rest.id, FIRST_PAGE),
      await customerCsvRows(rest.id),
      await listOffers(rest.id, FIRST_PAGE, 'all'),
      await offerCsvRows(rest.id, 'UTC')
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
