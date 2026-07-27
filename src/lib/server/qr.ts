import { renderSVG } from 'uqr';

/**
 * QR code as an inline SVG string.
 *
 * Pinned dark-on-white (not currentColor) so codes stay scannable in dark
 * mode — many scanners reject an inverted QR. Callers are expected to render
 * it on a white backing, which supplies the required quiet zone regardless of
 * the surrounding theme.
 */
export function qrSvg(data: string): string {
  return renderSVG(data, { blackColor: '#0c0a09', whiteColor: '#ffffff' });
}
