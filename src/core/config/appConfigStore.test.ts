import { describe, it, expect, beforeEach } from 'vitest';
import {
  APP_CONFIG_STORAGE_KEY,
  createDefaultAppConfig,
  loadAppConfig,
  normalizeMapHudConfig,
  resetAppConfigCache,
  resolveHeatmapReachMeters,
  saveAppConfig,
} from './appConfigStore';
import { DEFAULT_MAP_HUD_CONFIG } from './countryManifest';

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    key(i: number) {
      return Array.from(map.keys())[i] ?? null;
    },
    removeItem(k: string) {
      map.delete(k);
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
  };
}

describe('appConfigStore mapHudConfig (Phase 4A TDD)', () => {
  beforeEach(() => {
    resetAppConfigCache();
  });

  it('hydrates default mapHudConfig with 200m reach, shadow mode, and all HUD buttons visible', () => {
    const cfg = createDefaultAppConfig('KR');
    expect(cfg.mapHudConfig).toBeDefined();
    expect(cfg.mapHudConfig?.heatmapReachM).toBe(200);
    expect(cfg.mapHudConfig?.mlDisplayMode).toBe('shadow');
    expect(cfg.mapHudConfig?.visibleButtons).toEqual(DEFAULT_MAP_HUD_CONFIG.visibleButtons);
    expect(cfg.mapHudConfig?.visibleButtons.coastalHeatmap).toBe(true);
    expect(cfg.mapHudConfig?.visibleButtons.windFlow).toBe(true);
  });

  it('persists toggled visibleButtons, reach option, and mlDisplayMode across reload', () => {
    const storage = createMockStorage();
    const initial = createDefaultAppConfig('KR');
    saveAppConfig(
      {
        ...initial,
        mapHudConfig: {
          heatmapReachM: 'tackle_cast',
          mlDisplayMode: 'ml_primary',
          visibleButtons: {
            ...initial.mapHudConfig!.visibleButtons,
            distanceMeasure: false,
            windFlow: false,
          },
        },
      },
      storage
    );

    resetAppConfigCache();
    const loaded = loadAppConfig(storage);
    expect(loaded.mapHudConfig?.heatmapReachM).toBe('tackle_cast');
    expect(loaded.mapHudConfig?.mlDisplayMode).toBe('ml_primary');
    expect(loaded.mapHudConfig?.visibleButtons.distanceMeasure).toBe(false);
    expect(loaded.mapHudConfig?.visibleButtons.windFlow).toBe(false);
    expect(loaded.mapHudConfig?.visibleButtons.coastalHeatmap).toBe(true);
  });

  it('migrates legacy exfish_app_config_v2 JSON without mapHudConfig cleanly', () => {
    const storage = createMockStorage();
    storage.setItem(
      APP_CONFIG_STORAGE_KEY,
      JSON.stringify({
        onboarded: true,
        homeRegion: 'KR',
        uiLocale: 'ko',
        uiMode: 'expert',
        storageMode: 'local_only',
        mapProvider: 'kakao',
        mapSecondaryLang: 'ko',
      })
    );
    const loaded = loadAppConfig(storage);
    expect(loaded.uiMode).toBe('expert');
    expect(loaded.mapHudConfig).toEqual(DEFAULT_MAP_HUD_CONFIG);
  });

  it('sanitizes invalid mapHudConfig values and resolves tackle_cast reach safely', () => {
    const norm = normalizeMapHudConfig({
      heatmapReachM: 999 as any,
      mlDisplayMode: 'invalid' as any,
      visibleButtons: { coastalHeatmap: false } as any,
    });
    expect(norm.heatmapReachM).toBe(200);
    expect(norm.mlDisplayMode).toBe('shadow');
    expect(norm.visibleButtons.coastalHeatmap).toBe(false);
    expect(norm.visibleButtons.windFlow).toBe(true);

    expect(resolveHeatmapReachMeters(100, 75)).toBe(100);
    expect(resolveHeatmapReachMeters(300, 75)).toBe(300);
    expect(resolveHeatmapReachMeters('tackle_cast', 85)).toBe(85);
    expect(resolveHeatmapReachMeters('tackle_cast', 25)).toBe(50);
    expect(resolveHeatmapReachMeters('tackle_cast', 450)).toBe(300);
    expect(resolveHeatmapReachMeters('tackle_cast', undefined)).toBe(200);
    expect(resolveHeatmapReachMeters('tackle_cast', Number.NaN)).toBe(200);
  });
});
