import { describe, expect, it } from 'vitest';
import {
  brandLead,
  clamp,
  dropped,
  gsm7,
  legible,
  segments,
  septets,
  SMS_LIMIT,
  smsTail,
} from './sms.ts';

// The septet arithmetic itself: "fits" must mean the same here as at the carrier.

// Spelled by code point: no copy or fixture carries the character itself.
const EM_DASH = String.fromCodePoint(0x2014);

describe('sms', () => {
  it.each([
    {
      does: 'leaves text that is already GSM-7 alone, the accented letters it has included',
      text: "Tony's Pizza: 20% off! Café Über Señor Ärger",
      folded: "Tony's Pizza: 20% off! Café Über Señor Ärger",
    },
    {
      // A single curly quote switches the whole message to UCS-2.
      does: 'folds the punctuation a phone keyboard produces',
      text: `“It’s a ${EM_DASH} treat…”`,
      folded: '"It\'s a - treat..."',
    },
    {
      // The spaces around the dropped characters stay: the fold works character by character.
      does: 'strips the diacritics it lacks and drops what has no ASCII skeleton',
      text: 'Křižovatka Zoë 🍕 今日',
      folded: 'Krizovatka Zoe  ',
    },
    {
      does: 'spells the letters that are not a base letter with an accent',
      text: 'Łukasz Đặng Þór Œuf Işık',
      folded: 'Lukasz Dang Thor OEuf Isik',
    },
  ])('gsm7 $does', ({ text, folded }) => {
    expect(gsm7(text)).toBe(folded);
  });

  it('knows what a text would lose, and whether anything readable is left', () => {
    expect(dropped('Café “Zoë” Łódź\r\n')).toBe('');
    expect(dropped('Tonight 半价 wings 🍗')).toBe('半价🍗');
    expect(['Café', '1789', '50% 半价'].map(legible)).toEqual([true, true, true]);
    // A leftover mark, or the few Greek capitals GSM-7 has, is not a message.
    expect(['今晚鸡翅半价', 'Скидка!', 'Σήμερα', ' '].map(legible)).toEqual(Array(4).fill(false));
  });

  it('bills 160 septets as one segment and 153 a part after, an extension character costing two', () => {
    // A split message carries a multipart header, so each part holds 153.
    expect(septets('a{b}c€')).toBe(9);
    expect(
      [SMS_LIMIT, SMS_LIMIT + 1, 306, 307].map((length) => segments('x'.repeat(length))),
    ).toEqual([1, 2, 2, 3]);
    expect([80, 81].map((length) => segments('€'.repeat(length)))).toEqual([1, 2]);
  });

  it('clamps to a septet budget on a word boundary, never mid-word or past the budget', () => {
    const rows: [text: string, budget: number, clamped: string][] = [
      // Already fits: untouched.
      ['short', 20, 'short'],
      // Backs off to the last space, and takes the dangling comma with it.
      ['Free dessert, wine, and coffee', 18, 'Free dessert'],
      // No boundary worth keeping: the long word is cut rather than lost.
      ['Supercalifragilistic', 10, 'Supercalif'],
      // An extension character costs two against the budget.
      ['€€€€€€€€€€', 5, '€€'],
    ];
    expect(rows.map(([text, budget]) => clamp(text, budget))).toEqual(rows.map((row) => row[2]));
  });

  it('leads with the restaurant name, folded and clamped', () => {
    // The composer's preview renders this same lead, so it must match the sent message.
    expect(brandLead("Giuseppe's Family Trattoria & Pizzeria")).toBe("Giuseppe's Family:");
    expect(brandLead('Café “Nine”')).toBe('Café "Nine":');
    expect(['寿司屋 Sushi Ya', 'Sushi 寿司 Ya', 'Sushi Ya 寿司屋'].map(brandLead)).toEqual(
      Array(3).fill('Sushi Ya:'),
    );
  });

  it('ends every text on the STOP notice, after the link and any promo code', () => {
    // The wording is the contract: CTIA requires it, and every template carries it.
    expect(smsTail()).toBe('Reply STOP to opt out');
    expect(smsTail('https://x.test/go/abc')).toBe('https://x.test/go/abc Reply STOP to opt out');
    expect(smsTail('https://x.test/go/abc', null)).toBe(
      'https://x.test/go/abc Reply STOP to opt out',
    );
    expect(smsTail('https://x.test/go/abc', 'BOGOPIZZA')).toBe(
      'Code: BOGOPIZZA https://x.test/go/abc Reply STOP to opt out',
    );
  });
});
