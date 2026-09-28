import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { customerCsvRows, listCustomers, listOffers, offerCsvRows } from '$lib/server/admin-lists';
import { isReservedSlug } from '$lib/server/validation';

import { ISOLATED_SPECS, TEST_FILE } from './isolated';
import { resetDb } from './support/db';
import { FIRST_PAGE, makeWelcomedOffer } from './support/seed';

/** Guards that belong to the repository rather than to any one module. */

/** Every file under `dir` whose name `keep` accepts, with forward slashes on any platform. */
function filesUnder(dir: string, keep: (name: string) => boolean, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) filesUnder(path, keep, out);
    else if (keep(entry)) out.push(path.replaceAll('\\', '/'));
  }
  return out;
}

const sourceFiles = (dir: string) =>
  filesUnder(dir, (name) => /\.(ts|svelte)$/.test(name) && !TEST_FILE.test(name));

// Every filename vitest collects, not just `*.spec.ts`: a `foo.test.ts` the
// walker cannot see is a file that runs with `isolate: false` unguarded.
const specFiles = (dir: string) => filesUnder(dir, (name) => TEST_FILE.test(name));

/**
 * Source with comments removed, so a guard can match code rather than prose.
 * The `[^:]` guard on the line-comment pattern keeps `https://` intact.
 */
