import type { EmailMessage } from '../resend';
import { codeBlock, emailShell, heading, note, paragraph } from './layout';

export interface SignInOtpData {
  otp: string;
  expiresMinutes: number;
}

// Transactional sign-in code for owners and CustomersFly admins. No unsubscribe
// link: this is not marketing mail, and it only ever goes to someone who just
// asked for it on the login page.
export function signInOtpEmail(data: SignInOtpData): EmailMessage {
  const subject = 'Your CustomersFly sign-in code';
  const html = emailShell({
    brandName: 'CustomersFly',
    platform: true,
    preheader: `${data.otp} — expires in ${data.expiresMinutes} minutes`,
    contentHtml: `
${heading('Your sign-in code')}
${paragraph('Enter this code on the CustomersFly login page to finish signing in.', { margin: '0' })}
${codeBlock(data.otp, 'Sign-in code')}
${paragraph(`It expires in ${data.expiresMinutes} minutes and can only be used once.`, { muted: true })}
${note("If you didn't try to sign in, you can ignore this email — nobody can get in without the code.", '16px 0 0')}`
  });
  const text = `Your CustomersFly sign-in code

${data.otp}

Enter this code on the login page to finish signing in. It expires in ${data.expiresMinutes} minutes and can only be used once.

If you didn't try to sign in, you can ignore this email.`;
  return { subject, html, text };
}
