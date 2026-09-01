import { describe, expect, it } from 'vitest';
import { signSvix } from '../../tests/support/svix-sign';
import { svixHeaders, verifySvixSignature } from './svix';

const SECRET = 'whsec_dGVzdC13ZWJob29rLXNlY3JldC0zMi1ieXRlcy1sb25nISE=';
const BODY = JSON.stringify({ type: 'email.delivered', data: { email_id: 're_1' } });
const NOW = new Date('2026-07-22T12:00:00Z');
const AT = Math.floor(NOW.getTime() / 1000);

/**
 * The signatures here are minted independently with node:crypto (see
 * svix-sign.ts) rather than by this module — a verifier checked against its
 * own signer agrees with itself however wrong both are.
 */
describe('verifySvixSignature', () => {
  it('accepts a correctly signed payload', async () => {
    const headers = signSvix({ secret: SECRET, body: BODY, timestamp: AT });
    expect(await verifySvixSignature({ secret: SECRET, headers, body: BODY, now: NOW })).toBe(true);
  });

  it('accepts a secret written without the whsec_ prefix', async () => {
    const bare = SECRET.slice('whsec_'.length);
    const headers = signSvix({ secret: bare, body: BODY, timestamp: AT });
    expect(await verifySvixSignature({ secret: bare, headers, body: BODY, now: NOW })).toBe(true);
    // ...and the prefixed and bare forms are the same key.
    expect(await verifySvixSignature({ secret: SECRET, headers, body: BODY, now: NOW })).toBe(true);
  });

  it('accepts when any one of several offered signatures matches', async () => {
    // Svix sends every valid signature during a secret rotation, so a
    // first-match-only implementation would drop events mid-rotation.
    const good = signSvix({ secret: SECRET, body: BODY, timestamp: AT });
    const headers = { ...good, signature: `v1,d3JvbmdzaWduYXR1cmU= ${good.signature}` };
    expect(await verifySvixSignature({ secret: SECRET, headers, body: BODY, now: NOW })).toBe(true);
  });

  it('ignores entries for signature versions it does not know', async () => {
    const good = signSvix({ secret: SECRET, body: BODY, timestamp: AT });
    const headers = { ...good, signature: `v2,c29tZXRoaW5nZWxzZQ== ${good.signature}` };
    expect(await verifySvixSignature({ secret: SECRET, headers, body: BODY, now: NOW })).toBe(true);
  });

  it('refuses a signature made with a different secret', async () => {
    const headers = signSvix({
      secret: 'whsec_b3RoZXItc2VjcmV0LWVudGlyZWx5LTMyLWJ5dGVz',
      body: BODY,
      timestamp: AT
    });
    expect(await verifySvixSignature({ secret: SECRET, headers, body: BODY, now: NOW })).toBe(
      false
    );
  });

  it('refuses when the body has been altered after signing', async () => {
    const headers = signSvix({ secret: SECRET, body: BODY, timestamp: AT });
    const tampered = BODY.replace('re_1', 're_2');
    expect(await verifySvixSignature({ secret: SECRET, headers, body: tampered, now: NOW })).toBe(
      false
    );
  });

  it('refuses when the id or timestamp has been altered, since both are signed', async () => {
    const headers = signSvix({ secret: SECRET, body: BODY, timestamp: AT });
    expect(
      await verifySvixSignature({
        secret: SECRET,
        headers: { ...headers, id: 'msg_someone_elses' },
        body: BODY,
        now: NOW
      })
    ).toBe(false);
    expect(
      await verifySvixSignature({
        secret: SECRET,
        headers: { ...headers, timestamp: String(AT - 1) },
        body: BODY,
        now: NOW
      })
    ).toBe(false);
  });

  it('tolerates clock skew up to five minutes, in both directions', async () => {
    const within = (offset: number) =>
      verifySvixSignature({
        secret: SECRET,
        headers: signSvix({ secret: SECRET, body: BODY, timestamp: AT + offset }),
        body: BODY,
        now: NOW
      });
    expect(await within(-299)).toBe(true);
    expect(await within(299)).toBe(true); // a webhook sender running slightly fast
    expect(await within(-301)).toBe(false); // a replayed event
    expect(await within(301)).toBe(false);
  });

  it('refuses rather than throws on malformed input', async () => {
    const good = signSvix({ secret: SECRET, body: BODY, timestamp: AT });
    const cases = [
      { ...good, signature: '' },
      { ...good, signature: 'garbage-without-a-version' },
      { ...good, timestamp: 'not-a-number' },
      { ...good, timestamp: '' },
      { ...good, id: '' }
    ];
    for (const headers of cases) {
      expect(await verifySvixSignature({ secret: SECRET, headers, body: BODY, now: NOW })).toBe(
        false
      );
    }
  });

  it('refuses when the secret is unset, so a misconfigured deploy rejects everything', async () => {
    const headers = signSvix({ secret: SECRET, body: BODY, timestamp: AT });
    expect(await verifySvixSignature({ secret: undefined, headers, body: BODY, now: NOW })).toBe(
      false
    );
    expect(await verifySvixSignature({ secret: '', headers, body: BODY, now: NOW })).toBe(false);
  });

  it('refuses rather than throws when the secret is not decodable', async () => {
    const headers = signSvix({ secret: SECRET, body: BODY, timestamp: AT });
    expect(
      await verifySvixSignature({ secret: 'whsec_!!!not base64!!!', headers, body: BODY, now: NOW })
    ).toBe(false);
  });
});

describe('svixHeaders', () => {
  it('lifts the three signature headers off a request', () => {
    const request = new Request('https://test.local/api/resend', {
      method: 'POST',
      headers: { 'svix-id': 'msg_1', 'svix-timestamp': '123', 'svix-signature': 'v1,abc' }
    });
    expect(svixHeaders(request)).toEqual({ id: 'msg_1', timestamp: '123', signature: 'v1,abc' });
  });

  it('yields nulls when they are absent, which verification then refuses', () => {
    const request = new Request('https://test.local/api/resend', { method: 'POST' });
    expect(svixHeaders(request)).toEqual({ id: null, timestamp: null, signature: null });
  });
});
