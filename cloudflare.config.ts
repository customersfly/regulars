import { bindings, defineConfig } from 'cf/config';

// A pull request's preview (`cf previews deploy`) runs on a copy of the database, so it gets
// its own bucket and no queue: the queue's consumer posts to the production app.
export default defineConfig(({ isPreview }) => ({
  worker: {
    name: 'regulars',
    // From 2026-08-04 this date also turns on nodejs_compat, which `pg` and SvelteKit need.
    compatibilityDate: '2026-12-10',
    observability: { enabled: true },
    env: {
      UPLOADS: bindings.r2({ name: isPreview ? 'regulars-uploads-preview' : 'regulars-uploads' }),

      // Campaign batches (`src/lib/server/queue.ts`); the jobs Worker in workers/jobs consumes
      // them. Delete this binding and campaigns send inline instead. No cron triggers here:
      // they live in workers/jobs.
      ...(isPreview ? {} : { SENDS: bindings.queue({ name: 'regulars-sends' }) }),

      // Optional: pool Postgres connections near the Worker. With this binding the app
      // connects through Hyperdrive and ignores DATABASE_URL.
      // HYPERDRIVE: bindings.hyperdrive({ id: '<your Hyperdrive config id>' })
    },
  },
}));
