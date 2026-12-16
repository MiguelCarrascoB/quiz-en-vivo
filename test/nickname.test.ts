import { describe, expect, it, vi } from 'vitest';
import { blockedLocally, createNicknameCheck, normalize } from '../src/server/nickname.js';

function geminiReturning(noul: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify({ answers: { bad: { type: 'noul', noul } } }), { status }));
}

describe('local list', () => {
  it('normalizes accents, ñ and leetspeak', () => {
    expect(normalize('K3k0 Ñ3t3')).toBe('keko nete');
  });
  it('blocks clear cases, including leetspeak and glued words', () => {
    for (const n of ['keko ñete', 'k3k0 ñ3t3', 'ChupaPollas', 'xX_hitler_Xx', 'Mama Huevo']) expect(blockedLocally(n)).toBe(true);
  });
  it('lets normal and silly names through', () => {
    for (const n of ['Ana', 'Pepe', 'Patata 3000', 'Xx_Pro_xX', 'Antonete', 'Messi10', 'Agustín']) expect(blockedLocally(n)).toBe(false);
  });
});

describe('createNicknameCheck', () => {
  it('without a key uses only the local list and never calls the network', async () => {
    const fetch = vi.fn();
    const check = createNicknameCheck({ fetch });
    expect(await check('keko ñete')).toBe(false);
    expect(await check('Elena Nito')).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects at or above the threshold and accepts below it', async () => {
    expect(await createNicknameCheck({ apiKey: 'k', fetch: geminiReturning(0.95) })('Elena Nito')).toBe(false);
    expect(await createNicknameCheck({ apiKey: 'k', fetch: geminiReturning(0.6) })('Lola')).toBe(false);
    expect(await createNicknameCheck({ apiKey: 'k', fetch: geminiReturning(0.1) })('Pepe')).toBe(true);
  });

  it('sends the model, the key and the nickname', async () => {
    const fetch = geminiReturning(0.01);
    await createNicknameCheck({ apiKey: 'secret', fetch })('Pepe');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('secret');
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe('gemini-decision-2');
    expect(body.questions.bad.type).toBe('noul');
    expect(body.questions.bad.instructions).toContain('«Pepe»');
  });

  it('local list rejects before asking Gemini', async () => {
    const fetch = geminiReturning(0);
    expect(await createNicknameCheck({ apiKey: 'k', fetch })('Ñete')).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('caches answers per normalized nickname', async () => {
    const fetch = geminiReturning(0.9);
    const check = createNicknameCheck({ apiKey: 'k', fetch });
    expect(await check('Rosa Melano')).toBe(false);
    expect(await check('rosa melano')).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('fails open on HTTP errors, odd responses, exceptions and timeouts', async () => {
    const log = vi.fn();
    expect(await createNicknameCheck({ apiKey: 'k', log, fetch: geminiReturning(0.99, 402) })('X')).toBe(true);
    expect(await createNicknameCheck({ apiKey: 'k', log, fetch: geminiReturning('high') })('X')).toBe(true);
    expect(await createNicknameCheck({ apiKey: 'k', log, fetch: vi.fn(async () => { throw new Error('offline'); }) })('X')).toBe(true);
    const hang = vi.fn((_u: unknown, init: RequestInit) => new Promise<Response>((_r, rej) => init.signal!.addEventListener('abort', () => rej(init.signal!.reason))));
    const t0 = Date.now();
    expect(await createNicknameCheck({ apiKey: 'k', log, timeoutMs: 50, fetch: hang as any })('X')).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(log).toHaveBeenCalledTimes(4);
  });

  it('does not cache failures, so the next try asks again', async () => {
    const fetch = vi.fn(async () => new Response('', { status: 500 }));
    const check = createNicknameCheck({ apiKey: 'k', fetch, log: () => {} });
    await check('Pepe');
    await check('Pepe');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
