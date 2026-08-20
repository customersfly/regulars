import { describe, expect, it, vi } from 'vitest';
import { landingPath, loginUrlFor, safeRedirect } from './redirect';

// redirect.ts imports isAdmin from ./auth, which drags better-auth and the
// database in at module scope. The mock keeps this a pure unit test — no
// Postgres, no request event.
vi.mock('./auth', () => ({
  isAdmin: (user: { role?: string | null } | undefined) => user?.role === 'admin'
}));

describe('safeRedirect', () => {
  it('passes a same-origin absolute path through', () => {
    expect(safeRedirect('/dashboard/trattoria-sole')).toBe('/dashboard/trattoria-sole');
  });

  it('rejects anything that is not an absolute path', () => {
    expect(safeRedirect(null)).toBeNull();
    expect(safeRedirect(undefined)).toBeNull();
    expect(safeRedirect('')).toBeNull();
    expect(safeRedirect('https://evil.example')).toBeNull();
    expect(safeRedirect('dashboard')).toBeNull();
  });

  it('rejects the protocol-relative and backslash open-redirect shapes', () => {
    expect(safeRedirect('//evil.example')).toBeNull();
    expect(safeRedirect('/\\evil.example')).toBeNull();
  });
});

describe('landingPath', () => {
  it('sends each role where it signs in to go', () => {
    expect(landingPath({ role: 'admin' })).toBe('/admin');
    expect(landingPath({ role: 'owner' })).toBe('/dashboard');
    expect(landingPath({ role: 'staff' })).toBe('/account');
    expect(landingPath(undefined)).toBe('/account');
  });
});

describe('loginUrlFor', () => {
  it('encodes a string path into the redirect parameter', () => {
    expect(loginUrlFor('/redeem')).toBe('/login?redirect=%2Fredeem');
  });

  it('sends the root to plain /login', () => {
    expect(loginUrlFor('/')).toBe('/login');
    expect(loginUrlFor(new URL('https://customersfly.com/'))).toBe('/login');
  });

  it('keeps an ordinary query string from a load URL', () => {
    const url = new URL('https://customersfly.com/admin/restaurants?page=2');
    expect(loginUrlFor(url)).toBe(`/login?redirect=${encodeURIComponent('/admin/restaurants?page=2')}`);
  });

  it('strips the form-action marker from a POST URL', () => {
    // Submitting `action="?/addTemplate"` with a dead session lands here; the
    // return target must not wear the marker as a GET query after sign-in.
    const url = new URL('https://customersfly.com/dashboard/s/campaigns/new?/addTemplate');
    expect(loginUrlFor(url)).toBe(
      `/login?redirect=${encodeURIComponent('/dashboard/s/campaigns/new')}`
    );
  });

  it('strips only the marker when the action URL carries real parameters', () => {
    const url = new URL('https://customersfly.com/redeem?/redeem&tab=history');
    expect(loginUrlFor(url)).toBe(`/login?redirect=${encodeURIComponent('/redeem?tab=history')}`);
  });
});
