import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  buildScreenVectorField,
  buildSnappedWindGrid,
  buildUniformWindGridField,
  clearWindGridCache,
  fetchWindGridField,
  meteorologicalToUV,
  sampleWindAtLatLng,
} from './windGridField';
import proxyHandler from '../../api/openmeteo-proxy';

function createMockRes() {
  let statusCode = 200;
  let body: any;
  const res: any = {
    setHeader: vi.fn(),
    status: vi.fn((code: number) => {
      statusCode = code;
      return res;
    }),
    json: vi.fn((p: any) => {
      body = p;
      return res;
    }),
    send: vi.fn((p: any) => {
      body = p;
      return res;
    }),
    end: vi.fn(() => res),
    getStatus: () => statusCode,
    getBody: () => body,
  };
  return res;
}

describe('windGridField — Windy-style Vector Field & Batch Proxy', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearWindGridCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    clearWindGridCache();
  });

  it('converts meteorological wind FROM direction to exact (u=East+, v=North+) vectors', () => {
    // 북풍 (0°): 북에서 남으로 붊 -> u=0, v=-10
    const north = meteorologicalToUV(10, 0);
    expect(north.u).toBeCloseTo(0, 5);
    expect(north.v).toBeCloseTo(-10, 5);

    // 동풍 (90°): 동에서 서로 붊 -> u=-10, v=0
    const east = meteorologicalToUV(10, 90);
    expect(east.u).toBeCloseTo(-10, 5);
    expect(east.v).toBeCloseTo(0, 5);

    // 남풍 (180°): 남에서 북으로 붊 -> u=0, v=+10
    const south = meteorologicalToUV(10, 180);
    expect(south.u).toBeCloseTo(0, 5);
    expect(south.v).toBeCloseTo(10, 5);

    // 서풍 (270°): 서에서 동으로 붊 -> u=+10, v=0
    const west = meteorologicalToUV(10, 270);
    expect(west.u).toBeCloseTo(10, 5);
    expect(west.v).toBeCloseTo(0, 5);
  });

  it('snaps nearby viewports to the same 6×6 (36-point) macro-grid cacheKey for high CDN cache hit rate', () => {
    const g1 = buildSnappedWindGrid({ minLat: 35.12, maxLat: 37.82, minLng: 126.15, maxLng: 129.15 }, 9);
    const g2 = buildSnappedWindGrid({ minLat: 35.18, maxLat: 37.88, minLng: 126.20, maxLng: 129.20 }, 9);

    expect(g1.rows).toBe(6);
    expect(g1.cols).toBe(6);
    expect(g1.lats.length).toBe(36);
    expect(g1.lngs.length).toBe(36);
    expect(g1.cacheKey).toBe(g2.cacheKey);
  });

  it('fetches all 36 grid nodes in 1 batch HTTP request with 25-hour (+0h..+24h) vector field and interpolates bilinearly', async () => {
    const spec = buildSnappedWindGrid({ minLat: 35.0, maxLat: 37.0, minLng: 126.0, maxLng: 128.0 }, 9);

    const hourlyTimes = Array.from({ length: 48 }, (_, h) => {
      const day = h < 24 ? '2026-12-26' : '2026-12-27';
      return `${day}T${String(h % 24).padStart(2, '0')}:00`;
    });

    const mockBatch = spec.lats.map((_, idx) => ({
      current: {
        time: '2026-12-26T00:00',
        wind_speed_10m: 4 + (idx % 6), // 4..9 m/s west-to-east gradient
        wind_direction_10m: 270, // 서풍 -> 동향(+u)
      },
      hourly: {
        time: hourlyTimes,
        wind_speed_10m: hourlyTimes.map((_, h) => (h === 12 ? 12 : 4 + (idx % 6))),
        wind_direction_10m: hourlyTimes.map((_, h) => (h === 12 ? 0 : 270)), // +12h에 북풍 12m/s로 전환
      },
    }));

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(mockBatch), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const field = await fetchWindGridField(spec);
    expect(field).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(field!.hours).toBe(25);

    // Second call hits memory cache (0 additional network calls)
    const cached = await fetchWindGridField(spec);
    expect(cached).toBe(field);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Bilinear interpolation at center (+0h: westerly, average speed 6.5 m/s -> u = +6.5, v = 0)
    const midLat = (spec.minLat + spec.maxLat) / 2;
    const midLng = (spec.minLng + spec.maxLng) / 2;
    const s0 = sampleWindAtLatLng(field!, midLat, midLng, 0);
    expect(s0.u).toBeCloseTo(6.5, 1);
    expect(s0.v).toBeCloseTo(0, 3);

    // At +12h: switches to northerly 12 m/s -> u = 0, v = -12
    const s12 = sampleWindAtLatLng(field!, midLat, midLng, 12);
    expect(s12.u).toBeCloseTo(0, 3);
    expect(s12.v).toBeCloseTo(-12, 1);
  });

  it('enforces 100-coordinate batch ceiling on api/openmeteo-proxy (allows 36-point wind grid, blocks 101-point DoS)', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })
    ) as unknown as typeof fetch;

    // 36 points -> allowed (200)
    const okRes = createMockRes();
    await proxyHandler(
      {
        method: 'GET',
        headers: { origin: 'https://exfish.vercel.app' },
        query: {
          __path: 'forecast',
          path: 'forecast',
          latitude: Array.from({ length: 36 }, () => '35.5').join(','),
          longitude: Array.from({ length: 36 }, () => '129.0').join(','),
        },
      },
      okRes
    );
    expect(okRes.getStatus()).toBe(200);

    // 101 points -> rejected (400)
    const badRes = createMockRes();
    await proxyHandler(
      {
        method: 'GET',
        headers: { origin: 'https://exfish.vercel.app' },
        query: {
          __path: 'forecast',
          path: 'forecast',
          latitude: Array.from({ length: 101 }, () => '35.5').join(','),
          longitude: Array.from({ length: 101 }, () => '129.0').join(','),
        },
      },
      badRes
    );
    expect(badRes.getStatus()).toBe(400);
  });

  it('tracks validCount in buildScreenVectorField and builds uniform anchor fallback grid', () => {
    const spec = buildSnappedWindGrid({ minLat: 33.2, maxLat: 33.6, minLng: 126.4, maxLng: 126.8 }, 4);
    const uniform = buildUniformWindGridField(spec, {
      lat: 33.24,
      lng: 126.56,
      speedMs: 6.0,
      directionDeg: 270,
    });
    expect(uniform.hours).toBe(25);
    const s = sampleWindAtLatLng(uniform, 33.24, 126.56, 5);
    expect(s.u).toBeCloseTo(6.0, 3);
    expect(s.v).toBeCloseTo(0, 3);

    const unreadyBridge: any = { screenToLatLng: () => null };
    const zeroField = buildScreenVectorField(uniform, unreadyBridge, 800, 600, 0);
    expect(zeroField.validCount).toBe(0);

    const readyBridge: any = { screenToLatLng: () => ({ lat: 33.24, lng: 126.56 }) };
    const okField = buildScreenVectorField(uniform, readyBridge, 800, 600, 0);
    expect(okField.validCount).toBe(48 * 48);
    expect(okField.data[2]).toBeCloseTo(6.0, 2);
  });
});
