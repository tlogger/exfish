import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchCloudSpotsDelta, saveCloudSpot } from './cloudDb';
import { createDefaultAppConfig, saveAppConfig } from '../core/config/appConfigStore';
import type { FishingSpot } from '../types';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

describe('local_only 저장 모드: 클라우드 레퍼런스 조회 + 로컬 전용 쓰기', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    saveAppConfig({ ...createDefaultAppConfig('KR'), onboarded: true, storageMode: 'local_only' }, storage);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
  });

  it('local_only 모드에서도 공용 클라우드 포인트(KR+JP)를 레퍼런스로 수신하고, 사용자 추가 포인트는 로컬 스토리지에만 저장·병합한다', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (String(url).includes('/api/exfish-master?table=fishing_spots')) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'kr-cloud-1',
                user_id: 'google_116922559805988920261',
                author_name: 'ExFish',
                is_public: true,
                is_deleted: false,
                name: '후포항 작은 방파제',
                spot_type: 'BREAKWATER',
                lat: 36.678,
                lng: 129.456,
                directions: '',
                photo_urls: [],
                fishing_methods: ['LURE'],
                target_species: ['볼락'],
                best_tides: ['ALL'],
                best_times: ['DUSK'],
                description: '',
                created_at: '2026-12-20T00:00:00Z',
              },
              {
                id: 'jp-ref-tokyo-wakasu',
                user_id: 'google_116922559805988920261',
                author_name: 'ExFish Reference',
                is_public: true,
                is_deleted: false,
                name: '若洲海浜公園 防波堤',
                spot_type: 'BREAKWATER',
                lat: 35.619,
                lng: 139.837,
                directions: '',
                photo_urls: [],
                fishing_methods: ['LURE'],
                target_species: ['シーバス'],
                best_tides: ['ALL'],
                best_times: ['DAWN'],
                description: '',
                created_at: '2026-12-20T00:00:00Z',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected cloud write/fetch: ${url}`));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const myLocalSpot: FishingSpot = {
      id: 'local-user-spot-1',
      user_id: 'user-me',
      author_name: '내 포인트',
      is_public: false,
      name: '내 비밀 방파제',
      spot_type: 'BREAKWATER',
      lat: 35.15,
      lng: 129.15,
      directions: '',
      photo_urls: [],
      fishing_methods: ['LURE'],
      target_species: ['우럭'],
      best_tides: ['ALL'],
      best_times: ['DAWN'],
      description: '',
      created_at: '2026-12-27T00:00:00Z',
    };

    const savedOk = await saveCloudSpot(myLocalSpot);
    expect(savedOk).toBe(true);
    // saveCloudSpot은 local_only에서 외부 네트워크 요청을 0건 유지해야 함
    expect(fetchMock).not.toHaveBeenCalled();

    const delta = await fetchCloudSpotsDelta(null);
    const ids = delta.rows.map((r) => r.id);
    expect(ids).toContain('kr-cloud-1');
    expect(ids).toContain('jp-ref-tokyo-wakasu');
    expect(ids).toContain('local-user-spot-1');
  });
});
