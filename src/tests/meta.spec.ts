import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { customerCsvRows, listCustomers } from '$lib/server/customers';
import { listOffers, offerCsvRows } from '$lib/server/offer-list';
import { isReservedSlug } from '$lib/server/validation';

import { ISOLATED_SPECS, TEST_FILE } from './isolated';
import { resetDb } from './support/db';
import { FIRST_PAGE, makeCustomer, makeOffer, makeRestaurant, makeWelcome } from './support/seed';

/**
 * Guards that belong to the repository rather than to any one module.
 */

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|svelte)$/.test(entry) && !TEST_FILE.test(entry)) out.push(path);
  }
  return out;
}

// Every filename vitest collects, not just the `*.spec.ts` the suite happens
// to use today: the registry guards below cover the files the runner
// *executes*, and a `foo.test.ts` the walker cannot see is a file that runs
// with `isolate: false` unguarded. `TEST_FILE` is defined next to the include
// glob in ./isolated.ts so the two sets cannot drift apart silently.
function specFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) specFiles(path, out);
    else if (TEST_FILE.test(entry)) out.push(path);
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

/**
 * Parses JSONC, which is the format `wrangler.jsonc` is actually in.
 *
 * `withoutComments` above is a regex strip written for source *prose*, and it
 * is not safe here: it mangles any string value containing `//` (its `[^:]`
 * guard covers `https://` and nothing else), and it leaves the trailing commas
 * JSONC permits and wrangler accepts. Either one makes `JSON.parse` throw a
 * syntax error out of a test that is supposed to be about R2 bindings, so the
 * failure names the wrong thing entirely.
 *
 * So this walks the text tracking whether it is inside a string literal.
 * Comments are dropped only outside strings, and only commas seen outside
 * strings are candidates for removal — a value of `"a,}"` is left alone, which
 * a second regex pass over the stripped text would not manage.
 */
function parseJsonc(source: string): unknown {
  const out: string[] = [];
  const commas: number[] = [];
  let inString = false;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      out.push(ch);
      // A backslash escapes whatever follows, the closing quote included.
      if (ch === '\\') out.push(source[++i] ?? '');
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out.push(ch);
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      out.push('\n');
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i++; // sits on the '/', and the loop's own i++ steps past it
      continue;
    }
    if (ch === ',') commas.push(out.length);
    out.push(ch);
  }

  // Blank the commas that turned out to be trailing. Walked in reverse and
  // replaced in place rather than spliced, so recorded positions stay valid.
  for (let k = commas.length - 1; k >= 0; k--) {
    let j = commas[k] + 1;
    while (j < out.length && /\s/.test(out[j])) j++;
    if (out[j] === '}' || out[j] === ']') out[commas[k]] = '';
  }

  return JSON.parse(out.join(''));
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
    const shared = [
      'src/lib/dashboard',
      'src/lib/wall-clock.ts',
      'src/lib/sms.ts',
      'src/lib/monogram.ts',
      'src/lib/guest-name.ts',
      'src/lib/redemption.ts',
      'src/lib/redeem-window.ts',
      'src/lib/offer-text.ts',
      'src/lib/slugify.ts',
      'src/lib/guest-accent.ts'
    ];
    const offenders = shared
      .flatMap((path) => (statSync(path).isDirectory() ? sourceFiles(path) : [path]))
      .filter((file) => /\$lib\/server/.test(withoutComments(readFileSync(file, 'utf8'))))
      .map((file) => file.replaceAll('\\', '/'));

    expect(offenders).toEqual([]);
  });
});

