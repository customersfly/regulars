import { error } from '@sveltejs/kit';
import { qrSvg } from './qr';
import { qrPng } from './qr-png';
import { getUpload } from './uploads';

/**
 * The signup QR and the printable card as downloads, for the admin's and the
 * owner's routes alike. Real responses with a Content-Disposition, since Safari
 * ignores `download` on `data:` URIs. Every one of them sits behind a guard,
 * so none is a shared cache's to keep. Filenames are built from slugs and
 * partner keys, which validation keeps free of quotes and newlines, so they
 * need no escaping for the header.
 */

const PRIVATE = 'private, no-store';

/** A QR code encoding `url`, as `{name}.png` or, for the card designer, `{name}.svg`. */
export async function qrFile(url: string, name: string, format: 'png' | 'svg'): Promise<Response> {
  const [body, type] =
    format === 'png'
      ? [await qrPng(url), 'image/png']
      : [qrSvg(url), 'image/svg+xml; charset=utf-8'];
  return new Response(body, {
    headers: {
      'content-type': type,
      'content-disposition': `attachment; filename="${name}.${format}"`,
      'cache-control': PRIVATE
    }
  });
}

/** `?format=png` asks for the raster; the SVG is the default. */
export function qrFormat(url: URL): 'png' | 'svg' {
  return url.searchParams.get('format') === 'png' ? 'png' : 'svg';
}

/**
 * An uploaded card PDF. Its URL names the restaurant or partner, not the
 * object, and the key behind it changes on every upload, which is the other
 * reason it is never cached.
 */
export async function cardPdfFile(
  platform: App.Platform | undefined,
  key: string,
  filename: string
): Promise<Response> {
  const env = platform?.env;
  if (!env?.UPLOADS) error(500, 'Uploads are not configured.');

  const object = await getUpload(env, key);
  if (!object) error(404, 'The card is no longer in storage.');

  return new Response(object.body as unknown as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${filename}"`,
      'x-content-type-options': 'nosniff',
      'cache-control': PRIVATE
    }
  });
}
