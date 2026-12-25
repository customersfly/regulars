import { json } from '@sveltejs/kit';
import { receiveResendWebhook } from '#lib/server/email/webhook.js';
import type { RequestHandler } from './$types';

// Resend's delivery events. The body is read as text: the signature covers the exact bytes.
export const POST: RequestHandler = async ({ request }) => {
  const status = await receiveResendWebhook(await request.text(), request.headers);
  return json(status === 200 ? { ok: true } : { error: 'Not authorized.' }, { status });
};
