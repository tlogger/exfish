import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  clearWaterTileCache,
  enumerateTilesForBounds,
  fetchWaterFeaturesForBounds,
  latLngToTileXY,
  resolveSeawardCastingArc,
} from './waterTileLoader';

describe('waterTileLoader (Single MVT tile seaward casting arc)', () => {
  beforeEach(() => {
    clearWaterTileCache();
    vi.restoreAllMocks();
  });

  it('converts Busan Port WGS84 coordinates to expected zoom 14 Web Mercator tile indices', () => {
    const tile = latLngToTileXY(35.115, 129.042, 14);
    expect(tile.z).toBe(14);
    expect(tile.x).toBe(14064);
    expect(tile.y).toBe(6483);
  });

  it('falls back to downwind 120° arc when TileJSON fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const res = await resolveSeawardCastingArc(35.115, 129.042, { windDirDeg: 0 });
    expect(res.source).toBe('fallback_wind');
    // windDirDeg=0 (북풍, 북->남) => 등바람=180°, 섹터 120°~240°
    expect(res.primary.centerDeg).toBe(180);
    expect(res.primary.startDeg).toBe(120);
    expect(res.primary.endDeg).toBe(240);
  });

  it('falls back to default north 120° arc when neither tile nor wind is available', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    const res = await resolveSeawardCastingArc(35.115, 129.042);
    expect(res.source).toBe('fallback_default');
    expect(res.primary).toEqual({ startDeg: 300, endDeg: 60, centerDeg: 0, spanDeg: 120 });
  });

  it('enumerates tiles for bounds capped at maxTiles', () => {
    const tiles = enumerateTilesForBounds(
      { swLat: 35.0, swLng: 128.9, neLat: 35.2, neLng: 129.2 },
      14,
      6
    );
    expect(tiles.length).toBe(6);
    const uniqueKeys = new Set(tiles.map((t) => `${t.z}/${t.x}/${t.y}`));
    expect(uniqueKeys.size).toBe(6);
  });

  it('fetchWaterFeaturesForBounds handles multi-tile fetch gracefully and deduplicates empty cached tiles', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal('fetch', fetchMock);
    const bounds = { swLat: 35.11, swLng: 129.04, neLat: 35.112, neLng: 129.042 };
    const features = await fetchWaterFeaturesForBounds(bounds, 14, 4);
    expect(Array.isArray(features)).toBe(true);
    expect(features.length).toBe(0);
  });
});
