import { expect, it, vi } from 'vitest';
import { setEnv } from '../../../tests/support/env.ts';
import type * as Send from './send.ts';

// The suite swaps this module for a double (setup.ts); this spec checks the real one.
const { sendEmail } = await vi.importActual<typeof Send>('#lib/server/email/send.js');

it('calls no provider without RESEND_API_KEY, and says so', async () => {
	setEnv({ RESEND_API_KEY: '' });
	const fetch = vi.spyOn(globalThis, 'fetch');
	const outcome = await sendEmail({ to: 'a@example.com', subject: 'Hi', html: '', text: 'Hi' });
	expect(outcome).toEqual({ status: 'unconfigured' });
	expect(fetch).not.toHaveBeenCalled();
	fetch.mockRestore();
});
