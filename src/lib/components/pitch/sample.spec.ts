import { expect, it } from 'vitest';
import { SMS_LIMIT } from '#lib/sms.js';
import { generateToken } from '#lib/server/codes.js';
import { SAMPLE_WELCOME_SMS } from './sample.js';

it('shows the welcome text at its real length, in one text', () => {
  const token = SAMPLE_WELCOME_SMS.match(/\/go\/(\S+)/)?.[1];
  expect(token).toHaveLength(generateToken().length);
  expect(SAMPLE_WELCOME_SMS.length).toBeLessThanOrEqual(SMS_LIMIT);
});
