import { describe, it, expect, vi, afterEach } from 'vitest';
import handler from '../../api/khoa-proxy';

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

describe('api/khoa-proxy prefix whitelist & NIFS RISA TTL', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('allows KHOA 1192136/ paths', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    ) as unknown as typeof fetch;

    const req = {
      method: 'GET',
      query: { __path: '1192136/surveyWaterTemp/GetSurveyWaterTempApiService', obsCode: 'DT_0001' },
    };
    const res = createMockRes();
    await handler(req, res);
    expect(res.getStatus()).toBe(200);
    expect(res.getHeaders()['cache-control']).toContain('s-maxage=1800');
  });

  it('allows NIFS RISA 1520635/ paths with 1800s cache TTL', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      expect(String(url)).toContain('https://apis.data.go.kr/1520635/');
      return Promise.resolve(
        new Response(JSON.stringify({ response: { body: { items: { item: [] } } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    }) as unknown as typeof fetch;

    const req = {
      method: 'GET',
      query: { __path: '1520635/risaService/getRisaList', sta_cde: 'RISA001' },
    };
    const res = createMockRes();
    await handler(req, res);
    expect(res.getStatus()).toBe(200);
    expect(res.getHeaders()['cache-control']).toContain('s-maxage=1800');
  });

  it('rejects arbitrary prefixes with 403', async () => {
    const req = {
      method: 'GET',
      query: { __path: '9999999/arbitrary/endpoint' },
    };
    const res = createMockRes();
    await handler(req, res);
    expect(res.getStatus()).toBe(403);
  });
});
