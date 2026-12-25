import type { RequestHandler } from './$types';

/**
 * The public pages a search engine should find, on the request's own origin, so a deployment
 * needs no configured domain. Restaurant signup pages are left out: guests reach them from a
 * table card. The demo is entered at `/demo`; its later steps are noindex.
 */
const PATHS = ['/', '/demo', '/contact', '/privacy', '/terms'];

export const GET: RequestHandler = ({ url }) => {
  const urls = PATHS.map((path) => `  <url><loc>${url.origin}${path}</loc></url>`);
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
  return new Response(body, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
};
