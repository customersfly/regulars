import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE_URL } from '#lib/constants.js';
import { GET, _SITEMAP_PATHS } from './+server';

describe('GET /sitemap.xml', () => {
  it('lists every public page on the production origin', async () => {
    const res = await GET({} as Parameters<typeof GET>[0]);

    expect(res.headers.get('content-type')).toBe('application/xml; charset=utf-8');
    const locs = [...(await res.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(([, loc]) => loc);
    expect(locs).toEqual(_SITEMAP_PATHS.map((path) => `${SITE_URL}${path}`));
  });

  it.each(_SITEMAP_PATHS)('names %s, a page that does not ask for noindex', (path) => {
    const page = join('src/routes/(site)', path, '+page.svelte');

    expect(existsSync(page)).toBe(true);
    expect(readFileSync(page, 'utf8')).not.toMatch(/\bnoindex\b/);
  });
});
