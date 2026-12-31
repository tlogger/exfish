import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  clearShadowFeedback,
  loadShadowFeedback,
  recordShadowFeedback,
  summarizeShadowFeedback,
  SHADOW_FEEDBACK_STORAGE_KEY,
} from './shadowFeedbackStore';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('shadowFeedbackStore', () => {
  const hadWindow = 'window' in globalThis;
  const origWindow = (globalThis as { window?: unknown }).window;

  beforeEach(() => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (hadWindow) {
      Object.defineProperty(globalThis, 'window', {
        value: origWindow,
        configurable: true,
        writable: true,
      });
    } else {
      delete (globalThis as { window?: unknown }).window;
    }
  });

  it('returns empty array and null win rate when storage is empty', () => {
    expect(loadShadowFeedback()).toEqual([]);
    expect(summarizeShadowFeedback()).toEqual({
      total: 0,
      detWins: 0,
      mlWins: 0,
      unsure: 0,
      decisive: 0,
      mlWinRatePct: null,
    });
  });

  it('records feedback entries and computes decisive mlWinRatePct ignoring unsure votes', () => {
    recordShadowFeedback({
      spotId: 'spot-1',
      detScore: 62,
      mlScore: 48,
      vote: 'ml',
      eventTag: 'COLD_WATER_SHOCK',
      timestamp: 1000,
    });
    recordShadowFeedback({
      spotId: 'spot-1',
      detScore: 70,
      mlScore: 65,
      vote: 'det',
      timestamp: 2000,
    });
    recordShadowFeedback({
      spotId: 'spot-2',
      detScore: 55,
      mlScore: 58,
      vote: 'ml',
      timestamp: 3000,
    });
    recordShadowFeedback({
      spotId: 'spot-2',
      detScore: 50,
      mlScore: 52,
      vote: 'unsure',
      timestamp: 4000,
    });

    const all = loadShadowFeedback();
    expect(all).toHaveLength(4);
    expect(all[0].spotId).toBe('spot-2');
    expect(all[0].timestamp).toBe(4000);

    expect(summarizeShadowFeedback()).toEqual({
      total: 4,
      detWins: 1,
      mlWins: 2,
      unsure: 1,
      decisive: 3,
      mlWinRatePct: 67,
    });

    expect(summarizeShadowFeedback('spot-1')).toEqual({
      total: 2,
      detWins: 1,
      mlWins: 1,
      unsure: 0,
      decisive: 2,
      mlWinRatePct: 50,
    });
  });

  it('caps stored entries at 200 keeping the newest records', () => {
    for (let i = 0; i < 210; i++) {
      recordShadowFeedback({
        spotId: `spot-${i}`,
        detScore: 50,
        mlScore: 55,
        vote: i % 2 === 0 ? 'ml' : 'det',
        timestamp: i,
      });
    }
    const all = loadShadowFeedback();
    expect(all).toHaveLength(200);
    expect(all[0].timestamp).toBe(209);
    expect(all[199].timestamp).toBe(10);
  });

  it('handles corrupt JSON gracefully and clears storage cleanly', () => {
    window.localStorage.setItem(SHADOW_FEEDBACK_STORAGE_KEY, '{not-valid-json');
    expect(loadShadowFeedback()).toEqual([]);

    window.localStorage.setItem(SHADOW_FEEDBACK_STORAGE_KEY, JSON.stringify({ oops: true }));
    expect(loadShadowFeedback()).toEqual([]);

    recordShadowFeedback({
      spotId: 'spot-a',
      detScore: 40,
      mlScore: 30,
      vote: 'det',
    });
    expect(loadShadowFeedback()).toHaveLength(1);

    clearShadowFeedback();
    expect(loadShadowFeedback()).toEqual([]);
  });
});
