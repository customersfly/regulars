# Overnight refactor log

Branch `refactor/overnight`, from `main` at `370ee52`.

## Baseline (before any change)

| Check                     | Result                                     |
| ------------------------- | ------------------------------------------ |
| `npm test`                | 106 files, 1473 tests, all passing (17.7s) |
| `npm run check`           | 3172 files, 0 errors, 0 warnings           |
| `npm run check:cron`      | clean                                      |
| `npm run lint` (Prettier) | clean                                      |
| `npm run build`           | succeeds                                   |

Lines (tracked `.ts`, `.js`, `.svelte`, `.css`, `.mjs` under `src`, `workers`, `scripts`):

| Scope                  | Lines  |
| ---------------------- | ------ |
| All                    | 63,142 |
| Source (no specs)      | 40,994 |
| Specs and test support | 21,857 |