describe('the preview uploads fallback', () => {
  // A preview binds production's R2 bucket a second time so its Neon-branched
  // rows can find the objects they name (decisions.md §42). Cloudflare has no
  // read-only R2 binding, so nothing at the platform level stops that handle
  // being written to — "read-only" is a property of where the name is allowed
  // to appear, and these two guards are the whole of that enforcement.

  type Bucket = { binding: string; bucket_name: string };

  const FALLBACK = /UPLOADS_FALLBACK/;

  it('is named nowhere but the type and the one module that reads it', () => {
    // Every read goes through `getUpload`; every write names `UPLOADS`
    // directly. A route reaching for `UPLOADS_FALLBACK` itself is either
    // duplicating the read-through or — the one that matters — about to
    // `put`/`delete` into production's bucket from a preview.
    const ALLOWED = new Set(['src/app.d.ts', 'src/lib/server/uploads.ts']);

    const offenders = sourceFiles('src')
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => !ALLOWED.has(file))
      .filter((file) => FALLBACK.test(withoutComments(readFileSync(file, 'utf8'))));

    expect(offenders).toEqual([]);

    // The guard passes by finding nothing, so prove it can still find
    // something — and that the allowlisted module really does name it, which
    // is what would break if the module were renamed and the list left stale.
    expect(FALLBACK.test('const b = platform.env.UPLOADS_FALLBACK;')).toBe(true);
    expect(FALLBACK.test(withoutComments(readFileSync('src/lib/server/uploads.ts', 'utf8')))).toBe(
      true
    );
  });

  it('is bound only on preview, and never in front of the preview bucket', () => {
    // The expensive mistake this catches is not a missing fallback — that is
    // just broken images again — but a swapped or renamed entry that makes a
    // preview *write* into production's bucket. Order is not what decides it;
    // the binding named UPLOADS is, and that one must stay the preview's own.
    const config = parseJsonc(readFileSync('wrangler.jsonc', 'utf8')) as {
      r2_buckets?: Bucket[];
      env: { preview: { r2_buckets?: Bucket[] } };
    };
    const byBinding = (buckets: Bucket[] = []) =>
      Object.fromEntries(buckets.map((b) => [b.binding, b.bucket_name]));

    expect(byBinding(config.r2_buckets)).toEqual({ UPLOADS: 'customersfly-uploads' });
    expect(byBinding(config.env.preview.r2_buckets)).toEqual({
      UPLOADS: 'customersfly-uploads-preview',
      UPLOADS_FALLBACK: 'customersfly-uploads'
    });
  });

  it('reads the config as JSONC, not as JSON with the comments rubbed out', () => {
    // The guard above fails by throwing as readily as by asserting, and a
    // parse error would blame the bindings for an unrelated edit. wrangler
    // accepts every one of these, so the parser has to as well.
    expect(parseJsonc('{ "a": 1, }')).toEqual({ a: 1 });
    expect(parseJsonc('{ "a": [1, 2, ], }')).toEqual({ a: [1, 2] });
    expect(parseJsonc('{ // one\n "a": 1 /* two */ }')).toEqual({ a: 1 });

    // Strings are content, not syntax: a `//` or a `/*` inside one is data,
    // and so is a `,}` that must survive the trailing-comma pass.
    expect(parseJsonc('{ "p": "a//b" }')).toEqual({ p: 'a//b' });
    expect(parseJsonc('{ "p": "x/*y*/z" }')).toEqual({ p: 'x/*y*/z' });
    expect(parseJsonc('{ "p": "a,}" }')).toEqual({ p: 'a,}' });
    expect(parseJsonc('{ "u": "https://example.com" }')).toEqual({ u: 'https://example.com' });
    expect(parseJsonc('{ "p": "he said \\"hi\\" //" }')).toEqual({ p: 'he said "hi" //' });

    // And the real file parses, which is what the guard above depends on.
    expect(parseJsonc(readFileSync('wrangler.jsonc', 'utf8'))).toMatchObject({
      name: 'customersfly'
    });
  });
});

describe('reserved slugs', () => {
  it('cover every top-level route, so no restaurant can shadow one', () => {
    // A static first segment outranks `[slug]`, so a restaurant slugged after
    // a top-level route would have its /<slug>/vip page silently taken over by
    // that route — with printed QR codes pointing at the wrong handler
    // forever. RESERVED_SLUGS is the blocklist the signup form checks; this is
    // what keeps it in step with src/routes when the next route is added.
    const routes = readdirSync('src/routes').filter(
      (entry) => statSync(join('src/routes', entry)).isDirectory() && !entry.startsWith('[')
    );

    const missing = routes.filter((route) => !isReservedSlug(route));
    expect(missing).toEqual([]);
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
    expect(payloads).toContain(off.items[0].description);
  });
});

