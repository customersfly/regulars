import type { EmailMessage } from '../resend';
import { formatOfferDate } from '../../time';
import { button, codeBlock, emailShell, escapeHtml, textFooter } from './layout';
import type { OfferEmailData } from './welcome-offer';

// Sent 4 days after an offer is issued, if it is still unredeemed.
// In the demo this is only previewed on-screen, never actually sent.
//
// The copy is deliberately offer-agnostic: the welcome and birthday
// automations' offers both reach this template (`STAGE_CAMPAIGN_TYPES` in
// sequence.ts), so calling it a "welcome gift" would be wrong on one of them.
// It first went agnostic when broadcasts could issue offers; broadcasts have
// since been excluded from follow-ups entirely (decisions.md §30), but the
// birthday reminder keeps the requirement alive.
export function reminderEmail(data: OfferEmailData): EmailMessage {
  const subject = `Your ${data.restaurantName} gift is still waiting`;
  const expires = formatOfferDate(data.expiresAt, data.timeZone);
  const html = emailShell({
    brandName: data.restaurantName,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `Don't forget: ${data.offerDescription}`,
    contentHtml: `
<h1 style="font-size:22px;margin:0 0 12px;color:#1c1917;">Still saving it for you, ${escapeHtml(data.firstName)}</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 8px;">Just a friendly reminder — your gift from ${escapeHtml(data.restaurantName)} hasn't been used yet:</p>
<p style="font-size:17px;font-weight:600;line-height:1.5;margin:16px 0;color:#1c1917;">${escapeHtml(data.offerDescription)}</p>
${codeBlock(data.code)}
<p style="font-size:14px;line-height:1.6;margin:0;color:#57534e;">It's valid until <strong>${expires}</strong> — after that it's gone. Show it to a member of staff on your next visit.</p>
${button(data.offerUrl, 'View your offer')}`
  });
  const text = `Still saving it for you, ${data.firstName}.

Your gift from ${data.restaurantName} hasn't been used yet:

${data.offerDescription}

Your offer code: ${data.code}
View your offer: ${data.offerUrl}

Valid until ${expires} — after that it's gone.${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