function withoutComments(source: string): string {
  return source.replaceAll(/\/\*[\s\S]*?\*\//g, '').replaceAll(/(^|[^:])\/\/.*$/gm, '$1');
}

const codeOf = (file: string) => withoutComments(readFileSync(file, 'utf8'));

/**
 * Parses JSONC, the format `wrangler.jsonc` is in. `withoutComments` is not
 * safe here: it mangles string values containing `//` and leaves trailing
 * commas, so this walks the text tracking whether it is inside a string.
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
    // neon-http has no interactive transactions; PGlite does, so the suite
    // would happily run code that cannot work in production. Matches any call
    // named `transaction`, since destructuring slides past a dot-anchored pattern.
    const offenders = sourceFiles('src').filter((file) => /\btransaction\s*\(/.test(codeOf(file)));

    expect(offenders).toEqual([]);
  });
});

describe('the shared framework-free modules', () => {
  it('never import from $lib/server', () => {
    // These are shared with the browser. A `$lib/server` import pulls the
    // database driver into the client bundle, and SvelteKit only fails the
    // build once the next component consumer is added.
    const shared = [
      'src/lib/dashboard',
      'src/lib/wall-clock.ts',
      'src/lib/sms.ts',
      'src/lib/monogram.ts',
      'src/lib/guest-name.ts',
      'src/lib/redemption.ts',
      'src/lib/guest-links.ts',
      'src/lib/redeem-window.ts',
      'src/lib/offer-text.ts',
      'src/lib/slugify.ts',
      'src/lib/guest-accent.ts',
      'src/lib/format.ts',
      'src/lib/input-shapes.ts'
    ];
    const offenders = shared
      .flatMap((path) => (statSync(path).isDirectory() ? sourceFiles(path) : [path]))
      .filter((file) => /\$lib\/server/.test(codeOf(file)));

    expect(offenders).toEqual([]);
  });
});

describe('sending', () => {
  it('writes message rows and reaches Twilio only through delivery.ts', () => {
    // What a provider's answer means is decided once, in `delivery.ts`; a
    // caller that texts or writes a send's row itself is a copy waiting to
    // drift. Beyond it, only the stale-claim sweep and Resend's webhook touch
    // rows the ledger wrote. Email is not guarded: operational mail (sign-in
    // codes, alerts) is sent directly and never ledgered.
    const owners = new Set([
      'src/lib/server/delivery.ts',
      'src/lib/server/sms/twilio.ts',
      'src/lib/server/broadcast-drain.ts',
      'src/routes/api/resend/+server.ts'
    ]);
    const writes = /\bsendSms\s*\(|\.(insert|update|delete)\(\s*message\s*\)/;
    const offenders = [...sourceFiles('src/lib'), ...sourceFiles('src/routes')]
      .filter((file) => !owners.has(file))
      .filter((file) => writes.test(codeOf(file)));

    expect(offenders).toEqual([]);
    // The guard passes by finding nothing, so prove it can still find something.
    expect(writes.test(codeOf('src/lib/server/delivery.ts'))).toBe(true);
  });
});

describe('guest messages', () => {
  it('are composed only through the catalogue', () => {
    // `messages.ts` owns every guest message's links and both channels, for the
    // send, the retry, the preview and the demo alike. A caller that renders a
    // template itself is a second rendering path waiting to drift. The broadcast
    // composer may ask its text template for the room left in a segment, and
    // signup sends the resubscribe confirmation, which is no campaign message.
    const guestTemplate =
      /import\s*\{([^}]*)\}\s*from\s*'[^']*(?:sms\/templates|email\/templates\/guest)'/g;
    const allowed = new Set(['smsBodyBudget', 'confirmResubscribeEmail']);
    const offenders = sourceFiles('src')
      .filter((file) => file !== 'src/lib/server/messages.ts')
      .filter((file) =>
        [...codeOf(file).matchAll(guestTemplate)].some(([, names]) =>
          names.split(',').some((name) => name.trim() && !allowed.has(name.trim()))
        )
      );

    expect(offenders).toEqual([]);
  });
});

describe('the preview uploads fallback', () => {
  // Cloudflare has no read-only R2 binding, so these two guards are the whole
  // of what keeps a preview from writing into production's bucket. See
  // docs/decisions.md, "A preview reads uploads through".

  type Bucket = { binding: string; bucket_name: string };

  const FALLBACK = /UPLOADS_FALLBACK/;

  it('is named nowhere but the type and the one module that reads it', () => {
    // Every read goes through `getUpload`; every write names `UPLOADS` directly.
    const ALLOWED = new Set(['src/app.d.ts', 'src/lib/server/uploads.ts']);

    const offenders = sourceFiles('src')
      .filter((file) => !ALLOWED.has(file))
      .filter((file) => FALLBACK.test(codeOf(file)));

    expect(offenders).toEqual([]);

    // The guard passes by finding nothing, so prove it can still find something.
    expect(FALLBACK.test('const b = platform.env.UPLOADS_FALLBACK;')).toBe(true);
    expect(FALLBACK.test(codeOf('src/lib/server/uploads.ts'))).toBe(true);
  });

  it('is bound only on previews, and never in front of the preview bucket', () => {
    // The mistake this catches is a swapped entry that makes a preview write
    // into production's bucket: the binding named UPLOADS must stay the previews' own.
    const config = parseJsonc(readFileSync('wrangler.jsonc', 'utf8')) as {
      r2_buckets?: Bucket[];
      previews: { r2_buckets?: Bucket[] };
    };
    const byBinding = (buckets: Bucket[] = []) =>
      Object.fromEntries(buckets.map((b) => [b.binding, b.bucket_name]));

    expect(byBinding(config.r2_buckets)).toEqual({ UPLOADS: 'customersfly-uploads' });
    expect(byBinding(config.previews.r2_buckets)).toEqual({
      UPLOADS: 'customersfly-uploads-preview',
      UPLOADS_FALLBACK: 'customersfly-uploads'
    });
  });

  it('reads the config as JSONC, not as JSON with the comments rubbed out', () => {
    // wrangler accepts every one of these, so the parser has to as well.
    expect(parseJsonc('{ "a": 1, }')).toEqual({ a: 1 });
    expect(parseJsonc('{ "a": [1, 2, ], }')).toEqual({ a: [1, 2] });
    expect(parseJsonc('{ // one\n "a": 1 /* two */ }')).toEqual({ a: 1 });

    // Strings are content, not syntax.
    expect(parseJsonc('{ "p": "a//b" }')).toEqual({ p: 'a//b' });
    expect(parseJsonc('{ "p": "x/*y*/z" }')).toEqual({ p: 'x/*y*/z' });
    expect(parseJsonc('{ "p": "a,}" }')).toEqual({ p: 'a,}' });
    expect(parseJsonc('{ "u": "https://example.com" }')).toEqual({ u: 'https://example.com' });
    expect(parseJsonc('{ "p": "he said \\"hi\\" //" }')).toEqual({ p: 'he said "hi" //' });

    expect(parseJsonc(readFileSync('wrangler.jsonc', 'utf8'))).toMatchObject({
      name: 'customersfly'
    });
  });
});

