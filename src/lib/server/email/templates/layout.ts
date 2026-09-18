// Shared building blocks for guest and platform mail. Inline styles and tables
// only: clients strip stylesheets, Outlook's Word engine ignores border-radius
// and max-width on divs, images are blocked by default (so the name is always
// printed under the logo), and webfonts are stripped (Georgia carries the
// serif). See docs/decisions.md, "Guest emails carry the logo".

import { COMPANY_ADDRESS, SITE_NAME, SITE_URL } from '$lib/constants';
import { monogramLetter } from '$lib/monogram';

/**
 * Hex transcriptions of the app's oklch tokens in src/routes/layout.css, copied
 * by hand because email clients don't do oklch. Move these when the theme moves.
 */
export const PALETTE = {
  /** --background */
  canvas: '#f0ece5',
  /** --card */
  card: '#fefbf8',
  /** --foreground */
  ink: '#241e1a',
  /** --muted-foreground */
  muted: '#635c55',
  /** --border, and the 2px hard drop under the card */
  hairline: '#dcd6cc',
  /** --primary: the lamp, the same amber as the mark on charcoal */
  amber: '#ffc921',
  /** --primary-ink: amber dark enough to read as text or a border */
  amberInk: '#985700',
  /** --accent: a warm tint for the ticket and code blocks */
  amberTint: '#f5ecd8',
  /** --primary-foreground: text on the lamp */
  onAmber: '#241e1a'
} as const;

// Rubik is the app's face; mail clients that block webfonts get the system sans.
export const FONT_SANS = "'Rubik',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const FONT_DISPLAY = FONT_SANS;
export const FONT_MONO = 'ui-monospace,Menlo,Consolas,monospace';

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** A section heading in the display serif. `text` is plain text. */
export function heading(text: string): string {
  return `<h1 style="font-family:${FONT_DISPLAY};font-size:26px;line-height:1.1;font-weight:800;letter-spacing:-0.02em;margin:0 0 12px;color:${PALETTE.ink};">${escapeHtml(text)}</h1>`;
}

/** A body paragraph. `inner` is markup the caller has already escaped. */
export function paragraph(
  inner: string,
  opts: { muted?: boolean; small?: boolean; margin?: string } = {}
): string {
  const size = opts.small ? 13 : 15;
  const color = opts.muted ? PALETTE.muted : PALETTE.ink;
  return `<p style="font-size:${size}px;line-height:1.6;margin:${opts.margin ?? '0 0 12px'};color:${color};">${inner}</p>`;
}

/** A small muted sign-off or aside. `text` is plain text. */
export function note(text: string, margin = '0'): string {
  return paragraph(escapeHtml(text), { muted: true, small: true, margin });
}

/** The one call to action: the lamp, a full-width amber block like the app's buttons. */
export function button(href: string, label: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;"><tr>
<td align="center" bgcolor="${PALETTE.amber}" style="border-radius:14px;background:${PALETTE.amber};">
<a href="${escapeHtml(href)}" style="display:block;padding:16px 24px;font-family:${FONT_SANS};font-size:16px;font-weight:700;line-height:1.3;color:${PALETTE.onAmber};text-decoration:none;border-radius:14px;text-align:center;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

/**
 * The offer as a voucher: the description in one dashed block, the promo code
 * beneath it when there is one. No expiry line: validity lives in the offer text.
 */
export function offerTicket(opts: { description: string; promoCode?: string | null }): string {
  const { description, promoCode } = opts;
  const codeHtml = promoCode
    ? `
<div style="font-family:${FONT_SANS};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${PALETTE.muted};margin:14px 0 6px;">Use code at checkout</div>
<div style="font-family:${FONT_MONO};font-size:26px;font-weight:700;letter-spacing:0.15em;color:${PALETTE.ink};">${escapeHtml(promoCode)}</div>`
    : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;"><tr>
<td align="center" bgcolor="${PALETTE.amberTint}" style="border:1px dashed ${PALETTE.amberInk};border-radius:12px;background:${PALETTE.amberTint};padding:22px 20px;">
<div style="font-family:${FONT_SANS};font-size:17px;font-weight:600;line-height:1.45;color:${PALETTE.ink};">${escapeHtml(description)}</div>${codeHtml}
</td></tr></table>`;
}

/** A guest's gifts, one ticket each, as the offer page draws them. */
export function offerTickets(
  offers: Array<{ description: string; promoCode?: string | null }>
): string {
  return offers.map((offer) => offerTicket(offer)).join('\n');
}

/** A bare code in the ticket's frame — the sign-in code, which has no offer. */
export function codeBlock(code: string, label = 'Your offer code'): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;"><tr>
<td align="center" bgcolor="${PALETTE.amberTint}" style="border:1px dashed ${PALETTE.amberInk};border-radius:12px;background:${PALETTE.amberTint};padding:18px 20px;">
<div style="font-family:${FONT_SANS};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${PALETTE.muted};margin:0 0 6px;">${escapeHtml(label)}</div>
<div style="font-family:${FONT_MONO};font-size:26px;font-weight:700;letter-spacing:0.15em;color:${PALETTE.ink};">${escapeHtml(code)}</div>
</td></tr></table>`;
}

/**
 * Somebody else's words, set apart from ours, line breaks kept. `text` is plain
 * text and is escaped here; it must never take markup.
 */
export function quoteBlock(text: string, label?: string): string {
  const caption = label
    ? `<div style="font-family:${FONT_SANS};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${PALETTE.muted};margin:0 0 8px;">${escapeHtml(label)}</div>`
    : '';
  // CRLF first, or a Windows-typed message gains a stray carriage return per break.
  const body = escapeHtml(text).replaceAll('\r\n', '\n').replaceAll('\n', '<br />');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;"><tr>
<td bgcolor="${PALETTE.canvas}" style="border:1px solid ${PALETTE.hairline};border-radius:12px;background:${PALETTE.canvas};padding:18px 20px;">
${caption}<div style="font-family:${FONT_SANS};font-size:15px;line-height:1.65;color:${PALETTE.ink};">${body}</div>
</td></tr></table>`;
}

/**
 * A label/value table for the internal alerts. Labels are plain text; values
 * are markup the caller has already escaped (some carry `mailto:`/`tel:` links).
 */
export function detailRows(rows: Array<[label: string, valueHtml: string]>): string {
  const cells = rows
    .map(
      ([label, value]) =>
        `<tr><td style="color:${PALETTE.muted};padding:0 16px 0 0;white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td><td style="font-weight:600;color:${PALETTE.ink};">${value}</td></tr>`
    )
    .join('\n');
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="font-family:${FONT_SANS};font-size:15px;line-height:1.8;margin:0 0 16px;">
${cells}
</table>`;
}

/** The no-logo masthead badge, in pure HTML so it survives image blocking. */
export function monogram(name: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 14px;"><tr>
<td width="56" height="56" align="center" valign="middle" bgcolor="${PALETTE.amberTint}" style="width:56px;height:56px;border-radius:9999px;background:${PALETTE.amberTint};font-family:${FONT_DISPLAY};font-size:26px;line-height:56px;font-weight:700;color:${PALETTE.amberInk};">${escapeHtml(monogramLetter(name))}</td>
</tr></table>`;
}

