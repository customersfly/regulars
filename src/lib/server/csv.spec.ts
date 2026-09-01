import { describe, expect, it } from 'vitest';
import { csvCell, csvDate, csvLocalDate, csvLocalDateTime, csvResponse } from './csv';

describe('csvCell', () => {
  it('quotes every field, not just the ones that need it', () => {
    expect(csvCell('plain')).toBe('"plain"');
  });

  it('doubles embedded quotes so the field survives a round trip', () => {
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });

  it('keeps separators inside the field rather than splitting it', () => {
    expect(csvCell('Smith, John')).toBe('"Smith, John"');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)'])(
    'defuses %s so a spreadsheet reads it as text',
    (raw) => {
      // A guest can choose their own name; without this, exporting the
      // list and opening it is enough to execute what they typed.
      expect(csvCell(raw)).toBe(`"'${raw}"`);
    }
  );

  it('leaves a leading character that is merely unusual alone', () => {
    expect(csvCell('#1 fan')).toBe('"#1 fan"');
    expect(csvCell(' =not-first')).toBe('" =not-first"');
  });

  it('handles a formula that also contains quotes', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
  });
});

describe('csvDate', () => {
  it('writes an ISO timestamp', () => {
    expect(csvDate(new Date('2026-07-22T13:00:00.000Z'))).toBe('2026-07-22T13:00:00.000Z');
  });

  it('writes an empty cell for null rather than the word null', () => {
    expect(csvDate(null)).toBe('');
  });
});

describe('csvLocalDate', () => {
  it('writes the date the instant falls on in the zone, not the UTC one', () => {
    // The last millisecond of Aug 15 in New York is already Aug 16 in UTC —
    // exactly the shape every stored offer expiry has.
    expect(csvLocalDate(new Date('2026-08-16T03:59:59.999Z'), 'America/New_York')).toBe(
      '2026-08-15'
    );
  });

  it('writes an empty cell for null', () => {
    expect(csvLocalDate(null, 'America/New_York')).toBe('');
  });
});

describe('csvLocalDateTime', () => {
  it('writes local wall-clock time with no zone suffix', () => {
    expect(csvLocalDateTime(new Date('2026-08-16T03:30:00Z'), 'America/New_York')).toBe(
      '2026-08-15 23:30:00'
    );
  });

  it('writes an empty cell for null', () => {
    expect(csvLocalDateTime(null, 'America/New_York')).toBe('');
  });
});

describe('csvResponse', () => {
  it('joins cells with commas and rows with CRLF, with no trailing newline', async () => {
    const res = csvResponse('x.csv', [
      ['A', 'B'],
      ['1', '2']
    ]);
    expect(await res.text()).toBe('"A","B"\r\n"1","2"');
  });

  it('announces itself as a download with the given filename', () => {
    const res = csvResponse('customersfly-testaurant-customers.csv', [['A']]);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="customersfly-testaurant-customers.csv"'
    );
  });

  it('produces an empty body for no rows at all', async () => {
    expect(await csvResponse('x.csv', []).text()).toBe('');
  });
});
