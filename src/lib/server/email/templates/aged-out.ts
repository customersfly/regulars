import { SITE_URL } from '$lib/constants';
import type { EmailMessage } from '../resend';
import { button, emailShell, escapeHtml } from './layout';

export interface AgedOutData {
  /** Reminders that left their window still owed, over the band below. */
  reminders: number;
  /** Review requests likewise. */
  reviewRequests: number;
  /** How far back the count looked, in hours. */
  bandHours: number;
}

/**
 * Internal alert to CustomersFly (LEAD_NOTIFY_EMAIL) when guests are ageing out
 * of the sequence's window unsent.
 *
 * Its own template rather than a third `kind` on `jobHealthEmail`, because it
 * is not the same message with a verdict flipped: nothing has stopped, nothing
 * failed, and the remedy is not "check the Worker is deployed". The sequence is
 * working exactly as designed and the design has become too small for the load,
 * which needs to read as a capacity report and not as an outage.
 *
 * The number is a rate rather than a total — the band overlaps consecutive runs
 * — and the copy has to say so, or the first thing anyone does with it is add
 * the figures up.
 */
export function agedOutEmail(data: AgedOutData): EmailMessage {
  const total = data.reminders + data.reviewRequests;
  const parts = [
    data.reminders > 0 ? `${data.reminders} reminder${data.reminders === 1 ? '' : 's'}` : null,
    data.reviewRequests > 0
      ? `${data.reviewRequests} review request${data.reviewRequests === 1 ? '' : 's'}`
      : null
  ].filter(Boolean) as string[];
  const what = parts.join(' and ');

  const subject = `CustomersFly: guests are ageing out of the sequence unsent`;

  const lead =
    `In the last ${data.bandHours} hours, ${escapeHtml(what)} reached the end of the sending ` +
    `window without going out. Offers are entering the window faster than the sequence drains it.`;

  const rows = [
    ['Reminders lost', String(data.reminders)],
    ['Review requests lost', String(data.reviewRequests)],
    ['Counted over', `the last ${data.bandHours} hours`]
  ];

  const caveat =
    'These are counted over a rolling band that overlaps consecutive runs, so treat them as a ' +
    'rate rather than a running total — the same guest can be counted by more than one run.';

  const remedy =
    'Nothing has failed and nothing needs retrying: these guests have no failed row because no ' +
    'send was ever attempted. What changes it is giving the sequence more of each hour, or ' +
    'spreading the offers that created the cohort over more than one send.';

  const html = emailShell({
    brandName: 'CustomersFly',
    preheader: `${total} in the last ${data.bandHours} hours`,
    contentHtml: `
<h1 style="font-size:22px;margin:0 0 12px;color:#1c1917;">Guests are ageing out of the sequence</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 16px;">${lead}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.8;">
${rows.map(([k, v]) => `<tr><td style="color:#78716c;padding-right:16px;">${k}</td><td style="font-weight:600;">${escapeHtml(v)}</td></tr>`).join('\n')}
</table>
<p style="font-size:14px;line-height:1.6;margin:16px 0 0;color:#57534e;">${escapeHtml(caveat)}</p>
<p style="font-size:14px;line-height:1.6;margin:12px 0 0;color:#57534e;">${escapeHtml(remedy)}</p>
${button(`${SITE_URL}/admin`, 'Open the dashboard')}`
  });

  const text = `Guests are ageing out of the sequence unsent.

Reminders lost: ${data.reminders}
Review requests lost: ${data.reviewRequests}
Counted over: the last ${data.bandHours} hours

${caveat}

${remedy}

Dashboard: ${SITE_URL}/admin`;

  return { subject, html, text };
}
