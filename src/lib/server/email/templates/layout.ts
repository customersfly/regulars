// Shared building blocks for transactional emails. Inline styles only —
// email clients don't load stylesheets, so no Tailwind here. These same
// functions render the real sends and the on-screen previews in /demo/messages.

import { COMPANY_ADDRESS } from '$lib/constants';

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px auto;"><tr><td style="border-radius:9999px;background:#1c1917;">
<a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 32px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:9999px;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

export function codeBlock(code: string, label = 'Your offer code'): string {
  return `<div style="margin:24px 0;padding:18px;border:1px dashed #a8a29e;border-radius:12px;background:#fafaf9;text-align:center;">
<div style="font-size:12px;letter-spacing:0.1em;text-transform:uppercase;color:#78716c;margin-bottom:6px;">${escapeHtml(label)}</div>
<div style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:26px;font-weight:700;letter-spacing:0.12em;color:#1c1917;">${escapeHtml(code)}</div>
</div>`;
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
}): string {
  const { brandName, preheader, contentHtml, unsubscribeUrl, postalAddress } = opts;
  const unsubscribe = unsubscribeUrl
    ? `<br /><a href="${escapeHtml(unsubscribeUrl)}" style="color:#a8a29e;text-decoration:underline;">Unsubscribe</a>`
    : '';
  return `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#f5f5f4;">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f4;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:36px 32px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#292524;">
<tr><td>
<div style="font-size:18px;font-weight:700;color:#1c1917;margin-bottom:24px;">${escapeHtml(brandName)}</div>
${contentHtml}
</td></tr>
</table>
<div style="max-width:520px;margin:16px auto 0;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;color:#a8a29e;text-align:center;line-height:1.6;">
Sent by CustomersFly on behalf of ${escapeHtml(brandName)}<br />${escapeHtml(postalAddress || COMPANY_ADDRESS)}${unsubscribe}
</div>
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
