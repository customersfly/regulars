# AGENTS.md

regulars is open-source guest retention for restaurants. Start with [README.md](README.md) for
setup and commands, then [docs/architecture.md](docs/architecture.md) for the module map and the
signatures to call. Keep both, and this file, true: a change that makes any of them wrong updates
them in the same change. So does a change to what guests receive or what an operator does: the
in-app handbook (`src/lib/components/handbook/`, at `/admin/handbook`) states those steps, and the
landing page and pitch deck (`src/lib/components/{landing,pitch}/`) make product claims. Timings
come from `#lib/stages.ts`, never a copy. A new environment variable goes in `src/env.ts` and
`.env.example`.

Most of this stack had a recent major version (SvelteKit 3, Svelte 5, TypeScript 7, Drizzle 1.0,
Better Auth 1.7, Tailwind 4, Vitest 5, the Cloudflare adapter 10 and the `cf` CLI), so training
data is likely stale. When unsure of an API, read the installed source in `node_modules` or the
official docs. Do not guess.

## Skills

- Use the **svelte-code-writer** and **svelte-core-bestpractices** skills whenever you write or
  edit Svelte code. Remote functions and async Svelte are on; the enhanced-img plugin is added,
  so use it for images.
- Use the **shadcn-svelte** skill whenever you add or change UI. The component source lives in
  `src/lib/components/ui` and is ours to change: add components with the CLI and edit freely.
- If a skill is missing, say so and ask the user to install it.

## Code

- Run `npm run format`, `npm run lint`, `npm run check` and `npm test` before you finish: CI runs all four.
- Small files named for what they own. Prefer deleting an abstraction to adding one.
- Comments explain a non-obvious why, in one line. No comments restating code, no banners.
- Imports use the `#lib` alias with the file extension (`#lib/server/guards.js`).
- Server logic lives in plain functions under `src/lib/server/` that take what they need as
  arguments. A `*.remote.ts` beside a page is a thin wrapper: guard, validate (valibot), call,
  return; refusals with `invalid(...)`. Reads on signed-in surfaces are `query` (a layout's own
  data and the `/dashboard` chooser are `+layout.server.ts` / `+page.server.ts` loads), writes
  `form`, `command` only where there is no form (the Places lookups).
- **Access:** the hook resolves `locals.user` and sets the security headers; it authorizes
  nothing. Every load, endpoint and remote function on
  the signed-in surfaces (`/admin`, `/dashboard`) calls `requireUser()`, `requireAdmin()`,
  `requireRestaurant(slug)` or `requireRestaurantById(id)` from `guards.ts` first; `/api/jobs/*`
  calls `authorizeJobRequest`. In a remote function the slug or id is a validated argument, never
  read from the calling page's params. Guest pages are reached by their token or slug, never by
  a session.
- **Database:** `db()` from `#lib/server/db/index.js`, Drizzle's core builder and `sql`
  templates (no relational queries). Use `db().transaction()` when two writes belong together.
  Unique indexes are the concurrency locks: a claim commits before any provider call. Read raw
  SQL with `execute(query, 'objects')`. Schema changes: edit `schema.ts`, run `npm run
  db:generate`, commit the migration. Never edit `auth.schema.ts`; run `npm run auth:schema`.
- **Sending:** only `email/send.ts` and `sms/send.ts` call the email and text providers; in a
  development build without keys they print instead (`console-transport.ts`). Guest messages are
  composed in `compose` and sent through `deliver`, the only code that inserts `message` rows. A
  loop that sends checks its `SendBudget` before each new leg and passes it to `deliver`.
- **Limits and logs:** rate-limit keys take a client address through `clientKey` and an email or
  number only through `contactKey`. Logs name a failure through `errorCode(e)` or `scrub(text)`
  (`error-code.ts`), never an error object, a provider's message or a subject whole.
- **Content security policy** (Kit's `csp` in `vite.config.ts`): scripts only from this origin
  or with the nonce, so no inline script or third-party origin without changing the policy.
- **Config:** the operator's identity is in `src/lib/brand.ts`; never write a site name, email or
  address as a literal elsewhere. Bindings are read from `cloudflare:workers` in one module each.
- **Guest routes** (`(guest)` group) carry no site chrome, errors included, and work without
  JavaScript: reads in `+page.server.ts`, writes through remote `form`s (no form actions).

## Copy and design

- No em dashes in user-facing copy, fixtures, errors, emails, texts, the handbook or the pitch
  deck. Use a full stop, comma, colon or parentheses. Code comments may use them.
- Copy is specific, plain and warm, in sentence case, without exclamation marks or stock words
  (seamless, unlock, elevate, "Something went wrong"). A button says what happens; an error says
  what to do next.
- Keep the "Lamp" look: amber is the light, one main amber call to action per screen, text on
  amber is the charcoal foreground, amber as text is `--primary-ink` only. `font-display` is Rubik
  800 with tight tracking; no serif; tracked caps only on printed objects and table heads.
- No ambient decoration (blurred colour pools, dot grids, grain, pinging dots, marquees, hover
  lifts, scroll reveals). Only the pitch deck uses `reveal`.
- Tiles are `bg-card` with `shadow-hard` on the light ground and no shadow in dark; controls
  `rounded-xl`, tiles `rounded-3xl`, big blocks `rounded-4xl`. Build from the shared components
  and pass layout classes only. Type sizes come from the scale (`text-caption`, `text-small`).
- WCAG 2.2 AA. The focus ring is the base layer's; components add none. A `Field` wires its
  description and error to its control.

## Tests

- `npm test` runs once; `npm run test:watch` watches. No network, secrets or external database.
- Specs live beside their modules. Test behaviour through the plain server functions, guards and
  rendered messages, not private helpers. Keep the suite lean: one test per rule.
- Database specs import `test` from `src/tests/support/test.ts` and destructure what they need
  (`db`, `email`, `sms`, `admin`, `owner`). Pure specs use vitest's `it`.
- The suite shares one module registry per worker (`isolate: false`): never call `vi.mock` in a
  spec. Every module swap is in `src/tests/support/setup.ts`; vary configuration with `setEnv`.
- Run server code as a request with `asRequest({ user, ... }, fn)`; build rows with the
  builders in `src/tests/support/rows.ts`. Tests never sleep.

## Git

- No AI or tool attribution anywhere: commits, PRs, code comments, docs.
- Concise Conventional Commits.
