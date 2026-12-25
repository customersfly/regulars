/**
 * Who runs this deployment. Edit this file when you make the toolkit your own:
 * nothing else in the codebase spells these out.
 */
export const brand = {
  /** Shown in the header, emails, page titles and "Powered by" lines. */
  name: 'regulars',
  tagline: 'Turn first-time guests into regulars.',
  description:
    'Open-source guest retention for restaurants. QR signup, welcome offers, follow-up texts and emails, review requests and referrals, with a dashboard that shows who came back.',
  /** Where replies, the contact page and the footer point. */
  contactEmail: 'hello@example.com',
  /** Printed in every marketing email's footer when a restaurant has no address of its own. */
  postalAddress: '123 Example Street, Your Town, ST 00000',
  /** The public site shows the town only, never the street address. */
  town: 'Your Town',
  repoUrl: 'https://github.com/customersfly/regulars',
} as const;
