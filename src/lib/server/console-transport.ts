/**
 * The development stand-in for Resend and Twilio: with a provider's key unset, a development
 * build prints each message to the terminal and reports it sent, so `npm run dev` walks the
 * whole product with no accounts. `send.ts` calls these behind `import.meta.env.DEV`, which
 * Vite replaces before bundling, so a production build drops this module and stays unconfigured.
 */

/** A provider id that says the message never left the machine. */
export function localId(): string {
  return `dev-${crypto.randomUUID()}`;
}

/** The terminal block: who, what, the text, then every link on its own line to click. */
export function consoleBlock(
  channel: 'email' | 'text',
  to: string,
  text: string,
  subject?: string,
): string {
  const found = text.match(/https?:\/\/[^\s<>"')]+/g) ?? [];
  // A link that ends a sentence keeps its full stop out of the URL.
  const links = [...new Set(found.map((link) => link.replace(/[.,;:]+$/, '')))];
  return [
    '',
    `--- ${channel} to ${to} (printed, not sent) ---`,
    ...(subject ? [`Subject: ${subject}`] : []),
    '',
    text,
    ...(links.length ? ['', 'Links:', ...links] : []),
    '---',
    '',
  ].join('\n');
}

export function printEmail(to: string | string[], subject: string, text: string) {
  console.log(consoleBlock('email', [to].flat().join(', '), text, subject));
  return { status: 'sent', id: localId() } as const;
}

export function printText(to: string, body: string) {
  console.log(consoleBlock('text', to, body));
  return { status: 'sent', id: localId() } as const;
}
