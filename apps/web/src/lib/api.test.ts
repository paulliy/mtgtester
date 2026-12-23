import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJson, replyMessage } from './api';

const answer = (body: string, status: number) =>
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(body, { status })));

afterEach(() => vi.unstubAllGlobals());

describe('fetchJson', () => {
  it('returns the body and status of a JSON answer, refused or not', async () => {
    answer('{"games":[]}', 200);
    expect(await fetchJson('/x')).toEqual({ ok: true, status: 200, body: { games: [] } });
    answer('{"message":"Batch not found."}', 404);
    const refused = await fetchJson('/x');
    expect(refused.ok).toBe(false);
    expect(replyMessage(refused, 'fallback')).toBe('Batch not found.');
  });

  it('says the server is unreachable, not a parser error, when a proxy answers for it', async () => {
    answer('', 500);
    await expect(fetchJson('/x')).rejects.toThrow(/could not be reached/);
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(fetchJson('/x')).rejects.toThrow(/could not be reached/);
  });

  it('says a plain-text refusal was a refusal', async () => {
    answer('Forbidden', 403);
    await expect(fetchJson('/x')).rejects.toThrow('refused the request (403)');
  });
});

describe('replyMessage', () => {
  it('falls back when the body carries no message', () => {
    expect(replyMessage({ ok: false, status: 500, body: null }, 'fallback')).toBe('fallback');
  });
});
