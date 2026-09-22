import { SITE_URL } from '$lib/constants';
import type { EmailMessage } from '../resend';
import { button, detailRows, emailShell, escapeHtml, heading, paragraph } from './layout';

export interface AgedOutData {
  /** Reminders that left their window still owed, over the band below. */
  reminders: number;
  reviewRequests: number;
  referralInvites: number;
  /** How far back the count looked, in hours. */
  bandHours: number;
}

/**
 * Internal alert (LEAD_NOTIFY_EMAIL) when guests age out of the sequence's
 * window unsent. A capacity report, not an outage: nothing has failed. The
 * number is a rate, since the band overlaps consecutive runs, and the copy says so.
 */
export function agedOutEmail(data: AgedOutData): EmailMessage {
  const total = data.reminders + data.reviewRequests + data.referralInvites;
  const parts = [
    data.reminders > 0 ? `${data.reminders} reminder${data.reminders === 1 ? '' : 's'}` : null,
    data.reviewRequests > 0
      ? `${data.reviewRequests} review request${data.reviewRequests === 1 ? '' : 's'}`
      : null,
    data.referralInvites > 0
      ? `${data.referralInvites} referral invite${data.referralInvites === 1 ? '' : 's'}`
      : null
  ].filter(Boolean) as string[];
  const what =
    parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(' and ');

  const subject = `CustomersFly: guests are ageing out of the sequence unsent`;

  const lead =
    `In the last ${data.bandHours} hours, ${escapeHtml(what)} reached the end of the sending ` +
    `window without going out. Offers are entering the window faster than the sequence drains it.`;

  const rows: [string, string][] = [
    ['Reminders lost', String(data.reminders)],
    ['Review requests lost', String(data.reviewRequests)],
    ['Referral invites lost', String(data.referralInvites)],
    ['Counted over', `the last ${data.bandHours} hours`]
  ];

  const caveat =
    'These are counted over a rolling band that overlaps consecutive runs, so treat them as a ' +
    'rate rather than a running total: the same guest can be counted by more than one run.';

  const remedy =
    'Nothing has failed and nothing needs retrying: these guests have no failed row because no ' +
    'send was ever attempted. What changes it is giving the sequence more of each hour, or ' +
    'spreading the offers that created the cohort over more than one send.';

  const html = emailShell({
    brandName: 'CustomersFly',
    platform: true,
    preheader: `${total} in the last ${data.bandHours} hours`,
    contentHtml: `
${heading('Guests are ageing out of the sequence')}
${paragraph(lead, { margin: '0 0 16px' })}
${detailRows(rows.map(([k, v]): [string, string] => [k, escapeHtml(v)]))}
${paragraph(escapeHtml(caveat), { muted: true })}
${paragraph(escapeHtml(remedy), { muted: true, margin: '0' })}
${button(`${SITE_URL}/admin`, 'Open the dashboard')}`
  });

  const text = `Guests are ageing out of the sequence unsent.

Reminders lost: ${data.reminders}
Review requests lost: ${data.reviewRequests}
Referral invites lost: ${data.referralInvites}
Counted over: the last ${data.bandHours} hours

${caveat}

${remedy}

Dashboard: ${SITE_URL}/admin`;

  return { subject, html, text };
}
