import { describe, it, expect, vi, afterEach } from 'vitest';
import handler from '../../api/openmeteo-proxy';
import { parseJmaSuisanText } from './jmaTideParser';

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

  it('ignores Vercel rewrite wildcard param `path` and returns distinct environment data for Tokyo vs Okinawa (regression for 400 identical-fallback bug)', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      // Must never leak `path=` to upstream Open-Meteo
      expect(url).not.toContain('path=');
      const isOkinawa = url.includes('latitude=26.22');
      return new Response(
        JSON.stringify({
          current: {
            temperature_2m: isOkinawa ? 21.4 : 6.8,
            wind_speed_10m: isOkinawa ? 6.5 : 2.9,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const tokyoRes = createMockRes();
    await handler(
      {
        method: 'GET',
        headers: { origin: 'https://exfish.vercel.app' },
        query: {
          __path: 'forecast',
          path: 'forecast', // Vercel :path* rewrite auto-injected param
          latitude: '35.64',
          longitude: '139.78',
          current: 'temperature_2m,wind_speed_10m',
          models: 'ecmwf_ifs',
          wind_speed_unit: 'ms',
          forecast_days: '1',
          timezone: 'auto',
        },
      },
      tokyoRes
    );

    const okinawaRes = createMockRes();
    await handler(
      {
        method: 'GET',
        headers: { origin: 'https://exfish.vercel.app' },
        query: {
          __path: 'forecast',
          path: 'forecast', // Vercel :path* rewrite auto-injected param
          latitude: '26.22',
          longitude: '127.66',
          current: 'temperature_2m,wind_speed_10m',
          models: 'ecmwf_ifs',
          wind_speed_unit: 'ms',
          forecast_days: '1',
          timezone: 'auto',
        },
      },
      okinawaRes
    );

    expect(tokyoRes.getStatus()).toBe(200);
    expect(okinawaRes.getStatus()).toBe(200);
    const tokyoJson = JSON.parse(tokyoRes.getBody());
    const okinawaJson = JSON.parse(okinawaRes.getBody());
    expect(tokyoJson.current.temperature_2m).toBe(6.8);
    expect(okinawaJson.current.temperature_2m).toBe(21.4);
    expect(tokyoJson.current.temperature_2m).not.toBe(okinawaJson.current.temperature_2m);
  });

  it('parses JMA fixed-width leading-space HHMM slots (" 628" -> "06:28", "  12" -> "00:12") without producing invalid "62:08"', async () => {
    // Authentic 136-char JMA suisan fixed-width line for Tokyo 2026-12-26:
    // Highs: 07:09 (187cm), 17:43 (196cm); Lows: 00:12 (-21cm), 12:28 (108cm)
    const hourly72 = [
      -21, -14, 14, 57, 104, 147, 176, 187, 182, 165, 143, 122,
      110, 110, 125, 148, 174, 192, 196, 182, 151, 111, 66, 26,
    ]
      .map((n) => String(n).padStart(3, ' '))
      .join('');
    const dateAndCode = '261226TK'; // cols 72..79
    const highs28 = ' 709187' + '1743196' + '9999999' + '9999999'; // cols 80..107
    const lows28 = '  12-21' + '1228108' + '9999999' + '9999999'; // cols 108..135
    const line = hourly72 + dateAndCode + highs28 + lows28;
    expect(line.length).toBe(136);

    // 1. Direct shared parser check
    const parsed = parseJmaSuisanText(line, ['2026-12-26']).get('2026-12-26');
    expect(parsed).toBeDefined();
    expect(parsed!.highs).toEqual([
      { time: '07:09', mins: 429, height: 187 },
      { time: '17:43', mins: 1063, height: 196 },
    ]);
    expect(parsed!.lows).toEqual([
      { time: '00:12', mins: 12, height: -21 },
      { time: '12:28', mins: 748, height: 108 },
    ]);

    // 2. Proxy handler __path=jma-tide check
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(line, { status: 200, headers: { 'Content-Type': 'text/plain' } })
    ) as unknown as typeof fetch;

    const jmaRes = createMockRes();
    await handler(
      {
        method: 'GET',
        headers: { origin: 'https://exfish.vercel.app' },
        query: { __path: 'jma-tide', code: 'TK', date: '2026-12-26' },
      },
      jmaRes
    );
    expect(jmaRes.getStatus()).toBe(200);
    const jmaBody = jmaRes.getBody();
    expect(jmaBody.days[0].highs[0]).toEqual({ time: '07:09', mins: 429, height: 187 });
    expect(jmaBody.days[0].lows[0]).toEqual({ time: '00:12', mins: 12, height: -21 });
  });

  it('proxies __path=flood to Open-Meteo GloFAS flood API with daily and past_days allowed', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url.startsWith('https://flood-api.open-meteo.com/v1/flood?')).toBe(true);
      expect(url).toContain('daily=river_discharge');
      expect(url).toContain('past_days=3');
      return new Response(
        JSON.stringify({
          daily: {
            time: ['2026-12-31'],
            river_discharge: [145.2],
            river_discharge_median: [42.0],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const req = {
      method: 'GET',
      headers: { origin: 'https://exfish.vercel.app' },
      query: {
        __path: 'flood',
        latitude: '35.10',
        longitude: '128.95',
        daily: 'river_discharge,river_discharge_median',
        past_days: '3',
        forecast_days: '7',
      },
    };
    const res = createMockRes();
    await handler(req, res);
    expect(res.getStatus()).toBe(200);
    expect(JSON.parse(res.getBody()).daily.river_discharge[0]).toBe(145.2);
  });

  it('rejects disallowed __path with 403', async () => {
    const req = {
      method: 'GET',
      headers: { origin: 'https://exfish.vercel.app' },
      query: { __path: 'evil-endpoint', latitude: '35.10', longitude: '128.95' },
    };
    const res = createMockRes();
    await handler(req, res);
    expect(res.getStatus()).toBe(403);
  });
});
