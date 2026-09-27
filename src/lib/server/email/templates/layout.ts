// Shared building blocks for guest and platform mail. Inline styles and tables
// only: clients strip stylesheets, Outlook's Word engine ignores border-radius
// and max-width on divs, images are blocked by default (so the name is always
// printed under the logo), and webfonts are stripped (Rubik is named first and
// the system sans carries it). See docs/decisions.md, "Guest emails carry the logo".

import { COMPANY_ADDRESS, SITE_NAME, SITE_URL } from '$lib/constants';
import { DEFAULT_GUEST_ACCENT, parseGuestAccent, type GuestAccentKey } from '$lib/guest-accent';
import { monogramLetter } from '$lib/monogram';
import type { EmailMessage } from '../resend';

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
  /** --primary-foreground: text on the lamp */
  onAmber: '#241e1a'
} as const;

/** A filled surface and the text that sits on it: the ink an email is printed in. */
export interface EmailInk {
  /** The masthead disc, the rule under the name, the gift ticket, the button. */
  fill: string;
  /** Text on `fill`. */
  onFill: string;
}

/** `$lib/guest-accent`'s cream, the text on all seven dark inks. */
const CREAM = '#fefaf1';

/**
 * Hex transcriptions of the inks in `$lib/guest-accent`, which are oklch and so
 * unreadable to mail clients. Converted from each `fill`/`onFill` (OKLab to
 * linear sRGB to gamma), not picked by eye, so a guest's mail matches the guest
 * pages exactly. Move these when an ink moves. The house amber is the one light
 * fill and keeps dark text; the other seven are dark fills under the same cream.
 */
export const INK: Record<GuestAccentKey, EmailInk> = {
  amber: { fill: '#f3b033', onFill: '#20170f' },
  terracotta: { fill: '#a5492b', onFill: CREAM },
  burgundy: { fill: '#923240', onFill: CREAM },
  olive: { fill: '#5d6b2b', onFill: CREAM },
  forest: { fill: '#346b49', onFill: CREAM },
  teal: { fill: '#1f7074', onFill: CREAM },
  navy: { fill: '#375587', onFill: CREAM },
  plum: { fill: '#70447a', onFill: CREAM }
};

/**
 * CustomersFly's own mail knows no restaurant, so it prints in charcoal: the
 * masthead rule and the code block. Its one button is the lamp instead.
 */
const PLATFORM_INK: EmailInk = { fill: PALETTE.ink, onFill: CREAM };

/** The lamp, for the single button on CustomersFly's own mail. */
const LAMP: EmailInk = { fill: PALETTE.amber, onFill: PALETTE.onAmber };

/** The ink to print a guest email in: the restaurant's stored accent, else the house amber. */
export function emailInk(accent?: string | null): EmailInk {
  return INK[parseGuestAccent(accent) ?? DEFAULT_GUEST_ACCENT];
}

// Rubik is the app's face; mail clients that block webfonts get the system sans.
// The display face is the same family at its heaviest weight.
const FONT_SANS = "'Rubik',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const FONT_DISPLAY = FONT_SANS;
const FONT_MONO = 'ui-monospace,Menlo,Consolas,monospace';

/**
 * The small tracked-caps label beside a promo code and over a sign-in code or a
 * quote. An email is a printed object (a voucher), where tracked caps belong.
 */
