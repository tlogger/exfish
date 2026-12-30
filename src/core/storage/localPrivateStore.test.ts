import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  clearAllLocalPrivateData,
  exportExFishBackup,
  importExFishBackup,
  MAX_BACKUP_BYTES,
  parseExFishBackup,
  readLocalPrivateStore,
  upsertLocalPrivateSpot,
  deleteLocalPrivateSpot,
  upsertLocalPrivateLog,
  resetLocalPrivateStoreForTest,
} from './localPrivateStore';
import {
  localGetAllSpotMemos,
  localGetUserLogsOnly,
  localGetUserSpotsOnly,
  localSaveSpotMemo,
  localUpsertLog,
  localUpsertSpot,
} from '../../utils/localDataAdapter';
import { loadAppConfig, saveAppConfig, resetAppConfigCache } from '../config/appConfigStore';
import { isLocalDataMode } from '../../utils/apiBase';
import { canWriteCloudRecord } from '../../utils/cloudDb';
import type { FishingSpot, CatchLog } from '../../types';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
}

function makeSpot(overrides: Partial<FishingSpot> = {}): FishingSpot {
  return {
    id: 'spot-1',
    user_id: 'local-user',
    author_name: 'Tester',
    name: 'Odaiba Pier',
    spot_type: 'PIER',
    lat: 35.62,
    lng: 139.77,
    directions: '',
    photo_urls: [],
    fishing_methods: ['LURE'],
    target_species: ['SEABASS'],
    best_tides: ['ALL'],
    best_times: ['DAWN'],
    description: 'Private test spot',
    is_public: false,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeLog(overrides: Partial<CatchLog> = {}): CatchLog {
  return {
    id: 'log-1',
    spot_id: 'spot-1',
    user_id: 'local-user',
    user_name: 'Tester',
    catch_date: '2026-11-10',
    catch_time: '06:30',
    fish_species: '농어',
    fish_size_cm: 62,
    fish_count: 1,
    catch_method: 'LURE',
    lure_bait: 'Minnow 90mm',
    catch_mul: '8물',
    tide_state: '들물',
    water_temp: 18.5,
    wind_speed: 3.1,
    memo: 'Good bite',
    is_public: false,
    created_at: '2026-11-10T06:30:00.000Z',
    updated_at: '2026-11-10T06:30:00.000Z',
    ...overrides,
  };
}

describe('localPrivateStore, runtime storageMode & cloud privacy guards', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    resetAppConfigCache();
    resetLocalPrivateStoreForTest();
  });

  it('isLocalDataMode honors runtime AppConfigV2 storageMode === local_only vs cloud_sync', () => {
    // Default fresh install without session token -> local_only
    expect(isLocalDataMode()).toBe(true);

    saveAppConfig({ ...loadAppConfig(), storageMode: 'cloud_sync' });
    expect(isLocalDataMode()).toBe(false);

    saveAppConfig({ ...loadAppConfig(), storageMode: 'local_only' });
    expect(isLocalDataMode()).toBe(true);
  });

  it('canWriteCloudRecord blocks unauthenticated user-me writes with auth_required', () => {
    expect(canWriteCloudRecord(undefined)).toEqual({ ok: false, reason: 'auth_required' });
    expect(canWriteCloudRecord('user-me')).toEqual({ ok: false, reason: 'auth_required' });
    // Even with a google_ user_id, missing session token blocks cloud write
    expect(canWriteCloudRecord('google_12345')).toEqual({ ok: false, reason: 'auth_required' });

    localStorage.setItem('exfish_user_session_token', 'signed.token');
    expect(canWriteCloudRecord('google_12345')).toEqual({ ok: true });
  });

  it('serializes concurrent writes and supports soft-delete tombstones', async () => {
    await Promise.all([
      upsertLocalPrivateSpot(makeSpot({ id: 'spot-a', name: 'A' })),
      upsertLocalPrivateSpot(makeSpot({ id: 'spot-b', name: 'B' })),
      upsertLocalPrivateLog(makeLog({ id: 'log-a' })),
    ]);

    let state = readLocalPrivateStore();
    expect(state.spots.filter((s) => !s.is_deleted)).toHaveLength(2);
    expect(state.logs.filter((l) => !l.is_deleted)).toHaveLength(1);

    await deleteLocalPrivateSpot('spot-a');
    state = readLocalPrivateStore();
    const deleted = state.spots.find((s) => s.id === 'spot-a');
    expect(deleted?.is_deleted).toBe(true);
    expect(state.spots.filter((s) => !s.is_deleted)).toHaveLength(1);
  });

  it('exports and imports .exfish backup with UUID + latest updated_at merge and 10MB cap', async () => {
    await upsertLocalPrivateSpot(
      makeSpot({ id: 'spot-1', name: 'Older Local', updated_at: '2026-11-01T00:00:00.000Z' })
    );
    await upsertLocalPrivateSpot(
      makeSpot({ id: 'spot-2', name: 'Newer Local', updated_at: '2026-11-20T00:00:00.000Z' })
    );

    const exported = exportExFishBackup();
    expect(exported).toContain('"version":1');

    const incomingPayload = JSON.stringify({
      version: 1,
      exportedAt: '2026-11-25T00:00:00.000Z',
      spots: [
        makeSpot({ id: 'spot-1', name: 'Newer Imported', updated_at: '2026-11-15T00:00:00.000Z' }),
        makeSpot({ id: 'spot-2', name: 'Stale Imported', updated_at: '2026-11-05T00:00:00.000Z' }),
        makeSpot({ id: 'spot-3', name: 'Brand New Imported', updated_at: '2026-11-18T00:00:00.000Z' }),
      ],
      logs: [makeLog({ id: 'log-import-1' })],
      memos: [],
    });

    const summary = await importExFishBackup(incomingPayload);
    expect(summary.spotsMerged).toBe(3);
    expect(summary.logsMerged).toBe(1);

    const state = readLocalPrivateStore();
    expect(state.spots.find((s) => s.id === 'spot-1')?.name).toBe('Newer Imported');
    expect(state.spots.find((s) => s.id === 'spot-2')?.name).toBe('Newer Local');
    expect(state.spots.find((s) => s.id === 'spot-3')?.name).toBe('Brand New Imported');

    // Oversized (> 10MB) backup rejected
    const huge = 'x'.repeat(MAX_BACKUP_BYTES + 10);
    await expect(importExFishBackup(huge)).rejects.toThrow(/10MB/);
  });

  it('exports spots, logs, and memos written via localDataAdapter (fixes empty 85-byte backup bug)', () => {
    localUpsertSpot(makeSpot({ id: 'jeju-1', name: '제주 애월 방파제', lat: 33.46, lng: 126.31 }));
    localUpsertLog(makeLog({ id: 'jeju-log-1', spot_id: 'jeju-1', fish_species: '무늬오징어' }));
    localSaveSpotMemo({
      id: 'memo-1',
      spot_id: 'jeju-1',
      user_id: 'local-user',
      user_name: 'Tester',
      content: '해질녘 에깅 활성',
      created_at: '2026-12-30T05:00:00.000Z',
    });

    const exported = JSON.parse(exportExFishBackup());
    expect(exported.version).toBe(1);
    expect(exported.spots.some((s: FishingSpot) => s.id === 'jeju-1' && s.name === '제주 애월 방파제')).toBe(true);
    expect(exported.logs.some((l: CatchLog) => l.id === 'jeju-log-1')).toBe(true);
    expect(exported.memos.some((m: { id: string }) => m.id === 'memo-1')).toBe(true);
  });

  it('importExFishBackup mirrors merged records into localDataAdapter and parseExFishBackup does not mutate storage', async () => {
    const backup = JSON.stringify({
      version: 1,
      exportedAt: '2026-12-30T05:00:00.000Z',
      spots: [makeSpot({ id: 'imp-1', name: '성산포 포인트', lat: 33.47, lng: 126.93 })],
      logs: [makeLog({ id: 'imp-log-1', spot_id: 'imp-1' })],
      memos: [
        {
          id: 'imp-memo-1',
          spot_id: 'imp-1',
          user_id: 'local-user',
          user_name: 'Tester',
          content: '메모 테스트',
          created_at: '2026-12-30T05:00:00.000Z',
        },
      ],
    });

    // parseExFishBackup must NOT write to localStorage (used by Cloud import confirm)
    const parsed = parseExFishBackup(backup);
    expect(parsed.spots).toHaveLength(1);
    expect(localGetUserSpotsOnly()).toHaveLength(0);
    expect(readLocalPrivateStore().spots).toHaveLength(0);

    // Invalid schema / malformed JSON rejected cleanly
    expect(() => parseExFishBackup('{bad json')).toThrow(/Malformed/);
    expect(() => parseExFishBackup(JSON.stringify({ version: 99, spots: [], logs: [] }))).toThrow(/Unsupported/);

    // Local import writes to both localPrivateStore and localDataAdapter
    const summary = await importExFishBackup(backup);
    expect(summary).toEqual({ spotsMerged: 1, logsMerged: 1, memosMerged: 1 });
    expect(localGetUserSpotsOnly().map((s) => s.id)).toEqual(['imp-1']);
    expect(localGetUserLogsOnly().map((l) => l.id)).toEqual(['imp-log-1']);
    expect(localGetAllSpotMemos().map((m) => m.id)).toEqual(['imp-memo-1']);
  });

  it('clearAllLocalPrivateData removes both private store and localDataAdapter keys', async () => {
    await upsertLocalPrivateSpot(makeSpot({ id: 'priv-1' }));
    localUpsertSpot(makeSpot({ id: 'adap-1' }));
    localUpsertLog(makeLog({ id: 'adap-log-1' }));
    localSaveSpotMemo({
      id: 'adap-memo-1',
      spot_id: 'adap-1',
      user_id: 'local-user',
      user_name: 'Tester',
      content: 'Clear me',
      created_at: '2026-12-30T05:00:00.000Z',
    });

    await clearAllLocalPrivateData();

    expect(readLocalPrivateStore()).toEqual({ version: 1, spots: [], logs: [], memos: [] });
    expect(localGetUserSpotsOnly()).toHaveLength(0);
    expect(localGetUserLogsOnly()).toHaveLength(0);
    expect(localGetAllSpotMemos()).toHaveLength(0);
  });
});
