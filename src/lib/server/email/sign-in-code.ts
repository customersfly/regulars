import { brand } from '#lib/brand.js';
import type { Email } from '#lib/server/email/send.js';
import { codeBlock, operationalEmail } from '#lib/server/email/templates/layout.js';

/**
 * The emailed sign-in code for owners and admins. No unsubscribe link: it is not marketing
 * mail, and it only goes to someone who just asked for it on the sign-in page.
 */
export function signInCodeEmail(to: string, code: string, expiresMinutes: number): Email {
  return operationalEmail({
    to,
    subject: `Your ${brand.name} sign-in code`,
    preheader: `${code} · expires in ${expiresMinutes} minutes`,
    heading: 'Your sign-in code',
    paragraphs: [
      `Enter this code on the ${brand.name} sign-in page to finish signing in.`,
      codeBlock(code, 'Sign-in code'),
      `It expires in ${expiresMinutes} minutes and can only be used once.`,
      'If you didn’t try to sign in, you can ignore this email. Nobody can get in without the code.',
    ],
  });
}
