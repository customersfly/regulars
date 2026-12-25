// What this app uses from `cloudflare:workers`, typed by hand in DOM types: the generated
// workers types bring their own Request and stream types, which clash with the ones Kit uses.
// Under vitest the module is src/tests/support/cloudflare-workers.ts.
declare module 'cloudflare:workers' {
  export const env: {
    UPLOADS: import('#lib/server/uploads.js').UploadBucket;
    HYPERDRIVE?: { connectionString: string };
    SENDS?: import('#lib/server/queue.js').SendsQueue;
  };
  export function waitUntil(promise: Promise<unknown>): void;
}
