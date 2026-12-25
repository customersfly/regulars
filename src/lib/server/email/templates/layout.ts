import { brand } from '#lib/brand.js';
import { DEFAULT_GUEST_ACCENT, parseGuestAccent, type GuestAccentKey } from '#lib/guest-accent.js';
import { monogramLetter } from '#lib/monogram.js';
import type { Email } from '#lib/server/email/send.js';

// The building blocks of every email. Inline styles and tables only: clients strip stylesheets,
// Outlook ignores radius and max-width on divs, images are blocked by default (so a name is
// always printed under a logo) and webfonts are stripped (the system sans stands in for Rubik).

/** Markup that is already safe: the only thing `markup` interpolates without escaping. */
export class Html {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function render(value: unknown): string {
  if (value instanceof Html) return value.value;
  if (Array.isArray(value)) return value.map(render).join('\n');
  if (value === null || value === undefined || value === false) return '';
  return escapeHtml(String(value));
}

/**
 * An HTML template that escapes every interpolated value except `Html`; arrays join by line.
 * Not called `html`: oxfmt would reformat the markup inside as embedded HTML.
 */
export function markup(strings: TemplateStringsArray, ...values: unknown[]): Html {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new Html(out);
}

/** A link target that cannot run script: http(s), mailto and tel only. */
function safeHref(href: string): string {
  return /^(https?:|mailto:|tel:)/i.test(href) ? href : '#';
}

/** Hex copies of the app's oklch tokens (mail clients do not read oklch). */
const PALETTE = {
  canvas: '#f0ece5',
  card: '#fefbf8',
  ink: '#241e1a',
  muted: '#635c55',
  hairline: '#dcd6cc',
  amber: '#ffc921',
  amberInk: '#985700',
} as const;

/** A filled surface and the text on it: the ink an email is printed in. */
export interface EmailInk {
  fill: string;
  onFill: string;
}

const CREAM = '#fefaf1';

/** Hex conversions of `#lib/guest-accent`'s fills, so mail matches the guest pages. */
export const INK: Record<GuestAccentKey, EmailInk> = {
  amber: { fill: '#f3b033', onFill: '#20170f' },
  terracotta: { fill: '#a5492b', onFill: CREAM },
  burgundy: { fill: '#923240', onFill: CREAM },
  olive: { fill: '#5d6b2b', onFill: CREAM },
  forest: { fill: '#346b49', onFill: CREAM },
  teal: { fill: '#1f7074', onFill: CREAM },
  navy: { fill: '#375587', onFill: CREAM },
  plum: { fill: '#70447a', onFill: CREAM },
};

/** The operator's own mail knows no restaurant: it is lit by the lamp. */
const LAMP: EmailInk = { fill: PALETTE.amber, onFill: PALETTE.ink };

/** The restaurant's stored accent as an ink, else the house amber. */
export function emailInk(accent?: string | null): EmailInk {
  return INK[parseGuestAccent(accent) ?? DEFAULT_GUEST_ACCENT];
}

// No quotes in the stack, so a style string survives escaping unchanged.
const FONT = 'Rubik,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif';
const MONO = 'ui-monospace,Menlo,Consolas,monospace';
// An email is a printed object (a voucher), where tracked caps belong.
const CAPS = `font-family:${FONT};font-size:12px;line-height:1.4;letter-spacing:0.12em;text-transform:uppercase;color:${PALETTE.muted};`;
const TABLE = new Html('role="presentation" width="100%" cellpadding="0" cellspacing="0"');

/** The one heading, in the display weight. */
export function heading(text: string): Html {
  return markup`<h1 style="font-family:${FONT};font-size:30px;line-height:1.15;font-weight:800;letter-spacing:-0.02em;margin:0 0 14px;color:${PALETTE.ink};">${text}</h1>`;
}

/** A body paragraph: plain text is escaped, `Html` is taken as it is. */
export function paragraph(
  content: string | Html,
  opts: { muted?: boolean; small?: boolean; margin?: string } = {},
): Html {
  const size = opts.small ? 14 : 16;
  const color = opts.muted ? PALETTE.muted : PALETTE.ink;
  return markup`<p style="font-family:${FONT};font-size:${size}px;line-height:1.55;margin:${opts.margin ?? '0 0 12px'};color:${color};">${content}</p>`;
}

/** A small muted sign-off. */
export function note(text: string): Html {
  return paragraph(text, { muted: true, small: true, margin: '0' });
}

/**
 * The one call to action, full width and filled in the ink. Outlook drops padding on a link,
 * so the cell carries it there (`mso-padding-alt`).
 */
export function button(href: string, label: string, ink: EmailInk = LAMP): Html {
  return markup`<table ${TABLE} style="margin:20px 0;"><tr>
<td align="center" bgcolor="${ink.fill}" style="border-radius:14px;background:${ink.fill};mso-padding-alt:16px 24px;">
<a href="${safeHref(href)}" style="display:block;padding:16px 24px;mso-padding-alt:0;font-family:${FONT};font-size:16px;font-weight:700;line-height:1.3;color:${ink.onFill};text-decoration:none;border-radius:14px;text-align:center;">${label}</a>
</td></tr></table>`;
}

// A code as a printed stub: the label on its own line and the code whole under it, so a phone
// never splits it beside its label.
function codeLines(code: string, label: string, size: number): Html {
  return markup`<div style="${CAPS}">${label}</div>
<div class="mail-code" style="font-family:${MONO};font-size:${size}px;font-weight:700;line-height:1.25;letter-spacing:0.08em;overflow-wrap:anywhere;color:${PALETTE.ink};margin:6px 0 0;">${code}</div>`;
}

function outlined(inner: Html): Html {
  return markup`<table ${TABLE} style="margin:14px 0;border-collapse:separate;border:2px solid ${PALETTE.ink};border-radius:16px;"><tr>
<td style="padding:16px 18px;">${inner}</td></tr></table>`;
}

/**
 * A gift as a voucher: an outlined ticket, the ink only on its tab, and the promo code on a stub
 * under a tear line. `place` numbers a ticket in a set.
 */
export function offerTicket(
  gift: { description: string; promoCode: string | null },
  ink: EmailInk,
  codeLabel: string,
  place?: { number: number; total: number },
): Html {
  const tab = place && place.total > 1 ? `Gift ${place.number} of ${place.total}` : 'Your gift';
  const stub =
    gift.promoCode &&
    markup`<tr><td style="border-top:2px dashed ${PALETTE.ink};padding:12px 18px 16px;">${codeLines(gift.promoCode, codeLabel, 24)}</td></tr>`;
  return markup`<table ${TABLE} style="margin:0 0 14px;border-collapse:separate;border:2px solid ${PALETTE.ink};border-radius:16px;"><tr>
<td style="padding:16px 18px 18px;">
<span style="display:inline-block;padding:4px 10px;border-radius:9999px;background:${ink.fill};font-family:${FONT};font-size:13px;font-weight:700;line-height:1.3;color:${ink.onFill};">${tab}</span>
<h2 style="font-family:${FONT};font-size:20px;font-weight:800;line-height:1.25;letter-spacing:-0.01em;color:${PALETTE.ink};margin:10px 0 0;">${gift.description}</h2>
</td></tr>${stub}</table>`;
}

/** A block in both bodies of an email: what `operationalEmail` takes beside plain paragraphs. */
export interface Block {
  html: Html;
  text: string;
}

/** A bare code in the ticket's outline, such as the sign-in code. */
export function codeBlock(code: string, label: string): Block {
  return { html: outlined(codeLines(code, label, 26)), text: `${label}: ${code}` };
}

/** A link to copy, such as the referral link. A URL may break anywhere. */
export function linkBlock(url: string, label: string): Block {
  return {
    html: outlined(markup`<div style="${CAPS}">${label}</div>
<a href="${safeHref(url)}" style="display:block;margin:6px 0 0;font-family:${FONT};font-size:16px;font-weight:600;line-height:1.45;word-break:break-all;color:${PALETTE.ink};text-decoration:underline;">${url}</a>`),
    text: `${label}: ${url}`,
  };
}

/** Somebody else's words set apart from ours, line breaks kept. */
export function quoteBlock(text: string, label: string): Block {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const body = new Html(lines.map((line) => escapeHtml(line)).join('<br />'));
  return {
    html: markup`<table ${TABLE} style="margin:20px 0;"><tr>
<td bgcolor="${PALETTE.canvas}" style="border:1px solid ${PALETTE.hairline};border-radius:16px;background:${PALETTE.canvas};padding:18px 20px;">
<div style="${CAPS}margin:0 0 8px;">${label}</div><div style="font-family:${FONT};font-size:16px;line-height:1.6;color:${PALETTE.ink};">${body}</div>
</td></tr></table>`,
    text: `${label}:\n${text}`,
  };
}

/** Label and value rows for internal alerts; a row with `href` links its value (mailto:, tel:). */
export function detailRows(rows: { label: string; value: string; href?: string }[]): Block {
  const cells = rows.map(({ label, value, href }) => {
    const shown = href
      ? markup`<a href="${safeHref(href)}" style="color:${PALETTE.ink};text-decoration:underline;">${value}</a>`
      : value;
    return markup`<tr><td style="color:${PALETTE.muted};padding:0 16px 0 0;white-space:nowrap;vertical-align:top;">${label}</td><td style="font-weight:600;color:${PALETTE.ink};">${shown}</td></tr>`;
  });
  return {
    html: markup`<table role="presentation" cellpadding="0" cellspacing="0" style="font-family:${FONT};font-size:15px;line-height:1.8;margin:0 0 16px;">${cells}</table>`,
    text: rows.map(({ label, value }) => `${label}: ${value}`).join('\n'),
  };
}

// The restaurant's mark (its logo, or a monogram disc that survives image blocking), its name
// and a short rule in its ink. The logo's alt is empty because the name is printed under it.
function masthead(name: string, logoUrl: string | undefined, ink: EmailInk): Html {
  const mark = logoUrl
    ? markup`<img src="${logoUrl}" alt="" height="64" style="display:block;margin:0 auto 12px;width:auto;height:auto;max-width:240px;max-height:64px;border:0;" />`
    : markup`<table role="presentation" aria-hidden="true" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 12px;"><tr>
<td width="56" height="56" align="center" valign="middle" bgcolor="${ink.fill}" style="width:56px;height:56px;border-radius:9999px;background:${ink.fill};font-family:${FONT};font-size:26px;line-height:56px;font-weight:800;color:${ink.onFill};">${monogramLetter(name)}</td>
</tr></table>`;
  return markup`${mark}<div style="font-family:${FONT};font-size:20px;line-height:1.25;font-weight:700;letter-spacing:-0.01em;color:${PALETTE.ink};">${name}</div>
<table role="presentation" aria-hidden="true" cellpadding="0" cellspacing="0" align="center" style="margin:12px auto 0;"><tr><td width="48" height="4" bgcolor="${ink.fill}" style="width:48px;height:4px;border-radius:2px;background:${ink.fill};font-size:0;line-height:0;">&nbsp;</td></tr></table>`;
}

// The operator's mark in type alone: the amber disc and the name.
function wordmark(): Html {
  return markup`<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto;"><tr>
<td width="20" height="20" bgcolor="${PALETTE.amber}" style="width:20px;height:20px;border-radius:9999px;background:${PALETTE.amber};font-size:0;line-height:0;">&nbsp;</td>
<td style="padding:0 0 0 8px;font-family:${FONT};font-size:22px;line-height:1.2;font-weight:800;letter-spacing:-0.02em;color:${PALETTE.ink};">${brand.name}</td>
</tr></table>`;
}

function small(content: string | Html, margin = '0'): Html {
  return markup`<p style="font-family:${FONT};font-size:13px;line-height:1.6;margin:${margin};color:${PALETTE.muted};">${content}</p>`;
}

// Keeps clients from pulling the masthead into the inbox snippet after the preheader.
const SNIPPET_PAD = new Html('&#8199;&#65279;&#847;'.repeat(90));

function shell(opts: {
  subject: string;
  preheader: string;
  mark: Html;
  content: Html;
  footer: Html;
}): string {
  return markup`<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="x-apple-disable-message-reformatting" />
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no" />
<meta name="color-scheme" content="light" />
<meta name="supported-color-schemes" content="light" />
<title>${opts.subject}</title>
<style>@media (max-width:480px){.mail-outer{padding:16px 8px !important;}.mail-pad{padding-left:20px !important;padding-right:20px !important;}.mail-code{font-size:20px !important;}}</style>
</head>
<body style="margin:0;padding:0;background:${PALETTE.canvas};" bgcolor="${PALETTE.canvas}">
<div role="article" aria-roledescription="email" aria-label="${opts.subject}" lang="en" dir="ltr">
<div style="display:none;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${PALETTE.canvas};">${opts.preheader}${SNIPPET_PAD}</div>
<table ${TABLE} bgcolor="${PALETTE.canvas}" style="background:${PALETTE.canvas};">
<tr><td align="center" class="mail-outer" style="padding:32px 12px;">
<!--[if mso]><table role="presentation" width="520" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table ${TABLE} bgcolor="${PALETTE.card}" style="max-width:520px;background:${PALETTE.card};border:1px solid ${PALETTE.hairline};border-bottom:2px solid ${PALETTE.hairline};border-radius:24px;">
<tr><td align="center" class="mail-pad" style="padding:32px 32px 0;">${opts.mark}</td></tr>
<tr><td class="mail-pad" style="padding:24px 32px 32px;font-family:${FONT};font-size:16px;line-height:1.55;color:${PALETTE.ink};">
${opts.content}
</td></tr>
</table>
<table ${TABLE} style="max-width:520px;">
<tr><td align="center" style="padding:20px 16px 0;">${opts.footer}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</div>
</body>
</html>`.value;
}

/** What every guest email says about who sends it and to whom. */
export interface Letterhead {
  /** The public origin the footer's operator link points at. */
  origin: string;
  restaurantName: string;
  /** Absolute logo URL (`logoUrl` in `#lib/guest-links`); absent, the monogram shows. */
  logoUrl?: string;
  /** A `#lib/guest-accent` key; absent or unknown, the house amber. */
  accent?: string | null;
  /** Reply-To, so a guest's reply reaches the restaurant rather than the send-only sender. */
  contactEmail?: string | null;
  /** The restaurant's postal address; absent, the operator's. */
  postalAddress?: string | null;
  /** Absent only on the resubscribe confirmation, whose reader is already unsubscribed. */
  unsubscribeUrl?: string;
}

/** A guest email with nowhere to go yet: `deliver` adds the recipient. */
export type GuestEmail = Omit<Email, 'to'>;

/**
 * A guest email from its parts: the body in the restaurant's shell, the text with the same
 * footer (why they got it, who sent it, the postal address, the unsubscribe link), a Reply-To
 * to the restaurant and a `List-Unsubscribe` header.
 */
export function guestEmail(
  from: Letterhead,
  parts: { subject: string; preheader: string; content: Html; text: string; reason?: string },
): GuestEmail {
  const reason =
    parts.reason ?? `You’re getting this because you joined the ${from.restaurantName} VIP list.`;
  const address = from.postalAddress || brand.postalAddress;
  const unsubscribe =
    from.unsubscribeUrl &&
    markup`<p style="font-family:${FONT};font-size:14px;line-height:1.5;margin:10px 0 0;"><a href="${from.unsubscribeUrl}" style="color:${PALETTE.amberInk};font-weight:600;text-decoration:underline;">Unsubscribe</a></p>`;
  const footer = markup`${small(reason, '0 0 8px')}
${small(markup`Sent by <a href="${safeHref(from.origin)}" style="color:${PALETTE.muted};font-weight:600;text-decoration:underline;">${brand.name}</a> on behalf of ${from.restaurantName}<br />${address}`)}
${unsubscribe}`;
  const textFooter = [
    reason,
    `Sent by ${brand.name} on behalf of ${from.restaurantName}`,
    address,
    ...(from.unsubscribeUrl ? [`Unsubscribe: ${from.unsubscribeUrl}`] : []),
  ].join('\n');
  return {
    subject: parts.subject,
    html: shell({
      subject: parts.subject,
      preheader: parts.preheader,
      mark: masthead(from.restaurantName, from.logoUrl, emailInk(from.accent)),
      content: parts.content,
      footer,
    }),
    text: `${parts.text}\n\n---\n${textFooter}`,
    fromName: from.restaurantName,
    replyTo: from.contactEmail || undefined,
    // Not RFC 8058 one-click: that POSTs without an Origin header, which Kit's CSRF check refuses.
    headers: from.unsubscribeUrl ? { 'List-Unsubscribe': `<${from.unsubscribeUrl}>` } : undefined,
  };
}

/**
 * The operator's own mail (sign-in codes, owner invites, contact messages, lead alerts): the
 * wordmark, plain paragraphs or blocks, at most one lamp-lit action, and the operator's address.
 * No unsubscribe link: it only goes to someone who asked for it or runs the deployment.
 */
export function operationalEmail(opts: {
  to: string | string[];
  subject: string;
  heading: string;
  /** Plain text is a paragraph; a `Block` brings its own HTML and text. */
  paragraphs: (string | Block)[];
  action?: { href: string; label: string };
  /** The inbox snippet; defaults to the first plain paragraph. */
  preheader?: string;
  replyTo?: string;
}): Email {
  const first = opts.paragraphs.find((p) => typeof p === 'string');
  const content = markup`${heading(opts.heading)}
${opts.paragraphs.map((p) => (typeof p === 'string' ? paragraph(p) : p.html))}
${opts.action && button(opts.action.href, opts.action.label)}`;
  const text = [
    opts.heading,
    ...opts.paragraphs.map((p) => (typeof p === 'string' ? p : p.text)),
    ...(opts.action ? [`${opts.action.label}: ${opts.action.href}`] : []),
  ].join('\n\n');
  return {
    to: opts.to,
    subject: opts.subject,
    html: shell({
      subject: opts.subject,
      preheader: opts.preheader ?? first ?? opts.subject,
      mark: wordmark(),
      content,
      footer: small(brand.postalAddress),
    }),
    text: `${text}\n\n---\n${brand.postalAddress}`,
    replyTo: opts.replyTo,
  };
}