const CAPS_LABEL = `font-family:${FONT_SANS};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${PALETTE.muted};`;

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** The one heading, in the display face. `text` is plain text. */
export function heading(text: string): string {
  return `<h1 style="font-family:${FONT_DISPLAY};font-size:28px;line-height:1.05;font-weight:800;letter-spacing:-0.02em;margin:0 0 14px;color:${PALETTE.ink};">${escapeHtml(text)}</h1>`;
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

/**
 * The one call to action: a full-width block like the app's buttons, filled in
 * the restaurant's ink. CustomersFly's own mail passes no ink and gets the lamp.
 */
export function button(href: string, label: string, ink: EmailInk = LAMP): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;"><tr>
<td align="center" bgcolor="${ink.fill}" style="border-radius:14px;background:${ink.fill};">
<a href="${escapeHtml(href)}" style="display:block;padding:16px 24px;font-family:${FONT_SANS};font-size:16px;font-weight:700;line-height:1.3;color:${ink.onFill};text-decoration:none;border-radius:14px;text-align:center;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

/**
 * The offer as a voucher: an outlined ticket on the card, never a filled block,
 * so a list of gifts reads as paper tickets rather than a wall of colour. The
 * restaurant's ink is the small tab that names the gift; the tear line and the
 * stub under it carry the promo code, beside `codeLabel` (what the code is for
 * at this restaurant's doors). No expiry line: validity lives in the offer
 * text. `place` numbers a ticket in a set.
 */
export function offerTicket(
  gift: { description: string; promoCode: string | null },
  ink: EmailInk,
  codeLabel: string,
  place?: { number: number; total: number }
): string {
  const tab = place && place.total > 1 ? `Gift ${place.number} of ${place.total}` : 'Your gift';
  const stub = gift.promoCode
    ? `
<tr><td style="border-top:2px dashed ${PALETTE.ink};padding:12px 18px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle" style="${CAPS_LABEL}">${escapeHtml(codeLabel)}</td>
<td valign="middle" align="right" style="font-family:${FONT_MONO};font-size:22px;font-weight:700;line-height:1.2;letter-spacing:0.1em;word-break:break-all;color:${PALETTE.ink};">${escapeHtml(gift.promoCode)}</td>
</tr></table>
</td></tr>`
    : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;border-collapse:separate;border:2px solid ${PALETTE.ink};border-radius:16px;"><tr>
<td style="padding:16px 18px 18px;">
<span style="display:inline-block;padding:4px 10px;border-radius:9999px;background:${ink.fill};font-family:${FONT_SANS};font-size:12px;font-weight:700;line-height:1.3;color:${ink.onFill};">${tab}</span>
<div style="font-family:${FONT_SANS};font-size:19px;font-weight:800;line-height:1.25;letter-spacing:-0.01em;color:${PALETTE.ink};margin:10px 0 0;">${escapeHtml(gift.description)}</div>
</td></tr>${stub}</table>`;
}

/** A guest's gifts, one numbered ticket each, as the offer page draws them. */
export function offerTickets(
  gifts: Array<{ description: string; promoCode: string | null }>,
  ink: EmailInk,
  codeLabel: string
): string {
  return gifts
    .map((gift, index) =>
      offerTicket(gift, ink, codeLabel, { number: index + 1, total: gifts.length })
    )
    .join('\n');
}

/** A bare code in the ticket's outline: the sign-in code, which has no offer. */
export function codeBlock(code: string, label: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0;border-collapse:separate;border:2px solid ${PALETTE.ink};border-radius:16px;"><tr>
<td style="padding:16px 18px;">
<div style="${CAPS_LABEL}">${escapeHtml(label)}</div>
<div style="font-family:${FONT_MONO};font-size:26px;font-weight:700;line-height:1.2;letter-spacing:0.12em;word-break:break-all;color:${PALETTE.ink};margin:8px 0 0;">${escapeHtml(code)}</div>
</td></tr></table>`;
}

/**
 * Somebody else's words, set apart from ours, line breaks kept. `text` is plain
 * text and is escaped here; it must never take markup.
 */
export function quoteBlock(text: string, label: string): string {
  // CRLF first, or a Windows-typed message gains a stray carriage return per break.
  const body = escapeHtml(text).replaceAll('\r\n', '\n').replaceAll('\n', '<br />');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;"><tr>
<td bgcolor="${PALETTE.canvas}" style="border:1px solid ${PALETTE.hairline};border-radius:16px;background:${PALETTE.canvas};padding:18px 20px;">
<div style="${CAPS_LABEL}margin:0 0 8px;">${escapeHtml(label)}</div><div style="font-family:${FONT_SANS};font-size:15px;line-height:1.65;color:${PALETTE.ink};">${body}</div>
</td></tr></table>`;
}

/** A `mailto:` or `tel:` link for a detail row: the address or number, reachable from the inbox. */
export function contactLink(scheme: 'mailto' | 'tel', value: string): string {
  return `<a href="${scheme}:${escapeHtml(value)}" style="color:${PALETTE.ink};">${escapeHtml(value)}</a>`;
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

/** The no-logo masthead badge: a disc of the restaurant's ink, in pure HTML so it survives image blocking. */
export function monogram(name: string, ink: EmailInk = emailInk()): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 12px;"><tr>
<td width="56" height="56" align="center" valign="middle" bgcolor="${ink.fill}" style="width:56px;height:56px;border-radius:9999px;background:${ink.fill};font-family:${FONT_DISPLAY};font-size:26px;line-height:56px;font-weight:800;color:${ink.onFill};">${escapeHtml(monogramLetter(name))}</td>
</tr></table>`;
}

function masthead(
  brandName: string,
  logoUrl: string | undefined,
  platform: boolean,
  ink: EmailInk
): string {
  // `width:auto; height:auto` with both maxima is the one combination that fits
  // a replaced element into 240x64 without distorting it (no `object-fit` in
  // mail). The `height` attribute is Outlook's fallback, which ignores `max-*`.
  const mark = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(brandName)}" height="64" style="display:block;margin:0 auto 12px;width:auto;height:auto;max-width:240px;max-height:64px;border:0;outline:none;text-decoration:none;" />`
    : platform
      ? ''
      : monogram(brandName, ink);
  return `${mark}<div style="font-family:${FONT_DISPLAY};font-size:26px;line-height:1.2;font-weight:800;letter-spacing:-0.02em;color:${PALETTE.ink};">${escapeHtml(brandName)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:12px auto 0;"><tr><td width="48" height="4" bgcolor="${ink.fill}" style="width:48px;height:4px;border-radius:2px;background:${ink.fill};font-size:0;line-height:0;">&nbsp;</td></tr></table>`;
}