describe('the migrations', () => {
  // Comments stripped, for the reason the driver guard above gives: the
  // migration that explains why CONCURRENTLY is unavailable has to be able to
  // write the word. `--> statement-breakpoint` goes with them, which is what we
  // want — it is drizzle's marker, not SQL either guard cares about.
  const migrations = () =>
    readdirSync('drizzle')
      .filter((f) => f.endsWith('.sql'))
      .map((f) => ({
        file: f,
        sql: readFileSync(join('drizzle', f), 'utf8').replaceAll(/--.*$/gm, '')
      }));

  it('never ask for CONCURRENTLY, which the runner cannot give them', () => {
    // `drizzle-kit migrate` resolves to PgDialect.migrate, which wraps every
    // pending migration and every statement in one transaction — and Postgres
    // refuses CREATE INDEX CONCURRENTLY inside a transaction block. The failure
    // is not subtle in CI (the suite migrates PGlite through the same code
    // path, so it breaks here first), but it is easy to write while reading
    // Postgres documentation that assumes psql. The alternative is in
    // 0022_sequence_due_indexes.sql: build it by hand, and let IF NOT EXISTS
    // make the migration a no-op.
    const offenders = migrations()
      .filter(({ sql }) => /CONCURRENTLY/i.test(sql))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });

  it('create every index with IF NOT EXISTS, so a hand-built one is a no-op', () => {
    // The runbook in docs/provisioning.md, for an index on a table too large to
    // build under a lock, is: create it by hand with CONCURRENTLY before the
    // deploy and let the migration find it already there. That only works if
    // the migration says IF NOT EXISTS — and `db:generate` does not emit it, so
    // somebody has to add it and something has to remember. This is that
    // something, and it fires at generate time, in the pull request, while the
    // file can still be edited freely. The runbook alone would be too late: it
    // is read at deploy time, when the migration may already have been applied
    // somewhere and editing it is a lie the migrator cannot notice (§26).
    //
    // UNIQUE indexes count. Seven migrations create them, several partial, and
    // a guard blind to `CREATE UNIQUE INDEX` would wave through exactly the
    // sort of large-table index this rule exists for.
    //
    // **The exemptions are closed.** Every file below has already run against
    // production, so it cannot be edited now — that is the whole point of §26 —
    // and nothing may ever be added to this list. A new migration that trips
    // this guard has not found a tenth exception; it has forgotten two words.
    const PREDATE_THE_RULE = new Set([
      '0000_large_gravity.sql',
      '0006_offer_campaigns.sql',
      '0008_scheduled_sends.sql',
      '0009_happy_the_liberteens.sql',
      '0010_clear_otto_octavius.sql',
      '0012_fixed_daimon_hellstrom.sql',
      '0013_admin_operations.sql',
      '0017_restaurant_member.sql',
      '0018_chubby_scrambler.sql'
    ]);

    const UNGUARDED_INDEX = new RegExp(
      'CREATE[ \t\n]+(?:UNIQUE[ \t\n]+)?INDEX(?![ \t\n]+IF[ \t\n]+NOT[ \t\n]+EXISTS)',
      'i'
    );

    const offenders = migrations()
      .filter(({ file }) => !PREDATE_THE_RULE.has(file))
      .filter(({ sql }) => UNGUARDED_INDEX.test(sql))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);

    // The guard's own sanity check, and it earned its place. This is a
    // negative assertion — it passes by finding nothing — so a pattern that
    // can match nothing at all passes too, silently and forever. An earlier
    // version did exactly that: a stray control character sat where a word
    // boundary was meant, and it waved through a migration with no IF NOT
    // EXISTS while looking entirely correct in the diff.
    expect(UNGUARDED_INDEX.test('CREATE INDEX "x" ON "y" ("z");')).toBe(true);
    expect(UNGUARDED_INDEX.test('CREATE UNIQUE INDEX "x" ON "y" ("z");')).toBe(true);
    expect(UNGUARDED_INDEX.test('CREATE INDEX IF NOT EXISTS "x" ON "y";')).toBe(false);
    expect(UNGUARDED_INDEX.test('CREATE UNIQUE INDEX IF NOT EXISTS "x" ON "y";')).toBe(false);
  });

  it('put back any lock_timeout they set', () => {
    // `SET LOCAL` is scoped to the transaction, and every pending migration
    // shares one — so a fuse set by an index migration silently applies to
    // whatever else is applied in the same run, including a migration written
    // months later by someone who never saw it. Setting it is fine; leaving it
    // set is what makes an unrelated migration fail for a reason five files
    // away.
    const offenders = migrations()
      .filter(({ sql }) => /SET\s+LOCAL\s+lock_timeout\s*=\s*'/i.test(sql))
      .filter(({ sql }) => !/SET\s+LOCAL\s+lock_timeout\s*=\s*DEFAULT/i.test(sql))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });
});

