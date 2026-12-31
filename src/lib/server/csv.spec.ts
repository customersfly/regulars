import { expect, it } from 'vitest';
import { csvResponse } from './csv.ts';

it('starts with a byte order mark, so Excel reads accented names as UTF-8', async () => {
  const response = csvResponse('customers.csv', [['Name'], ['José']]);
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  expect(new TextDecoder().decode(bytes)).toBe('"Name"\r\n"José"');
});
