import type { EmailMessage } from '../resend';
import { codeBlock, platformShell, heading, note, paragraph } from './layout';

export interface SignInOtpData {
  otp: string;
  expiresMinutes: number;
  /** The request origin, for Rubik. Omitted, the system sans. */
  origin?: string;
}

// Transactional sign-in code for owners and CustomersFly admins. No unsubscribe
// link: this is not marketing mail, and it only ever goes to someone who just
// asked for it on the sign-in page.
export function signInOtpEmail(data: SignInOtpData): EmailMessage {
  const subject = 'Your CustomersFly sign-in code';
  const expiry = `It expires in ${data.expiresMinutes} minutes and can only be used once.`;
  const ignore =
    'If you didn’t try to sign in, you can ignore this email. Nobody can get in without the code.';
  const html = platformShell({
    subject,
    origin: data.origin,
    preheader: `${data.otp} · expires in ${data.expiresMinutes} minutes`,
    contentHtml: `
${heading('Your sign-in code')}
${paragraph('Enter this code on the CustomersFly sign-in page to finish signing in.', { margin: '0' })}
${codeBlock(data.otp, 'Sign-in code')}
${paragraph(`It expires in ${data.expiresMinutes}&nbsp;minutes and can only be used once.`, { muted: true })}
${note(ignore, '16px 0 0')}`
  });
  const text = `Your CustomersFly sign-in code

Sign-in code: ${data.otp}

Enter this code on the CustomersFly sign-in page to finish signing in. ${expiry}

${ignore}`;
  return { subject, html, text };
}
