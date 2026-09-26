import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';

/**
 * HTTP interception, for the two spec files that test the provider adapters
 * themselves — where the thing under test *is* the request we build and the
 * response we map. Everything else mocks the adapter modules instead; see
 * providers.ts.
 *
 * Handlers are registered per test with `server.use(...)`; the server starts
 * with none and errors on any unhandled request, so a spec that accidentally
 * reaches the network fails loudly rather than quietly calling Resend.
 */
export const server = setupServer();

/** Runs `server` for the calling spec file, dropping each test's handlers after it. */
export function interceptRequests(): void {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());
}

export const RESEND_SEND_URL = 'https://api.resend.com/emails';
export const TWILIO_SEND_URL =
  'https://api.twilio.com/2010-04-01/Accounts/:accountSid/Messages.json';
