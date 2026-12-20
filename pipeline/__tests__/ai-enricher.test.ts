// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enrichWithAi } from '../ai-enricher';

interface FakeResponse {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
  json: () => Promise<unknown>;
}

interface RecordedCall {
  url: string;
  init: RequestInit & { headers: Record<string, string>; signal: AbortSignal };
  body: Record<string, unknown>;
}

const ENRICHED_ITEM = {
  artist: 'ABBA',
  title: 'Waterloo',
  year: 1974,
  country: 'Sweden',
  language: 'EN',
};

function fakeResponse(status: number, payload: unknown): FakeResponse {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => raw,
    json: async () => JSON.parse(raw) as unknown,
  };
}

function claudeSuccess(items: unknown[]): FakeResponse {
  return fakeResponse(200, { content: [{ type: 'text', text: JSON.stringify(items) }] });
}

function geminiSuccess(items: unknown[]): FakeResponse {
  return fakeResponse(200, {
    candidates: [{ content: { parts: [{ text: JSON.stringify(items) }] } }],
  });
}

/** Return one enriched item per song that the request body carries. */
function itemsForRequest(call: RecordedCall): unknown[] {
  const messages = call.body.messages as Array<{ content: string }> | undefined;
  const contents = call.body.contents as Array<{ parts: Array<{ text: string }> }> | undefined;
  const userMessage = messages?.[0].content ?? contents?.[0].parts[0].text ?? '[]';
  const input = JSON.parse(userMessage) as unknown[];
  return input.map(() => ENRICHED_ITEM);
}

let calls: RecordedCall[] = [];

function mockFetch(handler: (call: RecordedCall, index: number) => FakeResponse | Error) {
  calls = [];
  const fetchMock = vi.fn(async (url: string, init: RecordedCall['init']) => {
    const call: RecordedCall = {
      url,
      init,
      body: JSON.parse(String(init.body)) as Record<string, unknown>,
    };
    calls.push(call);
    const outcome = handler(call, calls.length - 1);
    if (outcome instanceof Error) throw outcome;
    return outcome;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function run(songCount: number, options?: { batchSize?: number }) {
  const songs = Array.from({ length: songCount }, (_, i) => ({
    artist: `Artist ${i}`,
    title: `Title ${i}`,
  }));
  const outcome = enrichWithAi(songs, options);
  let settled = false;
  void outcome.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  for (let step = 0; step < 50 && !settled; step++) {
    await vi.advanceTimersByTimeAsync(2000);
  }
  return outcome;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.stubEnv('GEMINI_API_KEY', '');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('enrichWithAi requests', () => {
  it('sends Claude requests with a 30 second timeout signal and 4096 max tokens', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'claude-secret');
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    mockFetch((call) => claudeSuccess(itemsForRequest(call)));

    await run(1);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0].init.headers['x-api-key']).toBe('claude-secret');
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(timeoutSpy).toHaveBeenCalledWith(30_000);
    expect(calls[0].body.max_tokens).toBe(4096);
  });

  it('sends the Gemini key in a header, never in the URL, with 4096 output tokens', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'gemini-secret');
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    mockFetch((call) => geminiSuccess(itemsForRequest(call)));

    await run(1);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).not.toContain('key=');
    expect(calls[0].url).not.toContain('gemini-secret');
    expect(calls[0].init.headers['x-goog-api-key']).toBe('gemini-secret');
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(timeoutSpy).toHaveBeenCalledWith(30_000);
    expect((calls[0].body.generationConfig as Record<string, unknown>).maxOutputTokens).toBe(4096);
  });
});