describe('restaurant routes', () => {
  it('read their restaurant through restaurantOf, so a missing one always 404s', () => {
    // `authorize` lets a GET for a missing restaurant through so the load's 404
    // renders inside the app; a load or endpoint that skipped `restaurantOf`
    // would then run with no restaurant, and no authorization, at all.
    const roots = ['src/routes/admin/restaurants/[id]', 'src/routes/dashboard/[slug]'];
    const serverFile = /[\\/]\+(page\.server|layout\.server|server)\.ts$/;
    const files = roots.flatMap((root) => sourceFiles(root)).filter((f) => serverFile.test(f));
    const offenders = files.filter((file) => !/\brestaurantOf\(/.test(codeOf(file)));

    expect(files.length).toBeGreaterThan(10);
    expect(offenders).toEqual([]);
  });
});

describe('reserved slugs', () => {
  it('cover every top-level route, so no restaurant can shadow one', () => {
    // A static first segment outranks `[slug]`, so a restaurant slugged after a
    // top-level route would have its /<slug>/vip page taken over by that route.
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
    // Both are live credentials. Asserted on the real payloads, so a refactor
    // of the column lists cannot quietly reintroduce them.
    const { rest, cust, off } = await makeWelcomedOffer();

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

    // Otherwise this test would pass just as well against empty output.
    expect(payloads).toContain(cust.email);
    expect(payloads).toContain(off.items[0].description);
  });
});

describe('the migrations', () => {
  // Comments stripped: a migration has to be able to write the word CONCURRENTLY in prose.
  const migrations = () =>
    readdirSync('drizzle')
      .filter((f) => f.endsWith('.sql'))
      .map((f) => ({
        file: f,
        sql: readFileSync(join('drizzle', f), 'utf8').replaceAll(/--.*$/gm, '')
      }));

  it('never ask for CONCURRENTLY, which the runner cannot give them', () => {
    // The migrator wraps every pending migration in one transaction, and
    // Postgres refuses CREATE INDEX CONCURRENTLY inside a transaction block.
    // See docs/decisions.md, "Migrations run in one transaction".
    const offenders = migrations()
      .filter(({ sql }) => /CONCURRENTLY/i.test(sql))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });

  it('create every index with IF NOT EXISTS, so a hand-built one is a no-op', () => {
    // A large index is built by hand with CONCURRENTLY before the deploy, and
    // the migration must find it already there. `db:generate` does not emit
    // IF NOT EXISTS. The exemptions below have already run against production
    // and the list is closed: a new migration that trips this has forgotten two words.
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

    // A negative assertion passes when its pattern matches nothing at all.
    expect(UNGUARDED_INDEX.test('CREATE INDEX "x" ON "y" ("z");')).toBe(true);
    expect(UNGUARDED_INDEX.test('CREATE UNIQUE INDEX "x" ON "y" ("z");')).toBe(true);
    expect(UNGUARDED_INDEX.test('CREATE INDEX IF NOT EXISTS "x" ON "y";')).toBe(false);
    expect(UNGUARDED_INDEX.test('CREATE UNIQUE INDEX IF NOT EXISTS "x" ON "y";')).toBe(false);
  });

  it('put back any lock_timeout they set', () => {
    // `SET LOCAL` is scoped to the transaction, and every pending migration
    // shares one, so a fuse left set fails an unrelated migration five files away.
    const offenders = migrations()
      .filter(({ sql }) => /SET\s+LOCAL\s+lock_timeout\s*=\s*'/i.test(sql))
      .filter(({ sql }) => !/SET\s+LOCAL\s+lock_timeout\s*=\s*DEFAULT/i.test(sql))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });
});

describe('the shared module registry', () => {
  // The `server` project runs with `isolate: false`: one module registry per
  // worker, so a per-file mock or reset breaks whichever unrelated file the
  // worker picks up next. See docs/decisions.md, "The server vitest project
  // shares one module registry".
  const specs = () => specFiles('src').map((file) => ({ file, code: codeOf(file) }));

  const RESET_MODULES = /vi\.resetModules\s*\(/;
  // Every call that mutates the module-mock registry, matched by API name
  // rather than by specifier shape.
  const MOCK_API = /vi\.(mock|doMock|unmock|doUnmock)\s*\(/;
  // The same APIs aimed at a module the whole suite shares, however spelled.
  const SHARED_MOCK =
    /vi\.(mock|doMock|unmock|doUnmock)\s*\(\s*(?:import\s*\(\s*)?['"][^'"]*(?:resend|twilio|dynamic\/private|app\/server)[^'"]*['"]/;

  it('confines vi.resetModules to the isolated project', () => {
    // A reset in the shared registry strands real modules in the cache for
    // every later file. Files that need one go in ISOLATED_SPECS instead.
    const listed = new Set(ISOLATED_SPECS);
    const offenders = specs()
      .filter(({ file, code }) => RESET_MODULES.test(code) && !listed.has(file))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });

  it('keeps every isolated entry real', () => {
    // A renamed file would leave a stale entry while the renamed spec runs unisolated.
    const byFile = new Map(specs().map(({ file, code }) => [file, code]));
    const stale = ISOLATED_SPECS.filter((entry) => !RESET_MODULES.test(byFile.get(entry) ?? ''));

    expect(stale).toEqual([]);
  });

  it('keeps the mock registry out of server-project specs entirely', () => {
    // `mock`/`doMock` mints a per-file instance that cached app modules never
    // call; `unmock`/`doUnmock` strands real modules in the cache. Use
    // `setEnv` and the provider spies, or move the spec to the isolated project.
    const listed = new Set(ISOLATED_SPECS);
    const offenders = specs()
      .filter(({ file, code }) => MOCK_API.test(code) && !listed.has(file))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });

  it('lets no spec, isolated included, re-mock a suite-shared module', () => {
    // Even isolated, the adapters must stay real for msw and the environment
    // must keep coming from the setup.ts mock.
    const offenders = specs()
      .filter(({ code }) => SHARED_MOCK.test(code))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });

  it('has patterns that can still match', () => {
    // The probes are concatenated because this file scans itself: a verbatim
    // spelling in a string literal here would be the guard's first offender.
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

    // The walker's own reach: every spelling the include glob collects.
    expect(TEST_FILE.test('offers.spec.ts')).toBe(true);
    expect(TEST_FILE.test('offers.test.ts')).toBe(true);
    expect(TEST_FILE.test('offers.spec.js')).toBe(true);
    expect(TEST_FILE.test('offers.test.js')).toBe(true);
    expect(TEST_FILE.test('offers.ts')).toBe(false);
  });
});

describe('the fallback error page', () => {
  it('spells the contact address as CONTACT_EMAIL does', async () => {
    // It is static HTML and cannot import the constant.
    const { CONTACT_EMAIL } = await import('$lib/constants');
    expect(readFileSync('src/error.html', 'utf8')).toContain(CONTACT_EMAIL);
  });

  it('still carries both placeholders and a way home', () => {
    // `src/error.html` is a static template served for errors raised inside
    // `handle`, and SvelteKit says nothing if a placeholder goes missing.
    const html = readFileSync('src/error.html', 'utf8');

    expect(html).toContain('%sveltekit.status%');
    expect(html).toContain('%sveltekit.error.message%');
    expect(html).toMatch(/<a\b[^>]*\bhref="\/"/);
  });
});

describe('the cron schedules', () => {
  it('are spelled the same in the cron Worker and its wrangler config', () => {
    // The Worker matches `controller.cron` against these literals. Edit one file
    // without the other and every schedule falls to the `default:` branch, which
    // only logs: all scheduled sending stops with no error anywhere.
    const config = parseJsonc(readFileSync('workers/cron/wrangler.jsonc', 'utf8')) as {
      triggers: { crons: string[] };
    };
    const source = readFileSync('workers/cron/src/index.ts', 'utf8');
    // `\r?` because a Windows checkout may carry CRLF line endings.
    const inCode = [...source.matchAll(/^const [A-Z_]+ = '([^']+)';\r?$/gm)].map((m) => m[1]);

    expect(inCode.length).toBeGreaterThan(0);
    expect([...inCode].sort()).toEqual([...config.triggers.crons].sort());
  });
});

describe('the house style', () => {
  // AGENTS.md "Copy and design". Markup comments may say anything, so the copy
  // guards read code without them.
  const withoutMarkupComments = (source: string) =>
    withoutComments(source.replaceAll(/<!--[\s\S]*?-->/g, ''));
  const svelteFiles = filesUnder('src', (name) => name.endsWith('.svelte'));
  const copyFiles = [...svelteFiles, ...sourceFiles('src/lib'), ...sourceFiles('src/routes')];
  const offenders = (files: string[], pattern: RegExp) =>
    files.filter((file) => pattern.test(withoutMarkupComments(readFileSync(file, 'utf8'))));

  it('has one focus ring, drawn by the base layer, which no component overrides', () => {
    // `layout.css` draws `:focus-visible` for everything; `focus-ring-within` covers a
    // box whose control is hidden or stretched. A per-component ring drifts, and the
    // old `ring-ring/50` was 1.4:1 on the light ground.
    // Also `has-[a:focus-visible]:ring-3`, where the state sits inside a bracket.
    const override = /(?:focus|focus-visible|focus-within)\]?:(?:ring|outline|border-ring)/;
    expect(offenders(svelteFiles, override)).toEqual([]);
  });

  it('keeps em dashes out of user-facing copy', () => {
    // `sms.ts` maps the character away before a text is measured.
    const allowed = new Set(['src/lib/sms.ts']);
    const files = [...copyFiles, 'src/error.html'].filter((file) => !allowed.has(file));
    expect(offenders(files, /\u2014/)).toEqual([]);
  });

  it('writes without the stock words of generated copy', () => {
    // String.raw: in a plain template literal `\b` is a backspace, and the
    // guard matched nothing.
    const stock = new RegExp(
      String.raw`\b(${[
        'seamless(ly)?',
        'effortless(ly)?',
        'elevate',
        'unlock',
        'unleash',
        'supercharge',
        'empower(ing)?',
        'streamline',
        'leverage',
        'robust',
        'game[- ]changer',
        'delight(ful)?',
        'all-in-one',
        'delve',
        'cutting-edge',
        'revolutioni[sz]e',
        'world-class',
        'best-in-class',
        'state-of-the-art',
        'next-level',
        'turnkey',
        'oops',
        'something went wrong',
        "in today['’]s",
        'say goodbye to',
        'look no further',
        "let['’]s get started"
      ].join('|')})\b`,
      'i'
    );
    // Every rendered email, as `email/rendered.spec.ts` keeps them.
    const emails = ['src/lib/server/email/__snapshots__/rendered.spec.ts.snap'];
    expect(offenders([...copyFiles, ...emails, 'src/error.html'], stock)).toEqual([]);
  });

  it('draws with the tokens, not raw palette colours', () => {
    // White stays white in the dark behind a QR code, which must scan.
    const white = new Set([
      'src/lib/components/admin/qr-code-panel.svelte',
      'src/routes/admin/restaurants/[id]/qr/+page.svelte',
      'src/routes/dashboard/[slug]/+page.svelte'
    ]);
    // Printed objects keep their literal palettes (AGENTS.md).
    const printed = (file: string) =>
      file.includes('/components/pitch/') ||
      file.endsWith('signup-preview.svelte') ||
      file.endsWith('sign-in-art.svelte');
    const raw =
      /\b(?:bg|text|border|fill|stroke|ring|outline|from|to|via)-(?:black|(?:red|blue|green|yellow|amber|orange|purple|indigo|violet|pink|rose|emerald|teal|cyan|sky|lime|slate|gray|zinc|neutral|stone)-\d{2,3})\b/;
    const files = svelteFiles.filter((file) => !printed(file));
    expect(offenders(files, raw)).toEqual([]);
    expect(
      offenders(
        files.filter((file) => !white.has(file)),
        /\b(?:bg|text|border)-white\b/
      )
    ).toEqual([]);
  });

  it('keeps grey and amber text off the tinted surfaces they fail on', () => {
    // Measured in layout.spec's terms: the caption grey is 4.3-4.5:1 on peach and
    // lilac, the amber ink 3.8:1 there and 4.3:1 on muted. On those grounds text
    // is the foreground (the handbook's tiles use `text-foreground/80`).
    const classLists = (source: string) =>
      source.match(/class(?:Name)?=(?:"[^"]*"|\{[^}]*\})/g) ?? [];
    const failing = svelteFiles.filter((file) =>
      classLists(withoutMarkupComments(readFileSync(file, 'utf8'))).some(
        (list) =>
          (/\bbg-(?:peach|lilac)\b/.test(list) &&
            /\btext-(?:muted-foreground|primary-ink)\b/.test(list)) ||
          (/\bbg-muted\b/.test(list) && /\btext-primary-ink\b/.test(list))
      )
    );
    expect(failing).toEqual([]);
  });

  it('adds no ambient motion or decoration', () => {
    // No hover lifts, pings, blur, gradient text or gradient fills.
    const ambient =
      /\b(?:hover:scale-|hover:-translate-y|animate-ping|backdrop-blur|bg-clip-text|bg-(?:linear|gradient|radial|conic)-)/;
    expect(offenders(svelteFiles, ambient)).toEqual([]);
  });

  it('sets captions and small copy with the type scale, not by hand', () => {
    // `text-caption` is 13px, `text-small` 15px (layout.css).
    expect(offenders(copyFiles, /text-\[(?:13px|15px|0\.8125rem|0\.9375rem)\]/)).toEqual([]);
  });
});
