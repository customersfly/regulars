import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';
import { getUpload, removeUpload, replaceUpload, uploadResponse } from './uploads.ts';

const logo = (key: string, text = 'png bytes') => ({
  key,
  contentType: 'image/png',
  body: new TextEncoder().encode(text).buffer,
});

describe('replaceUpload', () => {
  it('stores the new file, points the row at it, then deletes the old one', async () => {
    await env.UPLOADS.put('old', new ArrayBuffer(1));
    const point = vi.fn(async () => {});
    expect(await replaceUpload(logo('new'), point, 'old')).toBeNull();
    expect(point).toHaveBeenCalledOnce();
    expect(await getUpload('old')).toBeNull();
    const stored = await getUpload('new');
    expect(await new Response(stored?.body).text()).toBe('png bytes');
  });

  it('keeps the old file when the row cannot be pointed, and drops the new one', async () => {
    await env.UPLOADS.put('old', new ArrayBuffer(1));
    const point = async () => {
      throw new Error('database down');
    };
    expect(await replaceUpload(logo('new'), point, 'old')).toBe('point');
    expect(await getUpload('old')).not.toBeNull();
    expect(await getUpload('new')).toBeNull();
  });

  it('touches nothing else when the file cannot be stored', async () => {
    vi.spyOn(env.UPLOADS, 'put').mockRejectedValueOnce(new Error('R2 down'));
    const point = vi.fn(async () => {});
    expect(await replaceUpload(logo('new'), point, null)).toBe('store');
    expect(point).not.toHaveBeenCalled();
  });
});

describe('removeUpload', () => {
  it('clears the row, then deletes the file', async () => {
    await env.UPLOADS.put('logo', new ArrayBuffer(1));
    expect(await removeUpload('logo', async () => {})).toBe(true);
    expect(await getUpload('logo')).toBeNull();
  });

  it('keeps the file when the row cannot be cleared', async () => {
    await env.UPLOADS.put('logo', new ArrayBuffer(1));
    const clear = async () => {
      throw new Error('database down');
    };
    expect(await removeUpload('logo', clear)).toBe(false);
    expect(await getUpload('logo')).not.toBeNull();
  });
});

it('serves a file with its stored type and nosniff', async () => {
  await replaceUpload(logo('logo'), async () => {}, null);
  const response = uploadResponse((await getUpload('logo'))!, { 'cache-control': 'no-cache' });
  expect(Object.fromEntries(response.headers)).toMatchObject({
    'content-type': 'image/png',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-cache',
  });
});
