# Security policy

## Reporting a vulnerability

Please do not report security problems in a public issue, pull request or discussion.

Report them privately through GitHub instead: open the repository's **Security** tab and choose **Report a vulnerability**. Include what you found, the steps to reproduce it and the impact you expect.

We aim to reply within a few days and will keep you updated while we work on a fix. Once it is fixed, we are happy to credit you in the advisory unless you would rather stay anonymous.

## Supported versions

Fixes go into the latest release and the `main` branch. Older releases are not patched.

## Running your own deployment

regulars holds guests' names, email addresses and phone numbers, so if you deploy it:

- Keep secrets in Cloudflare and GitHub secrets, never in the repository. `.env` and `.dev.vars` are already ignored.
- Do not point preview deployments at your production database.
- Keep dependencies current; Dependabot is configured in `.github/dependabot.yml`.
