import { afterEach, expect, it, vi } from 'vitest';
import { setEnv } from '../../../tests/support/env.ts';
import { consoleBlock } from '../console-transport.ts';
import type * as EmailSend from './send.ts';
import type * as SmsSend from '../sms/send.ts';

// The suite swaps these modules for doubles (setup.ts); this spec checks the real ones.
const email = await vi.importActual<typeof EmailSend>('#lib/server/email/send.js');
const sms = await vi.importActual<typeof SmsSend>('#lib/server/sms/send.js');

const unkeyed = () => setEnv({ RESEND_API_KEY: '' }); // .env.test configures no Twilio

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function sendBoth() {
  const mailed = await email.sendEmail({
    to: 'a@example.com',
    subject: 'Hi',
    html: '',
    text: 'Open https://example.com/go/abc.',
  });
  const texted = await sms.sendSms('+16175550100', 'Hearth: 10% off https://example.com/go/abc');
  return { mailed, texted };
}

it('without keys, a development build prints both channels and reports them sent locally', async () => {
  unkeyed();
  const fetch = vi.spyOn(globalThis, 'fetch');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});

  expect([email.isEmailConfigured(), sms.isSmsConfigured()]).toEqual([true, true]);
  const { mailed, texted } = await sendBoth();
  expect(mailed).toEqual({ status: 'sent', id: expect.stringMatching(/^dev-/) });
  expect(texted).toEqual({ status: 'sent', id: expect.stringMatching(/^dev-/) });
  expect(fetch).not.toHaveBeenCalled();
  expect(log.mock.calls.join('\n')).toContain('\nhttps://example.com/go/abc\n');
});

it('without keys, a production build calls no provider and says so', async () => {
  unkeyed();
  vi.stubEnv('DEV', false); // what Vite writes into a build
  const fetch = vi.spyOn(globalThis, 'fetch');
  vi.spyOn(console, 'warn').mockImplementation(() => {});

  expect([email.isEmailConfigured(), sms.isSmsConfigured()]).toEqual([false, false]);
  const { mailed, texted } = await sendBoth();
  expect(mailed).toEqual({ status: 'unconfigured' });
  expect(texted).toEqual({ status: 'unconfigured' });
  expect(fetch).not.toHaveBeenCalled();
});

it('SEND_ONLY_TO refuses email outside its domains and addresses before any provider call', async () => {
  setEnv({ SEND_ONLY_TO: '@ours.test, Tester@else.test' });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => Response.json({ id: 'email_1' }));
  const send = (to: string | string[]) =>
    email.sendEmail({ to, subject: 'Hi', html: '', text: 'Hi' });

  expect(await send('guest@example.com')).toMatchObject({ status: 'failed' });
  expect(await send(['a@ours.test', 'other@else.test'])).toMatchObject({ status: 'failed' });
  expect(fetch).not.toHaveBeenCalled();
  expect(await send(['A@Ours.test', 'tester@else.test'])).toEqual({
    status: 'sent',
    id: 'email_1',
  });
});

it('a refused text keeps Twilio’s code, which its message leaves out', async () => {
  setEnv({
    TWILIO_ACCOUNT_SID: 'AC1',
    TWILIO_API_KEY_SID: 'SK1',
    TWILIO_API_KEY_SECRET: 'test',
    TWILIO_MESSAGING_SERVICE_SID: 'MG1',
  });
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const fetch = vi.spyOn(globalThis, 'fetch');
  const refuse = (code: number, message: string) => {
    fetch.mockResolvedValueOnce(Response.json({ code, message, status: 400 }, { status: 400 }));
    return sms.sendSms('+16175550100', 'Hi');
  };

  expect(await refuse(21211, "Invalid 'To' Phone Number: +1617555XXXX")).toEqual({
    status: 'failed',
    error: "21211: Invalid 'To' Phone Number: +1617555XXXX",
  });
  expect(log).toHaveBeenCalledWith(expect.stringMatching(/^sms: send failed: 21211: Invalid/));
  expect(await refuse(21610, 'Attempt to send to unsubscribed recipient')).toMatchObject({
    status: 'opted-out',
  });
});

it('puts each link on its own line, without a closing full stop', () => {
  const block = consoleBlock(
    'email',
    'a@example.com',
    'See https://x.test/a. Or https://x.test/b',
    'Hi',
  );
  expect(block.split('\n')).toEqual(
    expect.arrayContaining(['https://x.test/a', 'https://x.test/b']),
  );
});
