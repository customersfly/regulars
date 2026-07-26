import type { EmailMessage } from '../resend';
import { codeBlock, emailShell } from './layout';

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
    preheader: `${data.otp} — expires in ${data.expiresMinutes} minutes`,
    contentHtml: `
<h1 style="font-size:22px;margin:0 0 12px;color:#1c1917;">Your sign-in code</h1>
<p style="font-size:15px;line-height:1.6;margin:0;">Enter this code on the CustomersFly login page to finish signing in.</p>
${codeBlock(data.otp, 'Sign-in code')}
<p style="font-size:14px;line-height:1.6;margin:0;color:#57534e;">It expires in ${data.expiresMinutes} minutes and can only be used once.</p>
<p style="font-size:13px;line-height:1.6;margin:16px 0 0;color:#a8a29e;">If you didn't try to sign in, you can ignore this email — nobody can get in without the code.</p>`
  });
  const text = `Your CustomersFly sign-in code

${data.otp}

Enter this code on the login page to finish signing in. It expires in ${data.expiresMinutes} minutes and can only be used once.

If you didn't try to sign in, you can ignore this email.`;
  return { subject, html, text };
}
