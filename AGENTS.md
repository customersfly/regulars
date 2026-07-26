# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project Overview

CustomersFly is a customer-retention system designed to help independent restaurants turn first-time guests into repeat customers.

customersfly.com is a full-stack web app built with the tech stack as described in the README.md file.

## Project Docs

Product documentation lives in `docs/`:

- `docs/product-spec.md` — product overview: the problem, vision, positioning, and delivery model.
- `docs/functional-spec.md` — the required customer flow and system functionality: signup, offers, redemption, email automation, dashboards, user roles, and hard requirements.
- `docs/decisions.md` — engineering decisions where the obvious approach was rejected for a
  non-obvious reason. **Read this before "fixing" something that looks wrong**, and add an
  entry when you make a call a future reader would otherwise undo. Notably: adding a Twilio
  webhook is not a small change (§1).

Read these before working on product features. Like this file, keep them up to date: if a change you make alters a flow, requirement, or behavior described there, update the relevant doc in the same commit.

## Environment

Runtime config is read via `$env/dynamic/private` (never `$env/static/*` — production
values live on the Cloudflare Worker, not in the build). `.env.example` documents every
variable; keep it in sync.

- `DATABASE_URL`, `ORIGIN`, `BETTER_AUTH_SECRET` — required; the app throws without the first.
- `RESEND_API_KEY`, `EMAIL_FROM`, `LEAD_NOTIFY_EMAIL` — email delivery.
- `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`,
  `TWILIO_MESSAGING_SERVICE_SID`, `TWILIO_FROM_NUMBER` — welcome SMS.

Messaging providers degrade rather than throw: with their variables unset, sends log and
return `{ ok: false }`, and the signup flow completes normally. Preview deployments
deliberately leave the Twilio variables unset.

## Agent Tooling

- You have access to the **Svelte MCP server** — use it for up-to-date Svelte 5 / SvelteKit docs and to validate generated Svelte code.
- You have access to the **shadcn-svelte skills** — use them when adding or working with UI components.
- If either isn't available in your environment, prompt the user to install them before falling back to memory.

## Use Current Docs

Several parts of this stack evolve quickly and training data is often stale — when unsure about an API, check the official docs instead of guessing.

## Git Commits & Branches

- Do **not** add the coding agent as a co-author on commits — no `Co-Authored-By` trailers, "Generated with" lines, or similar AI attribution in commit messages.
- No AI attribution in branch names either — don't prefix branches with `claude/`, `ai/`, `agent/`, or similar. Name branches after the change, e.g. `feat/user-settings` or `fix/session-expiry`.
- The same applies to PR titles and descriptions: describe the change, not the tool that made it.
- Write concise, conventional commit messages describing the change itself.
- Any non-trivial change — features, refactors, anything spanning multiple files or commits — goes on a feature branch with a PR; never push directly to `main`. Only trivial fixes may go to `main`, and only if explicitly asked.

## Keeping This File Updated

Treat AGENTS.md as living documentation. If a change you make invalidates anything here — new commands or scripts, moved directories, changed conventions, added dependencies or bindings, new env vars — update this file in the same commit. If you notice something in this file that no longer matches reality, fix it rather than working around it.
