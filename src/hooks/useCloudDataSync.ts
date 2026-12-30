import React from 'react';
import type { CatchLog, FishingShop, FishingSpot } from '../types';
import { loadAppConfig } from '../core/config/appConfigStore';
import { resolveRegionByCoord } from '../core/config/countryManifest';
import {
  fetchCloudLogsDelta,
  fetchCloudShopsDelta,
  fetchCloudSpotsDelta,
} from '../utils/cloudDb';
import {
  getAllCachedShops,
  getAllCachedSpots,
  saveAllCachedShops,
  saveAllCachedSpots,
} from '../utils/offlineStorage';
import { loadLogsFromStorage, saveLogsToStorage } from '../utils/storage';
import { getDistanceKm } from '../utils/tideEngine';

const LAST_SYNC_STORAGE_KEY = 'exfish_last_sync_at';
const SPOTS_CURSOR_KEY = 'exfish_spots_cursor';
const SHOPS_CURSOR_KEY = 'exfish_shops_cursor';
const LOGS_CURSOR_KEY = 'exfish_logs_cursor';
export const SYNC_COOLDOWN_MS = 15 * 60 * 1000;

interface UseCloudDataSyncParams {
  selectedSpotRef: React.MutableRefObject<FishingSpot | null>;
  userLocationRef: React.MutableRefObject<{ lat: number; lng: number } | null>;
  handleSelectSpotRef: React.MutableRefObject<(spot: FishingSpot, shouldCenter?: boolean) => void>;
  setSpots: React.Dispatch<React.SetStateAction<FishingSpot[]>>;
  setShops: React.Dispatch<React.SetStateAction<FishingShop[]>>;
  setCatchLogs: React.Dispatch<React.SetStateAction<CatchLog[]>>;
  setIsMobileDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

function filterSpotsForRegion(list: FishingSpot[]): FishingSpot[] {
  const region = loadAppConfig().homeRegion;
  const isKr = (s: FishingSpot) => {
    if (s.country_code === 'JP') return false;
    if (s.country_code === 'KR') return true;
    return resolveRegionByCoord(s.lat, s.lng) === 'KR';
  };
  return region === 'JP' ? list.filter((s) => !isKr(s)) : list.filter((s) => isKr(s));
}

export function useCloudDataSync({
  selectedSpotRef,
  userLocationRef,
  handleSelectSpotRef,
  setSpots,
  setShops,
  setCatchLogs,
  setIsMobileDrawerOpen,
}: UseCloudDataSyncParams) {
  const lastSyncAtRef = React.useRef<number>(
    typeof window !== 'undefined' ? Number(localStorage.getItem(LAST_SYNC_STORAGE_KEY) || '0') || 0 : 0
  );
  const isSyncingRef = React.useRef<boolean>(false);
  const isGpsResolvedRef = React.useRef<boolean>(false);

  // 기기 로컬 저장소 및 Supabase DB 조과 데이터 로드 (TTL 내 재방문/새로고침 시 로컬 캐시 우선, 만료 시에만 Supabase 조회)
  const reloadData = React.useCallback(async (force: boolean = false) => {
    if (isSyncingRef.current) return;

    const selectInitialSpot = (rawSpotList: FishingSpot[]) => {
      const spotList = filterSpotsForRegion(rawSpotList);
      if (spotList.length === 0 || selectedSpotRef.current) return;
      let targetSpot = spotList.find((s) => s.id === 'jp-ref-tokyo-wakasu') || spotList[0];
      let shouldCenter = false;
      let hasUrlParam = false;
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const spotParam = params.get('spot');
        if (spotParam) {
          const found = spotList.find((s) => s.id === spotParam || s.id === decodeURIComponent(spotParam));
          if (found) {
            targetSpot = found;
            shouldCenter = true;
            hasUrlParam = true;
            setIsMobileDrawerOpen(true);
          }
        }
      }
      const startupMode = loadAppConfig().startupLocationMode ?? 'last_viewed';
      if (!hasUrlParam && startupMode === 'last_viewed' && typeof window !== 'undefined') {
        try {
          const lastSpotId = localStorage.getItem('exfish_last_viewed_spot_id_v1');
          if (lastSpotId) {
            const foundLast = spotList.find((s) => s.id === lastSpotId);
            if (foundLast) {
              handleSelectSpotRef.current(foundLast, true);
              return;
            }
          }
        } catch {}
      }

      const currentLoc = userLocationRef.current;
      if (!hasUrlParam && startupMode === 'nearest_gps' && currentLoc) {
        let minDist = Infinity;
        for (const s of spotList) {
          const d = getDistanceKm(currentLoc.lat, currentLoc.lng, s.lat, s.lng);
          if (d < minDist) {
            minDist = d;
            targetSpot = s;
          }
        }
        shouldCenter = true;
      } else if (!hasUrlParam && startupMode === 'nearest_gps' && !isGpsResolvedRef.current) {
        // GPS가 아직 대기 중이면 최대 1.5초 유예 후에도 미응답일 때만 기본 포인트 선택 (부팅 시 2회 중복 선택 방지)
        setTimeout(() => {
          if (!selectedSpotRef.current && spotList.length > 0) {
            handleSelectSpotRef.current(spotList[0], false);
          }
        }, 1500);
        return;
      }
      handleSelectSpotRef.current(targetSpot, shouldCenter);
    };

    // TTL 내 재진입/새로고침이면 로컬 캐시로 즉시 복원하고 Supabase 조회 생략
    if (!force && Date.now() - lastSyncAtRef.current < SYNC_COOLDOWN_MS) {
      const cachedSpots = getAllCachedSpots();
      if (cachedSpots.length > 0) {
        setSpots(cachedSpots);
        const cachedShops = getAllCachedShops();
        if (cachedShops.length > 0) {
          setShops(cachedShops);
        }
        const localLogs = loadLogsFromStorage();
        if (localLogs && localLogs.length > 0) {
          setCatchLogs(localLogs);
        }
        selectInitialSpot(cachedSpots);
        return;
      }
    }

    isSyncingRef.current = true;
    try {
      const cachedSpots = getAllCachedSpots();
      const cachedShops = getAllCachedShops();
      const localLogs = loadLogsFromStorage() || [];
      const spotsCursor =
        typeof window !== 'undefined' && cachedSpots.length > 0
          ? localStorage.getItem(SPOTS_CURSOR_KEY)
          : null;
      const shopsCursor =
        typeof window !== 'undefined' && cachedShops.length > 0
          ? localStorage.getItem(SHOPS_CURSOR_KEY)
          : null;
      const logsCursor =
        typeof window !== 'undefined' && localLogs.length > 0
          ? localStorage.getItem(LOGS_CURSOR_KEY)
          : null;

      const [spotsRes, logsRes, shopsSettled] = await Promise.all([
        fetchCloudSpotsDelta(spotsCursor),
        fetchCloudLogsDelta(logsCursor),
        fetchCloudShopsDelta(shopsCursor).then(
          (value) => ({ status: 'fulfilled' as const, value }),
          (reason) => ({ status: 'rejected' as const, reason })
        ),
      ]);

      // 증분(Delta) 또는 전체(Full) 결과 병합
      let nextSpots: FishingSpot[];
      if (spotsRes.isFullSync) {
        nextSpots = spotsRes.rows;
      } else {
        const deletedSet = new Set(spotsRes.deletedIds);
        const mergedMap = new Map<string, FishingSpot>();
        for (const s of cachedSpots) {
          if (!deletedSet.has(s.id)) mergedMap.set(s.id, s);
        }
        for (const s of spotsRes.rows) {
          mergedMap.set(s.id, s);
        }
        nextSpots = Array.from(mergedMap.values());
      }

      let nextLogs: CatchLog[];
      if (logsRes.isFullSync) {
        nextLogs = logsRes.rows;
      } else {
        const deletedLogSet = new Set(logsRes.deletedIds);
        const mergedLogMap = new Map<string, CatchLog>();
        for (const l of localLogs) {
          if (!deletedLogSet.has(l.id)) mergedLogMap.set(l.id, l);
        }
        for (const l of logsRes.rows) {
          mergedLogMap.set(l.id, l);
        }
        nextLogs = Array.from(mergedLogMap.values())
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
          .slice(0, 200);
      }

      const now = Date.now();
      lastSyncAtRef.current = now;
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(LAST_SYNC_STORAGE_KEY, String(now));
          if (spotsRes.maxUpdatedAt) localStorage.setItem(SPOTS_CURSOR_KEY, spotsRes.maxUpdatedAt);
          if (logsRes.maxUpdatedAt) localStorage.setItem(LOGS_CURSOR_KEY, logsRes.maxUpdatedAt);
        } catch {}
      }

      setSpots(nextSpots);
      setCatchLogs(nextLogs);
      saveLogsToStorage(nextLogs);
      saveAllCachedSpots(nextSpots);
      selectInitialSpot(nextSpots);

      if (shopsSettled.status === 'fulfilled') {
        const shopsRes = shopsSettled.value;
        let nextShops: FishingShop[];
        if (shopsRes.isFullSync) {
          nextShops = shopsRes.rows;
        } else {
          const deletedShopSet = new Set(shopsRes.deletedIds);
          const mergedShopMap = new Map<string, FishingShop>();
          for (const sh of cachedShops) {
            if (!deletedShopSet.has(sh.id)) mergedShopMap.set(sh.id, sh);
          }
          for (const sh of shopsRes.rows) {
            mergedShopMap.set(sh.id, sh);
          }
          nextShops = Array.from(mergedShopMap.values());
        }
        if (typeof window !== 'undefined' && shopsRes.maxUpdatedAt) {
          try {
            localStorage.setItem(SHOPS_CURSOR_KEY, shopsRes.maxUpdatedAt);
          } catch {}
        }
        setShops(nextShops);
        saveAllCachedShops(nextShops);
      } else {
        console.warn('낚시점 동기화 건너뜀:', shopsSettled.reason);
      }
    } catch (err) {
      console.warn('Supabase 데이터 로드 실패, 오프라인 로컬 캐시 복원 시도:', err);
      const cached = getAllCachedSpots();
      if (cached.length > 0) {
        setSpots(cached);
        const regionCached = filterSpotsForRegion(cached);
        if (!selectedSpotRef.current && regionCached.length > 0) {
          handleSelectSpotRef.current(regionCached[0], false);
        }
      }
      const localLogs = loadLogsFromStorage();
      if (localLogs && localLogs.length > 0) {
        setCatchLogs(localLogs);
      }
    } finally {
      isSyncingRef.current = false;
    }
  }, [selectedSpotRef, userLocationRef, handleSelectSpotRef, setSpots, setShops, setCatchLogs, setIsMobileDrawerOpen]);

  return { reloadData, lastSyncAtRef, isGpsResolvedRef };
}