function masthead(brandName: string, logoUrl: string | undefined, platform: boolean): string {
  // `width:auto; height:auto` with both maxima is the one combination that fits
  // a replaced element into 240x64 without distorting it (no `object-fit` in
  // mail). The `height` attribute is Outlook's fallback, which ignores `max-*`.
  const mark = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(brandName)}" height="64" style="display:block;margin:0 auto 14px;width:auto;height:auto;max-width:240px;max-height:64px;border:0;outline:none;text-decoration:none;" />`
    : platform
      ? ''
      : monogram(brandName);
  return `${mark}<div style="font-family:${FONT_DISPLAY};font-size:26px;line-height:1.2;font-weight:700;letter-spacing:-0.01em;color:${PALETTE.ink};">${escapeHtml(brandName)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:14px auto 0;"><tr><td width="48" height="3" bgcolor="${PALETTE.amber}" style="width:48px;height:3px;background:${PALETTE.amber};font-size:0;line-height:0;">&nbsp;</td></tr></table>`;
}

export function emailShell(opts: {
  brandName: string;
  preheader: string;
  contentHtml: string;
  unsubscribeUrl?: string;
  /** The advertiser's postal address (CAN-SPAM). Omitted or blank, CustomersFly's own. */
  postalAddress?: string;
  /** Absolute logo URL from `logoUrl()` in `$lib/server/logos`. Omitted, the monogram shows. */
  logoUrl?: string;
  /** CustomersFly's own mail: wordmark only, no "on behalf of" or "Powered by". */
  platform?: boolean;
}): string {
  const {
    brandName,
    preheader,
    contentHtml,
    unsubscribeUrl,
    postalAddress,
    logoUrl,
    platform = false
  } = opts;
  const footerLines = [
    ...(platform ? [] : [`Sent by ${SITE_NAME} on behalf of ${escapeHtml(brandName)}`]),
    escapeHtml(postalAddress || COMPANY_ADDRESS),
    ...(unsubscribeUrl
      ? [
          `<a href="${escapeHtml(unsubscribeUrl)}" style="color:${PALETTE.amberInk};text-decoration:underline;">Unsubscribe</a>`
        ]
      : [])
  ];
  const poweredBy = platform
    ? ''
    : `<div style="margin-top:10px;">Powered by <a href="${SITE_URL}" style="color:${PALETTE.muted};font-weight:600;text-decoration:none;">${SITE_NAME}</a></div>`;
  // Keeps clients from pulling body words into the inbox snippet after the preheader.
  const snippetPad = '&nbsp;&zwnj;'.repeat(30);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light" />
<meta name="supported-color-schemes" content="light" />
<title>${escapeHtml(brandName)}</title>
</head>
<body style="margin:0;padding:0;background:${PALETTE.canvas};" bgcolor="${PALETTE.canvas}">
<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:${PALETTE.canvas};">${escapeHtml(preheader)}${snippetPad}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${PALETTE.canvas}" style="background:${PALETTE.canvas};">
<tr><td align="center" style="padding:32px 12px;">
<!--[if mso]><table role="presentation" width="520" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${PALETTE.card}" style="max-width:520px;background:${PALETTE.card};border:1px solid ${PALETTE.hairline};border-radius:16px;">
<tr><td align="center" style="padding:32px 32px 0;">
${masthead(brandName, logoUrl, platform)}
</td></tr>
<tr><td style="padding:24px 32px 32px;font-family:${FONT_SANS};font-size:15px;line-height:1.6;color:${PALETTE.ink};">
${contentHtml}
</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
<tr><td align="center" style="padding:18px 16px 0;font-family:${FONT_SANS};font-size:12px;line-height:1.7;color:${PALETTE.muted};">
${footerLines.join('<br />')}
${poweredBy}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}

/** Plain-text footer mirroring emailShell's, appended to each email's text body. */
export function textFooter(
  brandName: string,
  unsubscribeUrl?: string,
  postalAddress?: string
): string {
  const lines = [
    `Sent by CustomersFly on behalf of ${brandName}`,
    postalAddress || COMPANY_ADDRESS
  ];
  if (unsubscribeUrl) lines.push(`Unsubscribe: ${unsubscribeUrl}`);
  return `\n\n---\n${lines.join('\n')}`;
}
