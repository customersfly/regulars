# Decision Log

Engineering decisions whose *reasoning* outlives the diff — the ones where the obvious
approach was rejected for a non-obvious reason, and where a future reader would otherwise
"fix" it back. Behavior belongs in `functional-spec.md`; this is why the code is shaped the
way it is.

Newest last. Each entry: what was decided, what forced it, what it costs, and what would
change the answer.

---

## 1. No Twilio webhooks (no status callback, no inbound handler)

**Decided:** July 2026, with the welcome SMS.

Twilio offers two webhooks we would normally want:

- **Status callback** — delivery updates as they happen: `queued` → `sent` → `delivered`, or
  `undelivered`/`failed` with an error code.
- **Inbound handler** — messages sent *to* our number: `STOP`, `HELP`, or a guest replying
  with a question.

We use neither, and adding one is not a small change.

### What forces this

Twilio posts server-to-server as `application/x-www-form-urlencoded` with **no `Origin`
header** — there is no browser involved, so there is no origin to send. SvelteKit rejects
precisely that shape. From `internal_respond` in
`node_modules/@sveltejs/kit/src/runtime/server/respond.js`:

```js
const forbidden =
  is_form_content_type(request) &&
  (request.method === 'POST' || ...) &&
  request_origin !== url.origin &&
  (!request_origin || !options.csrf_trusted_origins.includes(request_origin));
```

The `!request_origin` clause is the problem: **a missing origin is treated as hostile**.
Three details make this worse than it first appears.

1. **It runs before routing** — before `reroute`, before the `handle` hook, before SvelteKit
   has resolved which route this is. There is no per-route exemption and no hook early
   enough to intercept it.
2. **`csrf.trustedOrigins` cannot help.** It is an allowlist of origins, and Twilio sends
   none. There is nothing to add to the list. (`csrf.checkOrigin` still exists but is
   deprecated in favour of `trustedOrigins: ['*']`.)
3. **It is skipped in dev** (`if (!__SVELTEKIT_DEV__)`). A webhook endpoint therefore works
   perfectly under `npm run dev` and returns 403 in production — the failure only appears
   after deploy.

The only route through is `csrf: { trustedOrigins: ['*'] }` in `vite.config.ts`, which
disables the check for the **whole application**, plus a hand-written replacement in
`hooks.server.ts` that exempts `/api/twilio/*` and re-implements the framework's logic for
everything else. That converts a framework security control protecting every form in the app
— signup, redeem, login, account, unsubscribe — into code we own and must keep correct
indefinitely. Disproportionate for a feature that currently fires on one demo restaurant.

### What we do instead

**STOP still works — Twilio handles it.** The Messaging Service performs opt-out management
at its own layer: it auto-replies, adds the number to a block list, and blocks later sends.
A subsequent send to that number fails at *create* time with error **21610**, which we catch
synchronously and cache as `customer.smsOptedOutAt`. Compliance does not depend on the
webhook.

**Delivery is inspectable, not automated.** `offer.welcomeSmsSid` stores the Twilio message
SID so any send can be looked up in the Twilio console. `offer.welcomeSmsError` records
create-time failures.

### What it costs

**Twilio accepting a message is not delivery.** Carrier filtering (30007) and unverified
toll-free sender rejection (30032) are `3xxxx` *delivery* errors that arrive **after** the
API call returns. They never reach us. So `welcomeSmsSentAt` can be stamped and
`welcomeSmsError` left empty for a message a carrier silently dropped — which is exactly the
state to expect while a toll-free number is still pending verification.

We also receive no inbound replies other than the STOP handling above. A guest texting back
a question reaches nobody.

### Known live discrepancy

A status callback URL (`https://customersfly.com/api/twilio/status`) **is** configured on the
Messaging Service in the Twilio console, pointing at an endpoint that does not exist. A
callback set there applies to every message through the service — it does not need the
per-message `StatusCallback` parameter, which we don't send.

Expect **error 11200 (HTTP retrieval failure)** against every message in the Twilio debugger.
This is noise, not breakage: status callbacks are fire-and-forget and a failing one has no
effect on delivery. Note the request fails with **403, not 404** — the CSRF check above runs
before routing, so it never reaches the missing route.

Left in place deliberately, so the decision can be made once toll-free verification clears
and we know whether automated delivery tracking is actually wanted. Resolve it by either
building the endpoint (below) or clearing the URL from the Messaging Service — and from the
phone number configuration, if it was set in both places.

### What would change the answer

SMS moving beyond the demo, or delivery rates being wanted on the owner dashboard. At that
point do the `hooks.server.ts` work properly:

- Disable the built-in check with `trustedOrigins: ['*']` and replicate it in a `handle`
  hook, sequenced first, exempting only `/api/twilio/*`.
- Validate `X-Twilio-Signature` on every exempted endpoint — HMAC-SHA1 over the full URL
  plus sorted POST parameters, keyed with the account **auth token** (not an API key
  secret), compared in constant time. Once CSRF is off for those paths, the signature *is*
  the authentication.
- Test against the built worker, not the dev server: `wrangler dev` runs with
  `__SVELTEKIT_DEV__` false, so the production CSRF behavior is reproducible locally. Also
  re-check that a normal cross-origin form POST still 403s — that is the regression the
  hand-written replacement must not introduce.
