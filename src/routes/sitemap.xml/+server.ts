import { SITE_URL } from '#lib/constants.js';
import type { RequestHandler } from './$types';

/**
 * The public pages a search engine should find, on the production origin.
 * Restaurant signup pages are left out: guests reach them from a table card,
 * and listing them would mean a database read per crawl. The demo is entered
 * at `/demo`; its later steps are noindex. `server.spec.ts` checks every path
 * is a page that does not ask for noindex.
 */
export const _SITEMAP_PATHS = [
  '/',
  '/restaurants',
  '/demo',
  '/contact',
  '/privacy',
  '/terms'
] as const;

export const GET: RequestHandler = () => {
  const urls = _SITEMAP_PATHS.map((path) => `  <url><loc>${SITE_URL}${path}</loc></url>`);
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;

  return new Response(body, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600'
    }
  });
};
