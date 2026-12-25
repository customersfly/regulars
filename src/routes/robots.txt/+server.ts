import type { RequestHandler } from './$types';

// A route, not a static file: the Sitemap line must be absolute, and the origin is the request's.
export const GET: RequestHandler = ({ url }) =>
  new Response(`User-agent: *\nDisallow:\n\nSitemap: ${url.origin}/sitemap.xml\n`, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