describe('the shared module registry', () => {
  // The `server` project runs with `isolate: false`: one module registry per
  // worker, shared by every spec file it runs. Two spec-level habits are
  // poison in that arrangement, and both fail *elsewhere* — cached app modules
  // stay bound to a stale or duplicate instance, and the assertions that break
  // are in whichever unrelated file the worker picks up next, under file
  // orders the default run never produces. (The proving incident: one shuffled
  // seed failed 63 tests across five files that had nothing wrong with them.)
  // AGENTS.md states the rules; this is what enforces them at the offending
  // file, in the pull request that adds it.
  const specs = () =>
    specFiles('src').map((file) => ({
      file: file.replaceAll('\\', '/'),
      code: withoutComments(readFileSync(file, 'utf8'))
    }));

  const RESET_MODULES = /vi\.resetModules\s*\(/;
  // Every call that mutates the module-mock registry, in any of vitest's
  // spellings. Matched by API name rather than by specifier, so the guard does
  // not need to enumerate specifier shapes (string, `import('…')`, aliased,
  // relative) and cannot be slipped past by a new one.
  const MOCK_API = /vi\.(mock|doMock|unmock|doUnmock)\s*\(/;
  // The same APIs aimed at a module the whole suite shares, however the
  // specifier is spelled — aliased, relative, or the typed `import('…')` form.
  const SHARED_MOCK =
    /vi\.(mock|doMock|unmock|doUnmock)\s*\(\s*(?:import\s*\(\s*)?['"][^'"]*(?:resend|twilio|dynamic\/private|app\/server)[^'"]*['"]/;

  it('confines vi.resetModules to the isolated project', () => {
    // A reset in the shared registry discards the mocked modules while cached
    // app modules keep their captured imports; re-imports after it are *real*
    // modules, stranded in the cache for every later file — one such run
    // dialed the actual Twilio API from inside the suite. Files that need a
    // reset run under per-file isolation instead: add the file to
    // ISOLATED_SPECS in src/tests/isolated.ts, where the cost is explained.
    const listed = new Set(ISOLATED_SPECS);
    const offenders = specs()
      .filter(({ file, code }) => RESET_MODULES.test(code) && !listed.has(file))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });

  it('keeps every isolated entry real', () => {
    // The list is a per-file isolation tax; an entry that no longer resets
    // modules is paying it for nothing, and a renamed file would leave its
    // stale entry matching nothing while the renamed spec runs unisolated.
    const byFile = new Map(specs().map(({ file, code }) => [file, code]));
    const stale = ISOLATED_SPECS.filter((entry) => !RESET_MODULES.test(byFile.get(entry) ?? ''));

    expect(stale).toEqual([]);
  });

  it('keeps the mock registry out of server-project specs entirely', () => {
    // In the shared-registry project, the only module mocks that exist are the
    // suite-wide singletons from tests/support/server-mocks.ts and setup.ts —
    // so any registry call in a spec is one of two mistakes. `mock`/`doMock`
    // mints a per-file instance, and an app module cached during an earlier
    // file records its calls on an instance the current file never reads —
    // the assertions watch a spy nothing calls. `unmock`/`doUnmock` strips a
    // suite-wide mock, stranding real modules (the database, the providers) in
    // the cache for every file the worker runs afterwards. Vary the
    // environment with `setEnv`, program the provider singletons through
    // `emailSpy`/`smsSpy`, and move a spec that genuinely needs its own module
    // mock into the isolated project.
    const listed = new Set(ISOLATED_SPECS);
    const offenders = specs()
      .filter(({ file, code }) => MOCK_API.test(code) && !listed.has(file))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });

  it('lets no spec, isolated included, re-mock a suite-shared module', () => {
    // The isolated project contains per-file mocks safely, with one exception:
    // the modules the shared setup itself mocks. The adapters must stay real
    // there for msw, and the environment must keep coming from the same
    // setup.ts mock as everywhere else — a private `$env/dynamic/private`
    // factory is how the pre-refactor adapter specs drifted from `setEnv`.
    const offenders = specs()
      .filter(({ code }) => SHARED_MOCK.test(code))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });

  it('has patterns that can still match', () => {
    // Negative assertions pass when their pattern matches nothing at all, so
    // probe both regexes with the spellings they exist to catch. The probes
    // are concatenated because this file scans itself: a verbatim
    // `vi.resetModules()` in a string literal here would be the guard's first
    // offender.
    const reset = 'vi' + '.resetModules()';
    const mock = 'vi' + ".mock('$lib/server/email/resend', () => ({}))";
    const relative = 'vi' + ".mock('./twilio', () => ({}))";
    const envMock = 'vi' + ".mock('$env/dynamic/private', () => ({}))";
    const doMock = 'vi' + ".doMock('$lib/server/sms/twilio', () => ({}))";
    const unmock = 'vi' + ".unmock('$lib/server/email/resend')";
    const doUnmock = 'vi' + ".doUnmock('$app/server')";
    const typed = 'vi' + ".mock(import('$lib/server/email/resend'), () => ({}))";

    expect(RESET_MODULES.test(reset)).toBe(true);
    for (const call of [mock, relative, envMock, doMock, unmock, doUnmock, typed]) {
      expect(MOCK_API.test(call)).toBe(true);
      expect(SHARED_MOCK.test(call)).toBe(true);
    }
    expect(SHARED_MOCK.test('vi' + ".mock('$lib/server/db', () => ({}))")).toBe(false);
    expect(MOCK_API.test('vi' + ".mock('$lib/server/db', () => ({}))")).toBe(true);

    // The walker's own reach: every spelling the include glob collects. A
    // filename the runner executes but the walker skips is a file that runs
    // with `isolate: false` unguarded — which is how this guard started, on
    // `*.spec.ts` alone.
    expect(TEST_FILE.test('offers.spec.ts')).toBe(true);
    expect(TEST_FILE.test('offers.test.ts')).toBe(true);
    expect(TEST_FILE.test('offers.spec.js')).toBe(true);
    expect(TEST_FILE.test('offers.test.js')).toBe(true);
    expect(TEST_FILE.test('offers.ts')).toBe(false);
  });
});

describe('the fallback error page', () => {
  it('still carries both placeholders and a way home', () => {
    // `src/error.html` is what SvelteKit serves for an error raised inside
    // `handle` — the hook's 403 on /admin and /dashboard among them — and it is
    // a static template: the status and message arrive only through these two
    // placeholders, and SvelteKit says nothing if one goes missing. A page that
    // read "Something went wrong" over a literal `%sveltekit.error.message%`
    // would ship quietly, so this is the check the framework does not do.
    const html = readFileSync('src/error.html', 'utf8');

    expect(html).toContain('%sveltekit.status%');
    expect(html).toContain('%sveltekit.error.message%');
    expect(html).toMatch(/<a\b[^>]*\bhref="\/"/);
  });
});
