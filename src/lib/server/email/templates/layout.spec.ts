import { describe, expect, it } from 'vitest';
import { brand } from '#lib/brand.js';
import { button, codeBlock, detailRows, Html, markup, operationalEmail } from './layout.ts';

describe('markup', () => {
  it('escapes every value but Html, ampersands first, and drops null, undefined and false', () => {
    const hostile = `<a href="x">Tom & 'Jerry'</a>`;
    expect(markup`<p>${hostile}${null}${undefined}${false}${new Html('<br />')}</p>`.value).toBe(
      '<p>&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;<br /></p>',
    );
  });

  it('never links to a script', () => {
    expect(button('javascript:alert(1)', 'Go').value).toContain('href="#"');
    expect(button('https://example.com/?a=1&b=2', 'Go').value).toContain(
      'href="https://example.com/?a=1&amp;b=2"',
    );
  });
});

describe('operationalEmail', () => {
  it('wears the operator’s mark and address, light only, with no unsubscribe link', () => {
    const email = operationalEmail({
      to: 'ops@example.com',
      subject: 'A <new> lead',
      heading: 'Someone asked about the demo',
      paragraphs: [
        'They left these details.',
        detailRows([{ label: 'Email', value: 'a@b.example', href: 'mailto:a@b.example' }]),
        codeBlock('123456', 'Code'),
      ],
      action: { href: 'https://regulars.example/admin', label: 'Open the console' },
    });
    expect(email.html).toContain('<meta name="color-scheme" content="light" />');
    expect(email.html).toContain('<title>A &lt;new&gt; lead</title>');
    expect(email.html).toContain(brand.postalAddress);
    expect(email.html).toContain('href="mailto:a@b.example"');
    expect(email.html).not.toMatch(/unsubscribe/i);
    expect(email.text).toBe(
      [
        'Someone asked about the demo',
        'They left these details.',
        'Email: a@b.example',
        'Code: 123456',
        'Open the console: https://regulars.example/admin',
        `---\n${brand.postalAddress}`,
      ].join('\n\n'),
    );
  });
});