function emailShell(opts: {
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
  /**
   * The restaurant's ink, from `emailInk(restaurant.accent)`, for the masthead
   * disc and rule. Omitted, platform mail prints in charcoal and a guest email
   * falls back to the house amber.
   */
  ink?: EmailInk;
}): string {
  const {
    brandName,
    preheader,
    contentHtml,
    unsubscribeUrl,
    postalAddress,
    logoUrl,
    platform = false,
    ink = platform ? PLATFORM_INK : emailInk()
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
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${PALETTE.card}" style="max-width:520px;background:${PALETTE.card};border:1px solid ${PALETTE.hairline};border-bottom:2px solid ${PALETTE.hairline};border-radius:24px;">
<tr><td align="center" style="padding:32px 32px 0;">
${masthead(brandName, logoUrl, platform, ink)}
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

/** Plain-text footer mirroring emailShell's, appended to each guest email's text body. */
function textFooter(brandName: string, unsubscribeUrl?: string, postalAddress?: string): string {
  const lines = [
    `Sent by ${SITE_NAME} on behalf of ${brandName}`,
    postalAddress || COMPANY_ADDRESS
  ];
  if (unsubscribeUrl) lines.push(`Unsubscribe: ${unsubscribeUrl}`);
  return `\n\n---\n${lines.join('\n')}`;
}

/** What every guest email says about who sends it and to whom (`compose`'s letterhead). */
export interface GuestLetterhead {
  restaurantName: string;
  /** The guest's name as they typed it; greetings take the first word. */
  name: string;
  unsubscribeUrl: string;
  /** Reply-To, so a guest who replies reaches the restaurant rather than the send-only sender. */
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer. */
  postalAddress?: string;
  /** Absolute URL of the restaurant's logo, if it has one. */
  logoUrl?: string;
  /** The restaurant's ink, a `$lib/guest-accent` key. Absent, the house amber. */
  accent?: string | null;
}

/** The shell for CustomersFly's own mail: the wordmark alone, our address, no unsubscribe link. */
export function platformShell(opts: { preheader: string; contentHtml: string }): string {
  return emailShell({ brandName: SITE_NAME, platform: true, ...opts });
}

/**
 * A guest email from its parts: the body in the restaurant's shell, the text
 * with its footer, and the headers that reply to the restaurant and unsubscribe.
 * `unsubscribeUrl` is optional for the resubscribe confirmation alone.
 */
export function guestEmail(
  from: Omit<GuestLetterhead, 'name' | 'unsubscribeUrl'> & { unsubscribeUrl?: string },
  parts: { subject: string; preheader: string; contentHtml: string; text: string }
): EmailMessage {
  return {
    subject: parts.subject,
    html: emailShell({
      brandName: from.restaurantName,
      logoUrl: from.logoUrl,
      ink: emailInk(from.accent),
      unsubscribeUrl: from.unsubscribeUrl,
      postalAddress: from.postalAddress,
      preheader: parts.preheader,
      contentHtml: parts.contentHtml
    }),
    text: `${parts.text}${textFooter(from.restaurantName, from.unsubscribeUrl, from.postalAddress)}`,
    listUnsubscribeUrl: from.unsubscribeUrl,
    fromName: from.restaurantName,
    replyTo: from.contactEmail
  };
}
