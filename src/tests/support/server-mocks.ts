import { vi } from 'vitest';

/**
 * The `server` project's module mocks, registered once for every spec file.
 *
 * That project runs with `isolate: false`: its workers share one module
 * registry, so an app module evaluated during one file keeps whatever provider
 * instances it captured through every file the worker runs afterwards. Mocks
 * therefore have to be suite-wide singletons — a per-file
 * `vi.mock('$lib/server/email/resend', …)` mints a fresh spy per file, and a
 * flow module cached during an earlier file stays bound to *that* file's spy,
 * so the current file's assertions watch a spy nothing calls. Worse, a file
 * that mocks fewer modules than its neighbours leaves real provider modules in
 * the shared cache; that is how a flow spec once dialed the actual Twilio API
 * from inside the suite.
 *
 * So: no spec registers its own module mock. Specs program and read these
 * instances through `emailSpy`/`smsSpy` and reset them with `resetProviders`.
 *
 * This file is NOT in the `isolated` project's setup: resend.spec and
 * twilio.spec exercise the real adapters against msw, which is only possible
 * because nothing here has replaced them.
 *
 * `$app/server` is mocked here for the same one-instance reason. Outside a
 * request SvelteKit's `getRequestEvent` throws rather than answering "none";
 * no test runs inside a request, and better-auth's sveltekit plugin treats an
 * absent event as nothing to do — so "no event" is simply the truth about the
 * test environment.
 */
vi.mock('$lib/server/email/resend', async () => (await import('./providers')).emailMock());
vi.mock('$lib/server/sms/twilio', async () => (await import('./providers')).smsMock());
vi.mock('$app/server', () => ({ getRequestEvent: () => undefined }));
