# Contributing to regulars

Thanks for helping. Bug reports, fixes, docs and ideas are all welcome.

## Before you start

- For a bug, open an issue with the steps to reproduce it.
- For a new feature or a larger change, open an issue first so we can agree on the approach before you write the code.
- For a security problem, do not open an issue. Follow [SECURITY.md](SECURITY.md) instead.

## Set up

You need Node 26 (see `.nvmrc`). No accounts or `.env` file are needed to run it locally:

```sh
npm install
npm run dev
```

The [README](README.md#getting-started) walks through signing in, joining as a guest and running the follow-up job locally.

## Make your change

- Read [AGENTS.md](AGENTS.md) first. It holds the rules for code, copy and design, and they apply to people as much as to coding agents.
- [docs/architecture.md](docs/architecture.md) maps the modules and the functions to call.
- Keep the README, `docs/architecture.md` and `AGENTS.md` true: a change that makes one of them wrong updates it in the same pull request.
- A schema change needs its migration (`npm run db:generate`), and a new environment variable goes in `src/env.ts` and `.env.example`.
- Add or update tests for what you change.

## Check it

Run these before you open a pull request. CI runs the same checks:

```sh
npm run lint
npm run check
npm test
```

`npm run format` fixes formatting.

## Open the pull request

- Keep it to one change, and say what a user or operator would notice.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `docs:`, `chore:`).
- Fill in the pull request template.

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).

This project follows a [Code of Conduct](CODE_OF_CONDUCT.md).
