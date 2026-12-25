import { sql } from 'drizzle-orm';
import { afterEach, expect, it, vi } from 'vitest';
import { waited } from '../../../tests/support/cloudflare-workers.ts';
import { setEnv } from '../../../tests/support/env.ts';
import { asRequest, fakeEvent } from '../../../tests/support/request.ts';
import { closeAfter, db } from './index.ts';

afterEach(() => vi.restoreAllMocks());

it('a database out of reach fails every query with the reason, logs it once and still closes', async () => {
  // Port 1 on this machine refuses at once.
  setEnv({ DATABASE_URL: 'postgres://app:s3cret@127.0.0.1:1/regulars' });
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const refused = { cause: { code: 'ECONNREFUSED' } };
  const event = fakeEvent();
  await asRequest(event, async () => {
    await expect(db().execute(sql`select 1`)).rejects.toMatchObject(refused);
    await expect(db().execute(sql`select 1`), 'a later query').rejects.toMatchObject(refused);
    await expect(
      db().transaction((tx) => tx.execute(sql`select 1`)),
      'a transaction',
    ).rejects.toMatchObject(refused);
  });
  expect(log.mock.calls).toEqual([['db: could not connect: ECONNREFUSED']]);

  closeAfter(event.locals, new Response(null));
  expect(waited).toHaveLength(1);
  await expect(waited[0]).resolves.toBeUndefined();
});
