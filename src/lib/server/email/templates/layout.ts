// Shared building blocks for the emails a guest receives from a restaurant,
// and for CustomersFly's own platform mail. Inline styles and tables only —
// email clients strip stylesheets and most ignore `<style>`, so there is no
// Tailwind here. The same functions render the real sends and the on-screen
// previews (/demo/messages, the automation pages, the broadcast composer),
// which is what keeps those previews honest.
//
// What the clients do to this markup, and what the shell does about it:
// - Images are blocked by default in Outlook and many corporate Gmail tenants,
//   so the restaurant's name is always printed under the logo, the logo's
//   `alt` is the name, and a restaurant with no logo gets an HTML monogram
//   rather than a hosted placeholder image that would be blocked too.
// - Outlook's Word engine ignores border-radius and max-width on divs: widths
//   are attributes on tables, the amber rule is a table cell, and a square
//   badge or button is the accepted degradation.
// - There is no `object-fit`, so the logo is never cropped or stretched: it
//   fits a 240×64 box with its ratio kept (see `masthead`), not the circle the
//   signup page crops it to.
// - Webfonts (Fraunces in the app) are stripped by Gmail, Outlook and Yahoo;
//   Georgia carries the serif masthead so every client shows the same email.
// - Dark-mode clients recolour: the color-scheme metas ask Apple Mail not to,
//   and the cream/ink/amber palette keeps contrast where Gmail does anyway.
// See docs/decisions.md, "Guest emails carry the restaurant's logo".

import { COMPANY_ADDRESS, SITE_NAME, SITE_URL } from '$lib/constants';
import { monogramLetter } from '$lib/monogram';

/**
 * Hex transcriptions of the app's oklch tokens in src/routes/layout.css. Email
 * clients don't do oklch, so these are copied by hand; if the app theme moves,
 * move these with it — the drift is visible here, not silent.
 */
export const PALETTE = {
  /** --background */
  canvas: '#fcf8f3',
  /** --card */
  card: '#fffdf9',
  /** --foreground */
  ink: '#271d19',
  /** --muted-foreground */
  muted: '#726158',
  /** --border */
  hairline: '#e5ded3',
  /** --primary; the same amber as the logo */
  amber: '#f3b033',
  /** --primary-ink: amber dark enough to read as text or a border */
  amberInk: '#9d5e00',
  /** --primary at 15% over the card: badge and ticket fill */
  amberTint: '#fdf1db',
  /** --primary-foreground: text on an amber button */
  onAmber: '#20170f'
} as const;

export const FONT_SANS = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const FONT_DISPLAY = "Georgia,'Times New Roman',Times,serif";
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
  return `<h1 style="font-family:${FONT_DISPLAY};font-size:24px;line-height:1.25;font-weight:700;margin:0 0 12px;color:${PALETTE.ink};">${escapeHtml(text)}</h1>`;
}

/**
 * A body paragraph. `inner` is **markup the caller has already escaped** — it
 * is taken raw so a template can bold an expiry or link an address — so never
 * pass guest- or owner-supplied text through without `escapeHtml` first.
 */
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

/** The one call to action: a full-width amber pill, like the app's buttons. */
export function button(href: string, label: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;"><tr>
<td align="center" bgcolor="${PALETTE.amber}" style="border-radius:9999px;background:${PALETTE.amber};">
<a href="${escapeHtml(href)}" style="display:block;padding:14px 24px;font-family:${FONT_SANS};font-size:15px;font-weight:600;line-height:1.3;color:${PALETTE.onAmber};text-decoration:none;border-radius:9999px;text-align:center;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

/**
 * The offer as a voucher: the description in one dashed block, with the promo
 * code beneath it when the campaign has one — the code the guest types at the
 * restaurant's own ordering checkout. No expiry line: validity, if any, lives
 * in the offer text itself and is enforced by the restaurant's POS. The label
 * default is a literal the tests and the plain-text bodies share.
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

/**
 * A guest's gifts, one ticket each.
 *
 * Stacked rather than merged into one block: each gift has its own description
 * and its own checkout code, and a single ticket listing three codes gives a
 * guest no way to tell which belongs to which. One ticket per gift is also what
 * the offer page draws, so the message and the page it links to are the same
 * object twice (decisions.md §52).
 */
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
 * Somebody else's words, set apart from ours: a hairline-ruled block on the
 * canvas tint, with the line breaks they typed kept as `<br />`. `text` is
 * plain text and is escaped here — it is the one helper whose whole purpose is
 * carrying input a stranger wrote, so it must never take markup.
 */
export function quoteBlock(text: string, label?: string): string {
  const caption = label
    ? `<div style="font-family:${FONT_SANS};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${PALETTE.muted};margin:0 0 8px;">${escapeHtml(label)}</div>`
    : '';
  // CRLF first, or a Windows-typed message gains a stray carriage return in
  // front of every break.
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

/**
 * The no-logo masthead badge: the monogram on an amber tint — the same badge,
 * letter and all, that the signup page shows (`$lib/monogram` is the one
 * source for the letter). Pure HTML, so it survives image blocking and needs
 * no asset; Outlook draws it square, which is fine.
 */
export function monogram(name: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 14px;"><tr>
<td width="56" height="56" align="center" valign="middle" bgcolor="${PALETTE.amberTint}" style="width:56px;height:56px;border-radius:9999px;background:${PALETTE.amberTint};font-family:${FONT_DISPLAY};font-size:26px;line-height:56px;font-weight:700;color:${PALETTE.amberInk};">${escapeHtml(monogramLetter(name))}</td>
</tr></table>`;
}

function masthead(brandName: string, logoUrl: string | undefined, platform: boolean): string {
  // The mark fits a 240×64 box with its aspect ratio kept: `width:auto` and
  // `height:auto` with *both* maxima is the one combination CSS resolves on a
  // replaced element without distorting it (CSS 2.1 §10.4), which matters
  // because there is no `object-fit` in email and a wordmark can be 8:1. Fixing
  // the height and capping the width — the first attempt — squashed exactly
  // those. Outlook's Word engine ignores `max-*`, so the `height` attribute is
  // left as its fallback: it keeps the ratio when given a height alone. The
  // name is always printed underneath — with images blocked, it is all the
  // reader gets.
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
  /**
   * The advertiser's postal address, which CAN-SPAM requires on every
   * commercial message. For a restaurant's offer that is the restaurant, so
   * guest-facing mail passes `restaurant.address`. Omitted — or stored blank —
   * it falls back to CustomersFly's own, which is what platform mail and the
   * fictional demo restaurant want.
   */
  postalAddress?: string;
  /**
   * Absolute URL of the restaurant's logo — `/{slug}/logo` on the request
   * origin, built by `logoUrl()` in `$lib/server/logos`, and stable across
   * replacements because mail outlives the object. Omitted, the masthead shows
   * the monogram instead.
   */
  logoUrl?: string;
  /**
   * CustomersFly's own mail — sign-in codes, invites, internal alerts. The
   * masthead is the wordmark alone (a "C" badge would read as a restaurant
   * with no logo) and the footer drops "on behalf of" and "Powered by", which
   * would have CustomersFly powering CustomersFly.
   */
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
  // Platform mail drops the "on behalf of" line: COMPANY_ADDRESS already opens
  // with our name, and the address is the footer.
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
  // The &nbsp;&zwnj; run after the preheader keeps clients from pulling the
  // first body words into the inbox snippet once the preheader runs out.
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

// Plain-text footer mirroring emailShell's, appended to each email's text body.
// `postalAddress` follows the same rule as emailShell's — see there.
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
