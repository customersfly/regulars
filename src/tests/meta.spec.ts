import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRACTICE_LANDING, RESTAURANT_LANDING } from '#lib/components/landing/sections.js';
import { CONTACT_EMAIL } from '#lib/constants.js';
import { SLUG_RE } from '#lib/input-shapes.js';
import { isReservedSlug } from '#lib/server/validation.js';

import { TEST_FILE } from './files';

/** Guards that belong to the repository rather than to any one module. */

/** Every file under `dir`, with forward slashes on any platform. */
function filesUnder(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) filesUnder(path, out);
    else out.push(path.replaceAll('\\', '/'));
  }
  return out;
}

/**
 * Source with comments removed, so a guard matches code rather than prose:
 * markup comments, then block and line comments. The `[^:]` guard on the
 * line-comment pattern keeps `https://` intact.
 */
function withoutComments(source: string): string {
  return source
    .replaceAll(/<!--[\s\S]*?-->/g, '')
    .replaceAll(/\/\*[\s\S]*?\*\//g, '')
    .replaceAll(/(^|[^:])\/\/.*$/gm, '$1');
}

interface SourceFile {
  file: string;
  /** Every filename vitest collects, not just `*.spec.ts` (see ./files). */
  spec: boolean;
  code: string;
}

/**
 * `src`, walked and read once for every guard below. Each guard filters this
 * list rather than walking and comment-stripping the tree again.
 */
const SRC: SourceFile[] = filesUnder('src')
  .filter((file) => /\.(ts|js|svelte|html)$/.test(file))
  .map((file) => ({
    file,
    spec: TEST_FILE.test(file),
    code: withoutComments(readFileSync(file, 'utf8'))
  }));

const codeOf = (file: string) => SRC.find((source) => source.file === file)!.code;

/** Non-spec TypeScript and Svelte under `dir`, or under all of `src`. */
const sources = (...dirs: string[]) =>
  SRC.filter(
    ({ file, spec }) =>
      !spec &&
      /\.(ts|svelte)$/.test(file) &&
      (dirs.length === 0 || dirs.some((dir) => file.startsWith(`${dir}/`)))
  );

const offendersOf = (files: SourceFile[], pattern: RegExp) =>
  files.filter(({ code }) => pattern.test(code)).map(({ file }) => file);

/**
 * A JSONC file, the format the wrangler configs are in: comments and trailing
 * commas dropped, then JSON. Each pattern matches a string literal first and
 * keeps it whole, so a `//` or a `,}` inside a value is content. The only
 * JSONC readers among the dependencies are TypeScript's (about 250ms to import)
 * and wrangler's (over a second); the guards that read these configs assert on
 * their values, so a misread fails them.
 */
function readJsonc(path: string): unknown {
  const COMMENT = /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  const TRAILING_COMMA = /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g;
  const keepString = (_match: string, string?: string) => string ?? '';
  return JSON.parse(
    readFileSync(path, 'utf8').replace(COMMENT, keepString).replace(TRAILING_COMMA, keepString)
  );
}

describe('the database driver', () => {
  it('is never asked for a transaction', () => {
    // neon-http has no interactive transactions; PGlite does, so the suite
    // would happily run code that cannot work in production. Matches any call
    // named `transaction`, since destructuring slides past a dot-anchored pattern.
    expect(offendersOf(sources(), /\btransaction\s*\(/)).toEqual([]);
  });
});

describe('the shared modules', () => {
  it('never import from #lib/server, by alias or by relative path', () => {
    // Every module under src/lib outside server/ may reach the browser. A
    // `#lib/server` import pulls the database driver into the client bundle,
    // and SvelteKit only fails the build once the next component consumer is added.
    const IMPORT = /\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;
    const reachesServer = (file: string, specifier: string) => {
      const target = specifier.startsWith('.')
        ? posix.join(posix.dirname(file), specifier)
        : specifier.replace(/^\#lib\//, 'src/lib/');
      return target === 'src/lib/server' || target.startsWith('src/lib/server/');
    };
    // A remote module is the exception: Kit swaps it for a fetch stub in the browser.
    const shared = sources('src/lib').filter(
      ({ file }) =>
        file.endsWith('.ts') && !file.endsWith('.remote.ts') && !file.startsWith('src/lib/server/')
    );
    const offenders = shared
      .filter(({ file, code }) =>
        [...code.matchAll(IMPORT)].some(([, specifier]) => reachesServer(file, specifier))
      )
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
    // The guard passes by finding nothing, so prove it can still find something.
    expect(shared.length).toBeGreaterThan(30);
    expect(reachesServer('src/lib/dashboard/stats.ts', '#lib/server/db/index.js')).toBe(true);
    expect(reachesServer('src/lib/components/admin/x.ts', '../../server/stages')).toBe(true);
    expect(reachesServer('src/lib/components/admin/x.ts', '../journey')).toBe(false);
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
    const writes = /\bsendSms\s*\(|\.(insert|update|delete)\(\s*(?:schema\.)?message\s*\)/;
    const files = sources('src/lib', 'src/routes').filter(({ file }) => !owners.has(file));

    expect(offendersOf(files, writes)).toEqual([]);
    expect(writes.test(codeOf('src/lib/server/delivery.ts'))).toBe(true);
    expect(writes.test('db.insert(schema.message)')).toBe(true);
  });

  it('composes guest messages only through the catalogue', () => {
    // `messages.ts` owns every guest message's links and both channels, for the
    // send, the retry, the preview and the demo alike. A caller that renders a
    // template itself is a second rendering path waiting to drift. The broadcast
    // composer may ask its text template for the room left in a segment, and
    // signup sends the resubscribe confirmation, which is no campaign message.
    const guestTemplate =
      /import\s*\{([^}]*)\}\s*from\s*'[^']*(?:sms\/templates|email\/templates\/guest)'/g;
    const allowed = new Set(['smsBodyBudget', 'confirmResubscribeEmail']);
    const offenders = sources()
      .filter(({ file }) => file !== 'src/lib/server/messages.ts')
      .filter(({ code }) =>
        [...code.matchAll(guestTemplate)].some(([, names]) =>
          names.split(',').some((name) => name.trim() && !allowed.has(name.trim()))
        )
      )
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });
});

describe('the preview uploads fallback', () => {
  // Cloudflare has no read-only R2 binding, so these two guards are the whole
  // of what keeps a preview from writing into production's bucket. See
  // docs/decisions.md, "A preview reads uploads through".

  it('is named nowhere but the type and the one module that reads it', () => {
    // Every read goes through `getUpload`; every write names `UPLOADS` directly.
    const allowed = new Set([
      'src/app.d.ts',
      'src/lib/server/uploads.ts',
      'src/tests/support/cloudflare-workers.ts'
    ]);
    const FALLBACK = /UPLOADS_FALLBACK/;

    expect(
      offendersOf(
        sources().filter(({ file }) => !allowed.has(file)),
        FALLBACK
      )
    ).toEqual([]);
    expect(FALLBACK.test(codeOf('src/lib/server/uploads.ts'))).toBe(true);
  });

  it('is read, with every other binding, only in uploads.ts', () => {
    // The adapter emulates `cloudflare:workers`; a second reader would be a second
    // place to get the write order (store, point, delete) wrong.
    const BINDINGS = /from 'cloudflare:workers'/;
    expect(offendersOf(sources(), BINDINGS)).toEqual(['src/lib/server/uploads.ts']);
  });

  it('is bound only on previews, and never in front of the preview bucket', () => {
    // The mistake this catches is a swapped entry that makes a preview write
    // into production's bucket: the binding named UPLOADS must stay the previews' own.
    type Bucket = { binding: string; bucket_name: string };
    const config = readJsonc('wrangler.jsonc') as {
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
});

describe('the remote functions', () => {
  // SvelteKit's own rule: any file with a `remote` segment is a remote module.
  const REMOTE = /(^|[/.])remote\.[^/]+$/;
  const remoteModules = () => sources().filter(({ file }) => REMOTE.test(file));

  it('export only guarded forms and commands, since the hook leaves remote calls alone', () => {
    // Deny by default: every export is built with a guard from access.ts, which
    // runs before the handler. Only a module named here may use Kit's bare `form`.
    const PUBLIC = ['src/routes/(site)/contact/contact.remote.ts'];
    const guarded = /^export const \w+ = (?:ownerForm|adminForm|adminCommand)\(/;
    const bare = /^export const \w+ = form\(/;
    const offenders = remoteModules().flatMap(({ file, code }) =>
      code
        .split('\n')
        .filter((line) => line.startsWith('export'))
        .filter((line) => !guarded.test(line) && !(PUBLIC.includes(file) && bare.test(line)))
        .map((line) => `${file}: ${line}`)
    );

    expect(remoteModules().length).toBeGreaterThan(5);
    expect(remoteModules().map(({ file }) => file)).toEqual(expect.arrayContaining(PUBLIC));
    expect(offenders).toEqual([]);
    expect(guarded.test('export const x = ownerForm(async (rest) => {')).toBe(true);
    expect(guarded.test('export { x } from "./y";')).toBe(false);
  });

  it('are the only files named with a remote segment, which Kit would read as a remote module', () => {
    expect(remoteModules().filter(({ file }) => !file.endsWith('.remote.ts'))).toEqual([]);
    expect(REMOTE.test('src/routes/x/settings.remote.spec.ts')).toBe(true);
    expect(REMOTE.test('src/tests/support/remote.ts')).toBe(true);
  });
});

describe('the routes', () => {
  it('read their restaurant through restaurantOf, so a missing one always 404s', () => {
    // `authorize` lets a GET for a missing restaurant through so the load's 404
    // renders inside the app; a load or endpoint that skipped `restaurantOf`
    // would then run with no restaurant, and no authorization, at all.
    const serverFile = /\/\+(page\.server|layout\.server|server)\.ts$/;
    const files = sources(
      'src/routes/(site)/admin/restaurants/[id]',
      'src/routes/(site)/dashboard/[slug]'
    ).filter(({ file }) => serverFile.test(file));

    expect(files.length).toBeGreaterThan(10);
    expect(
      files.filter(({ code }) => !/\brestaurantOf\(/.test(code)).map(({ file }) => file)
    ).toEqual([]);
  });

  it('are all reserved as slugs at the top level, so no restaurant can shadow one', () => {
    // A static first segment outranks `[slug]`, so a restaurant slugged after a
    // top-level route would have its /<slug>/vip page taken over by that route.
    // A name no slug can take (`sitemap.xml`) needs no reservation. A layout
    // group is no segment of the address, so its routes count as top level.
    const topLevel = (dir: string): string[] =>
      readdirSync(dir)
        .filter((entry) => statSync(join(dir, entry)).isDirectory())
        .flatMap((entry) => (/^\(.+\)$/.test(entry) ? topLevel(join(dir, entry)) : [entry]));
    const routes = topLevel('src/routes').filter((entry) => SLUG_RE.test(entry));

    expect(routes.length).toBeGreaterThan(10);
    expect(routes.filter((route) => !isReservedSlug(route))).toEqual([]);
  });
});

describe('the landing pages', () => {
  // The header, phone menu and footer link to these ids: a renamed section
  // would leave them pointing at nothing, and nothing else would say so.
  it.each([
    ['restaurant', RESTAURANT_LANDING, 'src/lib/components/landing'],
    ['practice', PRACTICE_LANDING, 'src/lib/components/practice']
  ] as const)('carry every section id the %s chrome links to', (_name, landing, dir) => {
    const markup = sources(dir)
      .map(({ code }) => code)
      .join('\n');

    for (const { id } of landing.sections) expect(markup, id).toContain(`id="${id}"`);
  });
});

describe('the migrations', () => {
  // Comments stripped: a migration has to be able to write the word CONCURRENTLY in prose.
  const migrations = readdirSync('drizzle')
    .filter((f) => f.endsWith('.sql'))
    .map((f) => ({
      file: f,
      sql: readFileSync(join('drizzle', f), 'utf8').replaceAll(/--.*$/gm, '')
    }));

  it('never ask for CONCURRENTLY, which the runner cannot give them', () => {
    // The migrator wraps every pending migration in one transaction, and
    // Postgres refuses CREATE INDEX CONCURRENTLY inside a transaction block.
    // See docs/decisions.md, "Migrations run in one transaction".
    const offenders = migrations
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

    const offenders = migrations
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
    const offenders = migrations
      .filter(({ sql }) => /SET\s+LOCAL\s+lock_timeout\s*=\s*'/i.test(sql))
      .filter(({ sql }) => !/SET\s+LOCAL\s+lock_timeout\s*=\s*DEFAULT/i.test(sql))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });
});

describe('the cron schedules', () => {
  it('are spelled the same in the cron Worker and its wrangler config', () => {
    // The Worker matches `controller.cron` against these literals. Edit one file
    // without the other and every schedule falls to the `default:` branch, which
    // only logs: all scheduled sending stops with no error anywhere.
    const config = readJsonc('workers/cron/wrangler.jsonc') as { triggers: { crons: string[] } };
    const source = readFileSync('workers/cron/src/index.ts', 'utf8');
    // `\r?` because a Windows checkout may carry CRLF line endings.
    const inCode = [...source.matchAll(/^const [A-Z_]+ = '([^']+)';\r?$/gm)].map((m) => m[1]);

    expect(inCode.length).toBeGreaterThan(0);
    expect([...inCode].sort()).toEqual([...config.triggers.crons].sort());
  });
});

describe('Google Analytics', () => {
  // A guest link is a credential, and the tag reports every URL it sees. See
  // docs/decisions.md, "Google Analytics is in the document of a marketing page".
  it('is loaded by the root layout alone, never by the shell every page shares', () => {
    const tagged = SRC.filter(({ spec, code }) => !spec && /googletagmanager|gtag\(/.test(code));

    expect(tagged.map(({ file }) => file)).toEqual(['src/routes/+layout.svelte']);
  });
});

describe('the fallback error page', () => {
  it('spells the contact address as CONTACT_EMAIL does and keeps both placeholders and a way home', () => {
    // `src/error.html` is static HTML served for errors raised inside `handle`:
    // it cannot import the constant, and SvelteKit says nothing if a placeholder
    // goes missing.
    const html = readFileSync('src/error.html', 'utf8');

    expect(html).toContain(CONTACT_EMAIL);
    expect(html).toContain('%sveltekit.status%');
    expect(html).toContain('%sveltekit.error.message%');
    expect(html).toMatch(/<a\b[^>]*\bhref="\/"/);
  });
});

describe('the shared module registry', () => {
  // The suite runs with `isolate: false`: one module registry per worker, so a
  // per-file mock or reset breaks whichever unrelated file the worker picks up
  // next. Every swap lives in setup.ts. See docs/decisions.md, "The suite
  // shares one module registry per worker".

  // Every call that mutates the module registry, matched by API name rather
  // than by specifier shape. `vi.importActual` and `vi.mocked` read it and
  // are fine.
  const REGISTRY_API = /vi\.(mock|doMock|unmock|doUnmock|resetModules|hoisted)\s*\(/;

  it('keeps the module registry out of every spec', () => {
    // `mock`/`doMock` mints a per-file instance that cached app modules never
    // call; `unmock`/`doUnmock`/`resetModules` strand real modules in the
    // cache. Use `setEnv`, the provider spies or `vi.importActual` instead.
    expect(
      offendersOf(
        SRC.filter(({ spec }) => spec),
        REGISTRY_API
      )
    ).toEqual([]);
  });

  it('has patterns that can still match', () => {
    // The probes are concatenated because this file scans itself: a verbatim
    // spelling in a string literal here would be the guard's first offender.
    for (const call of [
      'vi' + '.resetModules()',
      'vi' + ".mock('#lib/server/email/resend.js', () => ({}))",
      'vi' + ".mock('./twilio', () => ({}))",
      'vi' + ".doMock('#lib/server/sms/twilio.js', () => ({}))",
      'vi' + ".unmock('#lib/server/email/resend.js')",
      'vi' + ".doUnmock('$app/server')",
      'vi' + ".mock(import('#lib/server/email/resend.js'), () => ({}))",
      'vi' + '.hoisted(() => ({}))'
    ]) {
      expect(REGISTRY_API.test(call)).toBe(true);
    }
    expect(REGISTRY_API.test('vi' + ".importActual('./resend')")).toBe(false);
    expect(REGISTRY_API.test('vi' + '.mocked(mod)')).toBe(false);

    // The walker's own reach: every spelling the include glob collects.
    expect(TEST_FILE.test('offers.spec.ts')).toBe(true);
    expect(TEST_FILE.test('offers.test.ts')).toBe(true);
    expect(TEST_FILE.test('offers.spec.js')).toBe(true);
    expect(TEST_FILE.test('offers.test.js')).toBe(true);
    expect(TEST_FILE.test('offers.ts')).toBe(false);
  });
});

describe('the database specs', () => {
  // A spec that seeds rows is a database spec, and the `db` fixture is what
  // empties the database and resets the providers before each of its tests.
  // This is the cheap static half; `testDb` itself refuses a test that runs
  // without the fixture, whatever it imported.
  const SEEDS = /tests\/support\/(seed|scenes|db|signup|rate-limit)'/;
  const FIXTURES = /tests\/support\/test'/;
  const OLD_RESET = /\b(resetDb|resetProviders)\s*\(/;

  it('take their database and providers from the fixtures', () => {
    const specs = SRC.filter(({ spec }) => spec);
    const seeding = specs.filter(({ code }) => SEEDS.test(code));

    expect(seeding.length).toBeGreaterThan(30);
    expect(seeding.filter(({ code }) => !FIXTURES.test(code)).map(({ file }) => file)).toEqual([]);
    expect(offendersOf(specs, OLD_RESET)).toEqual([]);
  });
});

describe('the house style', () => {
  // AGENTS.md "Copy and design", read from code with its comments stripped:
  // a comment may say anything.

  const svelte = (file: string) => file.endsWith('.svelte');
  /** User-facing copy: every component, the lib and route modules, and the fallback page. */
  const copy = (file: string) =>
    svelte(file) || /^src\/(lib|routes)\/.*\.ts$/.test(file) || file === 'src/error.html';
  /** Printed objects keep their literal palettes (AGENTS.md). */
  const PRINTED = [
    'src/lib/components/pitch/',
    'src/lib/components/admin/signup-preview.svelte',
    'src/lib/components/login/sign-in-art.svelte'
  ];
  /** A class list naming every one of `classes`, spelled as a string or an expression. */
  const inOneClassList = (...classes: string[]) => {
    const all = (end: string) => classes.map((c) => `(?=[^${end}]*\\b${c}\\b)`).join('');
    return `class(?:Name)?=(?:"${all('"')}[^"]*"|\\{${all('}')}[^}]*\\})`;
  };

  // String.raw: in a plain template literal `\b` is a backspace, and the
  // guard matched nothing.
  const STOCK_WORDS = String.raw`\b(${[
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
  ].join('|')})\b`;

  it.each<{
    name: string;
    /** A line the pattern must match: a guard that matches nothing guards nothing. */
    probe: string;
    pattern: RegExp;
    files: (file: string) => boolean;
    allow?: string[];
  }>([
    {
      // `layout.css` draws `:focus-visible` for everything; `focus-ring-within` covers
      // a box whose control is hidden or stretched. A per-component ring drifts, and
      // the old `ring-ring/50` was 1.4:1 on the light ground. The optional `]` catches
      // `has-[a:focus-visible]:ring-3`, where the state sits inside a bracket.
      name: 'draws one focus ring, the base layer’s, which no component overrides',
      probe: 'class="focus-visible:ring-2"',
      pattern: /(?:focus|focus-visible|focus-within)\]?:(?:ring|outline|border-ring)/,
      files: svelte
    },
    {
      // `sms.ts` maps the character away before a text is measured.
      name: 'keeps em dashes out of user-facing copy',
      probe: 'a — b',
      pattern: /—/,
      files: copy,
      allow: ['src/lib/sms.ts']
    },
    {
      name: 'writes without the stock words of generated copy',
      probe: 'a seamless flow',
      pattern: new RegExp(STOCK_WORDS, 'i'),
      files: copy
    },
    {
      name: 'draws with the tokens, not raw palette colours',
      probe: 'class="bg-red-500"',
      pattern:
        /\b(?:bg|text|border|fill|stroke|ring|outline|from|to|via)-(?:black|(?:red|blue|green|yellow|amber|orange|purple|indigo|violet|pink|rose|emerald|teal|cyan|sky|lime|slate|gray|zinc|neutral|stone)-\d{2,3})\b/,
      files: svelte,
      allow: PRINTED
    },
    {
      // White stays white in the dark behind a QR code, which must scan.
      name: 'keeps literal white to the QR codes that must scan in the dark',
      probe: 'class="bg-white"',
      pattern: /\b(?:bg|text|border)-white\b/,
      files: svelte,
      allow: [
        ...PRINTED,
        'src/lib/components/admin/qr-code-panel.svelte',
        'src/routes/(site)/admin/restaurants/[id]/qr/+page.svelte',
        'src/routes/(site)/dashboard/[slug]/+page.svelte'
      ]
    },
    {
      // Measured in layout.spec's terms: the caption grey is 4.3-4.5:1 on peach and
      // lilac, the amber ink 3.8:1 there and 4.3:1 on muted. On those grounds text
      // is the foreground (the handbook's tiles use `text-foreground/80`).
      name: 'keeps grey and amber text off the tinted surfaces they fail on',
      probe: 'class="bg-peach text-muted-foreground"',
      pattern: new RegExp(
        `${inOneClassList('bg-(?:peach|lilac)', 'text-(?:muted-foreground|primary-ink)')}|${inOneClassList('bg-muted', 'text-primary-ink')}`
      ),
      files: svelte
    },
    {
      // No hover lifts, pings, blur, gradient text or gradient fills.
      name: 'adds no ambient motion or decoration',
      probe: 'class="hover:scale-105"',
      pattern:
        /\b(?:hover:scale-|hover:-translate-y|animate-ping|backdrop-blur|bg-clip-text|bg-(?:linear|gradient|radial|conic)-)/,
      files: svelte
    },
    {
      // `text-caption` is 13px, `text-small` 15px (layout.css). A hand-set size is
      // easy to miss in a long class list, and generated markup reaches for one.
      name: 'sets captions and small copy with the type scale, not by hand',
      probe: 'class="text-[13px]"',
      pattern: /text-\[(?:13px|15px|0\.8125rem|0\.9375rem)\]/,
      files: copy
    }
  ])('$name', ({ probe, pattern, files, allow = [] }) => {
    const covers = (entry: string, file: string) =>
      entry.endsWith('/') ? file.startsWith(entry) : file === entry;
    const allowed = (file: string) => allow.some((entry) => covers(entry, file));
    const scanned = SRC.filter(({ file, spec }) => !spec && files(file) && !allowed(file));

    expect(pattern.test(probe)).toBe(true);
    // A stale allow entry would quietly stop excusing anything.
    for (const entry of allow)
      expect(
        SRC.some(({ file }) => covers(entry, file)),
        entry
      ).toBe(true);
    expect(scanned.length).toBeGreaterThan(0);
    expect(offendersOf(scanned, pattern)).toEqual([]);
  });
});
