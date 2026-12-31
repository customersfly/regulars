import { createServer, type AddressInfo } from 'node:net';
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

it('a connection lost after it opened fails its query and nothing else', async () => {
  // Accepts the login ("R", then "Z": ready), and hangs up on the first query.
  const server = createServer((socket) => {
    socket.once('data', () => {
      socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]));
      socket.once('data', () => socket.destroy());
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  setEnv({ DATABASE_URL: `postgres://app@127.0.0.1:${port}/regulars` });
  await asRequest({}, () => expect(db().execute(sql`select 1`)).rejects.toThrow());
  await new Promise((resolve) => server.close(resolve));
});
