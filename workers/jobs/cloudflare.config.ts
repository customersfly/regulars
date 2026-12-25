import { bindings, defineConfig, triggers } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'regulars-jobs',
    entrypoint: 'src/index.ts',
    compatibilityDate: '2026-12-10',
    observability: { enabled: true },
    triggers: [
      // One message is one batch, so a batch never waits for others. One consumer at a time
      // keeps sends near 4 a second, under Resend's 10 a second, however many campaigns run.
      triggers.queue({ name: 'regulars-sends', maxBatchSize: 1, maxConcurrency: 1, maxRetries: 3 }),

      // The schedule is off by default, so a fork costs nothing until it chooses to run the
      // follow-ups. Add this line to run the hourly job at the top of every hour (UTC). See
      // README.md.
      // triggers.scheduled({ schedule: '0 * * * *' })
    ],
    env: {
      // The app Worker, by its name in the root cloudflare.config.ts.
      APP: bindings.worker({ worker: 'regulars' }),
    },

    // JOBS_SECRET is a secret on this Worker and must match the app's. See README.md.
  },
});
