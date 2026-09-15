import { vi } from 'vitest';

// The `server` project's module mocks, registered once for every spec file.
// That project runs with `isolate: false` (one shared module registry), so a
// per-file `vi.mock` mints a spy that cached app modules never call, and a file
// that mocks less leaves real providers in the cache. No spec registers its
// own; see docs/decisions.md, "The server vitest project shares one module registry".
// Not in the `isolated` project's setup, where the real adapters run against msw.
vi.mock('$lib/server/email/resend', async () => (await import('./providers')).emailMock());
vi.mock('$lib/server/sms/twilio', async () => (await import('./providers')).smsMock());
vi.mock('$app/server', () => ({ getRequestEvent: () => undefined }));