describe('enrichWithAi system prompt', () => {
  function systemPrompt(): string {
    return String(calls[0].body.system);
  }

  it('lets uncertain year, country, and language be null instead of forcing a guess', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'claude-secret');
    mockFetch((call) => claudeSuccess(itemsForRequest(call)));

    await run(1);

    expect(systemPrompt()).not.toMatch(/must always be provided/i);
    expect(systemPrompt()).not.toMatch(/always can return something/i);
    expect(systemPrompt()).not.toMatch(/even if it's just a guess/i);
    expect(systemPrompt()).toMatch(
      /uncertain[^\n]*"year"[^\n]*"country"[^\n]*"language"[^\n]*null/i,
    );
  });

  it('states the Latin script rule for both artist and title before the field list', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'claude-secret');
    mockFetch((call) => claudeSuccess(itemsForRequest(call)));

    await run(1);

    const lines = systemPrompt().split('\n');
    const ruleLine = lines.findIndex(
      (line) => /Latin/.test(line) && /"artist"/.test(line) && /"title"/.test(line),
    );
    const fieldsLine = lines.findIndex((line) => line.startsWith('FIELDS:'));
    expect(ruleLine).toBeGreaterThanOrEqual(0);
    expect(ruleLine).toBeLessThan(fieldsLine);
    expect(systemPrompt()).toContain('"Витас" → "Vitas"');
  });
});

describe('enrichWithAi retries', () => {
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'claude-secret');
  });

  it.each([400, 401, 403])('fails status %i without a retry', async (status) => {
    mockFetch(() => fakeResponse(status, 'denied'));

    const { results, stats, failedIndices } = await run(2);

    expect(calls).toHaveLength(1);
    expect(stats.failedBatches).toBe(1);
    expect(stats.skippedCount).toBe(2);
    expect([...failedIndices]).toEqual([0, 1]);
    expect(results.map((r) => r.artist)).toEqual(['Artist 0', 'Artist 1']);
  });

  it.each([429, 500, 503])('retries status %i and then succeeds', async (status) => {
    mockFetch((call, index) =>
      index === 0 ? fakeResponse(status, 'try later') : claudeSuccess(itemsForRequest(call)),
    );

    const { results, stats, failedIndices } = await run(1);

    expect(calls).toHaveLength(2);
    expect(stats.failedBatches).toBe(0);
    expect(failedIndices.size).toBe(0);
    expect(results[0].artist).toBe('ABBA');
  });

  it('retries a network error and then succeeds', async () => {
    mockFetch((call, index) =>
      index === 0 ? new TypeError('fetch failed') : claudeSuccess(itemsForRequest(call)),
    );

    const { stats } = await run(1);

    expect(calls).toHaveLength(2);
    expect(stats.failedBatches).toBe(0);
  });

  it('gives up after repeated 429 responses and records the batch as failed', async () => {
    mockFetch(() => fakeResponse(429, 'slow down'));

    const { stats, failedIndices } = await run(1);

    expect(calls).toHaveLength(2);
    expect(stats.failedBatches).toBe(1);
    expect([...failedIndices]).toEqual([0]);
  });

  it('uses the fallback provider after the primary provider fails fast', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'gemini-secret');
    mockFetch((call) =>
      call.url.includes('anthropic')
        ? fakeResponse(401, 'bad key')
        : geminiSuccess(itemsForRequest(call)),
    );

    const { stats, failedIndices } = await run(1);

    expect(calls).toHaveLength(2);
    expect(stats.provider).toBe('gemini');
    expect(stats.failedBatches).toBe(0);
    expect(failedIndices.size).toBe(0);
  });
});

describe('enrichWithAi failed batches', () => {
  it('records the global input indices of every failed batch', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'claude-secret');
    mockFetch((call) => {
      const [first] = JSON.parse(
        (call.body.messages as Array<{ content: string }>)[0].content,
      ) as Array<{ title: string }>;
      return first.title === 'Title 2'
        ? fakeResponse(403, 'denied')
        : claudeSuccess(itemsForRequest(call));
    });

    const { results, stats, failedIndices } = await run(5, { batchSize: 2 });

    expect(stats.totalBatches).toBe(3);
    expect(stats.failedBatches).toBe(1);
    expect(stats.enrichedCount).toBe(3);
    expect([...failedIndices].sort()).toEqual([2, 3]);
    expect(results).toHaveLength(5);
    expect(results[2]).toMatchObject({ artist: 'Artist 2', title: 'Title 2', year: null });
    expect(results[0].artist).toBe('ABBA');
    expect(results[4].artist).toBe('ABBA');
  });
});
