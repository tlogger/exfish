import { describe, it, expect, vi, afterEach } from 'vitest';
import handler from '../../api/openmeteo-proxy';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: any = undefined;
  const res: any = {
    setHeader: vi.fn((k: string, v: string) => {
      headers[k.toLowerCase()] = v;
    }),
    status: vi.fn((code: number) => {
      statusCode = code;
      return res;
    }),
    json: vi.fn((payload: any) => {
      body = payload;
      return res;
    }),
    send: vi.fn((payload: any) => {
      body = payload;
      return res;
    }),
    end: vi.fn(() => res),
    getHeaders: () => headers,
    getStatus: () => statusCode,
    getBody: () => body,
  };
  return res;
}

describe('api/openmeteo-proxy Origin allowlist & query param whitelist', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('rejects disallowed Origin with 403', async () => {
    const req = {
      method: 'GET',
      headers: { origin: 'https://evil-attacker.example' },
      query: { __path: 'forecast', latitude: '35.60', longitude: '139.78' },
    };
    const res = createMockRes();
    await handler(req, res);
    expect(res.getStatus()).toBe(403);
  });

  it('rejects unknown query parameter with 400', async () => {
    const req = {
      method: 'GET',
      headers: { origin: 'https://exfish.vercel.app' },
      query: { __path: 'forecast', latitude: '35.60', longitude: '139.78', apikey: 'leaked' },
    };
    const res = createMockRes();
    await handler(req, res);
    expect(res.getStatus()).toBe(400);
  });

  it('allows whitelisted Origin (including Vercel preview & Capacitor) and preserves SWR Cache-Control', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ utc_offset_seconds: 32400 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    ) as unknown as typeof fetch;

    const req = {
      method: 'GET',
      headers: { origin: 'https://exfish-preview-123.vercel.app' },
      query: {
        __path: 'forecast',
        latitude: '35.60',
        longitude: '139.78',
        forecast_days: '4',
        timezone: 'auto',
      },
    };
    const res = createMockRes();
    await handler(req, res);

    expect(res.getStatus()).toBe(200);
    expect(res.getHeaders()['access-control-allow-origin']).toBe('https://exfish-preview-123.vercel.app');
    expect(res.getHeaders()['cache-control']).toBe('public, s-maxage=1800, stale-while-revalidate=3600');
  });
});
