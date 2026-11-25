import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast } from '../tests/support/contrast';

/**
 * The palette in `layout.css` is a set of promises about contrast (WCAG 2.2 AA):
 * text at 4.5:1 on every ground it is used on, and the parts that identify a
 * control (a field's edge, the focus ring, chart marks) at 3:1. Measured here from
 * the file itself, in both modes, so a retuned token cannot quietly break one.
 */

const css = readFileSync(new URL('./layout.css', import.meta.url), 'utf8');

/** The `oklch()` custom properties declared in the block that starts at `selector {`. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf('\n}', start));
  const out: Record<string, string> = {};
  for (const [, name, value] of body.matchAll(/--([\w-]+):\s*(oklch\([^)]*\))/g)) out[name] = value;
  return out;
}

const light = tokens('.light');
const dark = { ...light, ...tokens('.dark') };
// The practice landing re-declares some tokens and inherits the rest.
const scoped = tokens(':root:has(.practice)');
const practice = { ...light, ...scoped };
const practiceDark = { ...dark, ...scoped, ...tokens('.dark:has(.practice)') };

describe.each([
  ['light', light],
  ['dark', dark],
  ['practice light', practice],
  ['practice dark', practiceDark]
])('the %s palette', (_mode, t) => {
  it('sets text at 4.5:1 on every ground it sits on', () => {
    const pairs: [string, string][] = [
      ['foreground', 'background'],
      ['foreground', 'card'],
      ['foreground', 'muted'],
      ['foreground', 'secondary'],
      ['foreground', 'accent'],
      ['foreground', 'peach'],
      ['foreground', 'lilac'],
      ['card-foreground', 'card'],
      ['popover-foreground', 'popover'],
      ['muted-foreground', 'background'],
      ['muted-foreground', 'card'],
      ['muted-foreground', 'muted'],
      ['secondary-foreground', 'secondary'],
      ['accent-foreground', 'accent'],
      ['primary-foreground', 'primary'],
      ['primary-ink', 'background'],
      ['primary-ink', 'card'],
      ['destructive', 'background'],
      ['destructive', 'card'],
      // Charcoal blocks: the ground's own colour as text, and the lamp as text on them.
      ['background', 'foreground'],
      ['primary', 'primary-foreground']
    ];
    for (const [text, ground] of pairs) {
      expect(contrast(t[text], t[ground]), `${text} on ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('draws a field edge and the focus ring at 3:1', () => {
    for (const ground of ['background', 'card']) {
      expect(contrast(t.input, t[ground]), `input on ${ground}`).toBeGreaterThanOrEqual(3);
      expect(contrast(t['ring-base'], t[ground]), `ring on ${ground}`).toBeGreaterThanOrEqual(3);
    }
    // Inside a block in another colour the ring is re-pointed (layout.css, base layer).
    expect(contrast(t['ring-on-foreground'], t.foreground)).toBeGreaterThanOrEqual(3);
    expect(contrast(t.primary, t['primary-foreground'])).toBeGreaterThanOrEqual(3);
  });

  it('keeps every chart mark at 3:1 on the card', () => {
    for (const n of [1, 2, 3, 4, 5]) {
      expect(contrast(t[`chart-${n}`], t.card), `chart-${n}`).toBeGreaterThanOrEqual(3);
    }
  });
});
