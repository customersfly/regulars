import { SITE_URL } from '$lib/constants';
import type { EmailMessage } from '../resend';
import { formatAge, formatDuration, formatTimestamp } from '../../time';
import { button, emailShell, escapeHtml } from './layout';

export interface JobHealthData {
  /** Down and recovered are the same message with the verdict flipped. */
  kind: 'down' | 'recovered';
  /** Human name of the job, e.g. "the hourly message sequence". */
  label: string;
  /** When it last succeeded — the start of the outage on a `down`. */
  lastSuccessAt: Date;
  /** Seconds since that success, at the moment the mail was raised. */
  ageSeconds: number;
  /** What stops working while this job is down, in one line. */
  consequence: string;
}

/**
 * Internal alert to CustomersFly (LEAD_NOTIFY_EMAIL) when a scheduled job has
 * stopped running, and again when it starts.
 *
 * One function for both, because the difference really is one branch — the
 * `broadcastEmail` precedent. The recovery half is not a courtesy: without it
 * the only way to learn an outage ended is to remember to go and look, which
 * is the habit this whole feature exists to remove.
 */
export function jobHealthEmail(data: JobHealthData): EmailMessage {
  const down = data.kind === 'down';
  const duration = formatDuration(data.ageSeconds);
  const last = formatTimestamp(data.lastSuccessAt, 'UTC');

  const subject = down
    ? `CustomersFly: ${data.label} has stopped running`
    : `CustomersFly: ${data.label} is running again`;

  const lead = down
    ? `No successful run since ${escapeHtml(last)}. ${escapeHtml(data.consequence)}`
    : `It is running again. Nothing was sent between ${escapeHtml(last)} and now — anything that fell due in the gap was skipped rather than queued.`;

  const rows = [
    ['Job', escapeHtml(data.label)],
    ['Last success', escapeHtml(last)],
    [down ? 'Silent for' : 'Was silent for', escapeHtml(duration)]
  ];

  const html = emailShell({
    brandName: 'CustomersFly',
    preheader: down ? `Last success ${formatAge(data.ageSeconds)}` : `Recovered after ${duration}`,
    contentHtml: `
<h1 style="font-size:22px;margin:0 0 12px;color:#1c1917;">${down ? 'A scheduled job has stopped' : 'A scheduled job recovered'}</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 16px;">${lead}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.8;">
${rows.map(([k, v]) => `<tr><td style="color:#78716c;padding-right:16px;">${k}</td><td style="font-weight:600;">${v}</td></tr>`).join('\n')}
</table>
${down ? `<p style="font-size:14px;line-height:1.6;margin:16px 0 0;color:#57534e;">Check that the <strong>customersfly-cron</strong> Worker is deployed, that its schedules are still attached, and that its <code>CRON_SECRET</code> still matches the app's.</p>` : ''}
${button(`${SITE_URL}/admin`, 'Open the dashboard')}`
  });

  const text = `${down ? 'A scheduled job has stopped.' : 'A scheduled job recovered.'}

Job: ${data.label}
Last success: ${last}
${down ? 'Silent for' : 'Was silent for'}: ${duration}

${down ? `${data.consequence}\n\nCheck that the customersfly-cron Worker is deployed, that its schedules are still attached, and that its CRON_SECRET still matches the app's.` : 'Anything that fell due during the gap was skipped rather than queued.'}

Dashboard: ${SITE_URL}/admin`;

  return { subject, html, text };
}
