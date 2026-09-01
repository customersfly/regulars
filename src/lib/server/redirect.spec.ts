import { describe, expect, it } from 'vitest';
import { landingPath, loginUrlFor, safeRedirect } from './redirect';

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

  it('rejects whitespace the URL parser deletes before resolving', () => {
    // The WHATWG parser strips tabs and newlines first, so these are all
    // "//evil.example" to a browser while starting with neither "//" nor
    // "/\" — and a tab rides a Location header intact.
    expect(safeRedirect('/\t/evil.example')).toBeNull();
    expect(safeRedirect('/\n/evil.example')).toBeNull();
    expect(safeRedirect('/\r/evil.example')).toBeNull();
    expect(safeRedirect('/\t\\evil.example')).toBeNull();
    // As it arrives in real traffic: percent-encoded in the query string.
    expect(
      safeRedirect(new URLSearchParams('redirect=%2F%09%2Fevil.example').get('redirect'))
    ).toBeNull();
  });

  it('still passes ordinary paths through the parser check', () => {
    expect(safeRedirect('/dashboard/s/campaigns/new?draft=7')).toBe(
      '/dashboard/s/campaigns/new?draft=7'
    );
    expect(safeRedirect('/redeem?code=ABC123#top')).toBe('/redeem?code=ABC123#top');
  });
});

describe('landingPath', () => {
  it('sends each role where it signs in to go', () => {
    expect(landingPath({ role: 'admin' })).toBe('/admin');
    expect(landingPath({ role: 'owner' })).toBe('/dashboard');
    // A role-less row falls through to the owner landing: /dashboard answers
    // it honestly (a chooser, or a plain 403 for an account holding nothing).
    expect(landingPath(undefined)).toBe('/dashboard');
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
    expect(loginUrlFor(url)).toBe(
      `/login?redirect=${encodeURIComponent('/admin/restaurants?page=2')}`
    );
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
