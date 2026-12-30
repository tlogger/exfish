import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { CatchLog, FishingSpot, FishingShop, SpotMemo, ShopMemo } from '../types';
import { getApiBaseUrl, getDataMode, isHardLocalDevMode, isLocalDataMode } from './apiBase';
import {
  localDeleteLog,
  localDeleteSpot,
  localGetLogs,
  localGetShops,
  localGetSpots,
  localGetUserLogsOnly,
  localGetUserSpotsOnly,
  localUpsertLog,
  localUpsertSpot,
} from './localDataAdapter';

const STORAGE_KEY_URL = 'espfish_supabase_url';
const STORAGE_KEY_ANON = 'espfish_supabase_anon_key';
const STORAGE_KEY_MEMOS = 'espfish_spot_memos';
const STORAGE_KEY_SHOP_MEMOS = 'espfish_shop_memos';
const STORAGE_KEY_ETAG_PREFIX = 'exfish_cdn_etag_v1_';
const STORAGE_KEY_SNAPSHOT_PREFIX = 'exfish_cdn_snapshot_v1_';
import {
  applyPendingOverrides,
  clearPrivateLocalCaches,
  recordPendingOverride,
} from './pendingOverrides';
import {
  extractMaxTimestamp,
  fromDbLogRecord,
  fromDbShopRecord,
  fromDbSpotRecord,
  isMissingColumnError,
  isMissingTableError,
  toDbLogRecord,
  toDbSpotRecord,
} from './cloudDbSerializers';

export { clearPrivateLocalCaches };

// 사용자가 생성한 Supabase Project URL 및 Publishable Key 기본값 (tlogger's Project)
export const DEFAULT_SUPABASE_URL = 'https://johtqemdlprtbpohdkgu.supabase.co';
export const DEFAULT_SUPABASE_KEY = 'sb_publishable_Aj8gNxqXefjkBg6H6zsCxw_icac_-2G';

let supabaseInstance: SupabaseClient | null = null;

export interface CloudDbConfig {
  url: string;
  anonKey: string;
}

/** 클라우드 DB 설정 가져오기 (항상 Supabase 사용) */
export function getSavedCloudConfig(): CloudDbConfig {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const qUrl = params.get('sb_url');
    const qKey = params.get('sb_key');
    if (qUrl && qKey) {
      saveCloudConfig(qUrl, qKey);
      window.history.replaceState({}, document.title, window.location.pathname);
      return { url: qUrl, anonKey: qKey };
    }

    const savedUrl = localStorage.getItem(STORAGE_KEY_URL) || DEFAULT_SUPABASE_URL;
    const savedKey = localStorage.getItem(STORAGE_KEY_ANON) || DEFAULT_SUPABASE_KEY;
    return { url: savedUrl, anonKey: savedKey };
  }

  const envUrl = typeof import.meta !== 'undefined' && import.meta?.env ? import.meta.env.VITE_SUPABASE_URL : undefined;
  const envKey = typeof import.meta !== 'undefined' && import.meta?.env ? import.meta.env.VITE_SUPABASE_ANON_KEY : undefined;

  return {
    url: envUrl || DEFAULT_SUPABASE_URL,
    anonKey: envKey || DEFAULT_SUPABASE_KEY,
  };
}

/** 클라우드 DB 설정 저장 */
export function saveCloudConfig(url: string, anonKey: string): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEY_URL, url.trim());
    localStorage.setItem(STORAGE_KEY_ANON, anonKey.trim());
  }
  supabaseInstance = null;
}

/** 기본 Supabase 설정으로 초기화 */
export function clearCloudConfig(): void {
  if (typeof window !== 'undefined') {
    localStorage.removeItem(STORAGE_KEY_URL);
    localStorage.removeItem(STORAGE_KEY_ANON);
  }
  supabaseInstance = null;
}

/** Supabase 클라이언트 초기화 */
export function getSupabase(): SupabaseClient {
  if (supabaseInstance) return supabaseInstance;

  const config = getSavedCloudConfig();
  supabaseInstance = createClient(config.url, config.anonKey, {
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
  return supabaseInstance;
}

/** 클라우드 DB 연결 테스트 */
export async function testCloudConnection(url: string, anonKey: string): Promise<boolean> {
  try {
    const client = createClient(url.trim(), anonKey.trim());
    const { error } = await client.from('fishing_spots').select('id').limit(1);
    if (error) {
      console.error('Supabase connection test error:', error);
      return false;
    }
    return true;
  } catch (e) {
    console.error('Test connection failed:', e);
    return false;
  }
}

export interface DeltaSyncResult<T> {
  rows: T[];
  deletedIds: string[];
  maxUpdatedAt: string | null;
  isFullSync: boolean;
}

type MasterCdnTable = 'fishing_spots' | 'fishing_shops' | 'catch_logs' | 'spot_memos' | 'shop_memos';

async function fetchMasterViaEdgeProxy(
  table: MasterCdnTable,
  extraQuery = ''
): Promise<Record<string, any>[] | null> {
  if (typeof fetch === 'undefined') return null;
  const baseUrl = getApiBaseUrl();
  const cacheId = `${table}${extraQuery ? `_${extraQuery}` : ''}`;
  const etagKey = `${STORAGE_KEY_ETAG_PREFIX}${cacheId}`;
  const snapKey = `${STORAGE_KEY_SNAPSHOT_PREFIX}${cacheId}`;

  const headers: Record<string, string> = {};
  let cachedRows: Record<string, any>[] | null = null;
  if (typeof localStorage !== 'undefined') {
    try {
      const savedEtag = localStorage.getItem(etagKey);
      const savedSnap = localStorage.getItem(snapKey);
      if (savedSnap) {
        const parsed = JSON.parse(savedSnap);
        if (Array.isArray(parsed)) cachedRows = parsed;
      }
      if (savedEtag && cachedRows) {
        headers['If-None-Match'] = savedEtag;
      }
    } catch {}
  }

  try {
    const querySuffix = extraQuery ? `&${extraQuery}` : '';
    const res = await fetch(`${baseUrl}/api/exfish-master?table=${table}${querySuffix}`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(6000),
    });
    if (res.status === 304 && cachedRows) {
      return cachedRows;
    }
    if (!res.ok) return cachedRows;
    const json = await res.json();
    if (!Array.isArray(json)) return cachedRows;

    const nextEtag = res.headers?.get?.('ETag') || res.headers?.get?.('etag');
    if (typeof localStorage !== 'undefined') {
      try {
        if (nextEtag) localStorage.setItem(etagKey, nextEtag);
        // 대용량 테이블 스냅샷은 5MB 쿼터 보호 하에 캐시
        const serialized = JSON.stringify(json);
        if (serialized.length < 1_800_000) {
          localStorage.setItem(snapKey, serialized);
        }
      } catch {}
    }
    return json;
  } catch {
    return cachedRows;
  }
}

async function fetchMyPrivateData(): Promise<{
  spots: FishingSpot[];
  catch_logs: CatchLog[];
  spot_memos: SpotMemo[];
} | null> {
  if (typeof fetch === 'undefined' || typeof localStorage === 'undefined' || isLocalDataMode()) {
    return null;
  }
  const sessionToken = localStorage.getItem('exfish_user_session_token');
  if (!sessionToken) return null;

  try {
    const res = await fetch(`${getApiBaseUrl()}/api/my-private-data`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${sessionToken}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      spots: Array.isArray(data?.spots) ? data.spots.map(fromDbSpotRecord) : [],
      catch_logs: Array.isArray(data?.catch_logs) ? data.catch_logs.map(fromDbLogRecord) : [],
      spot_memos: Array.isArray(data?.spot_memos) ? data.spot_memos : [],
    };
  } catch {
    return null;
  }
}

/** 압축된 이미지를 /api/upload-photo(Vercel Blob)에 업로드하고 불변 CDN URL 반환 (Base64 DB 저장 전면 금지) */
export async function uploadPhotoToStorage(
  dataUrl: string,
  folder: 'catch_logs' | 'fishing_spots',
  _idHint?: string
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;
  if (isLocalDataMode()) {
    // 로컬 전용 모드: 외부 업로드(Vercel Blob) 차단 및 로컬 DataURL 유지
    return dataUrl;
  }

  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(dataUrl);
  if (!match) {
    throw new Error('올바르지 않은 이미지 형식입니다.');
  }
  const mime = match[1].toLowerCase();
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  if (bytes.byteLength > 300 * 1024) {
    throw new Error('사진 용량이 300KB를 초과합니다. 해상도를 줄여 다시 시도해 주세요.');
  }

  const sessionToken = typeof localStorage !== 'undefined'
    ? localStorage.getItem('exfish_user_session_token')
    : null;
  if (!sessionToken) {
    throw new Error('사진 업로드를 위해 다시 로그인해 주세요.');
  }

  const blobFolder = folder === 'catch_logs' ? 'catches' : 'spots';
  const res = await fetch(`${getApiBaseUrl()}/api/upload-photo`, {
    method: 'POST',
    headers: {
      'Content-Type': mime,
      Authorization: `Bearer ${sessionToken}`,
      'X-Photo-Folder': blobFolder,
    },
    body: bytes,
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error || `사진 업로드 실패 (${res.status})`);
  }
  const json = await res.json();
  if (!json?.url) {
    throw new Error('사진 업로드 응답에 URL이 없습니다.');
  }
  return json.url;
}

/** 포인트 조회 (VITE_DATA_MODE=local -> 로컬, local_only -> 공용 클라우드 레퍼런스 읽기 + 로컬 저장소 병합, cloud_sync -> Edge CDN + 비공개 병합) */
export async function fetchCloudSpotsDelta(sinceIso?: string | null): Promise<DeltaSyncResult<FishingSpot>> {
  if (isHardLocalDevMode()) {
    return {
      rows: localGetSpots().map((s) => ({ ...s, storage_origin: 'local' as const })),
      deletedIds: [],
      maxUpdatedAt: new Date().toISOString(),
      isFullSync: true,
    };
  }

  // local_only 모드: 클라우드 공용 포인트는 레퍼런스로 항상 표시하고, 사용자가 추가/수정한 로컬 포인트와 병합
  if (isLocalDataMode()) {
    const edgeRows = await fetchMasterViaEdgeProxy('fishing_spots');
    const publicSpots = edgeRows
      ? edgeRows.filter((r: any) => r.is_deleted !== true && r.is_public !== false).map(fromDbSpotRecord)
      : [];
    const localSpots = (publicSpots.length > 0 ? localGetUserSpotsOnly() : localGetSpots()).map((s) => ({ ...s, storage_origin: 'local' as const }));
    const mergedMap = new Map<string, FishingSpot>();
    for (const s of publicSpots) mergedMap.set(s.id, s);
    for (const ls of localSpots) {
      const existingCloud = mergedMap.get(ls.id);
      if (!existingCloud) {
        mergedMap.set(ls.id, ls);
        continue;
      }
      const localMs = Date.parse(ls.updated_at || ls.created_at || '') || 0;
      const cloudMs = Date.parse(existingCloud.updated_at || existingCloud.created_at || '') || 0;
      if (localMs > cloudMs) {
        mergedMap.set(ls.id, ls);
      }
    }
    return {
      rows: Array.from(mergedMap.values()),
      deletedIds: [],
      maxUpdatedAt: (edgeRows && extractMaxTimestamp(edgeRows)) || new Date().toISOString(),
      isFullSync: true,
    };
  }

  // 기본 CDN 모드: 재방문자도 sinceIso로 Supabase를 직접 치지 않고 Edge CDN + ETag(304)를 사용
  if (getDataMode() === 'cdn') {
    const [edgeRows, privateData] = await Promise.all([
      fetchMasterViaEdgeProxy('fishing_spots'),
      fetchMyPrivateData(),
    ]);
    if (edgeRows) {
      const publicSpots = edgeRows
        .filter((r: any) => r.is_deleted !== true && r.is_public !== false)
        .map(fromDbSpotRecord);
      const mergedMap = new Map<string, FishingSpot>();
      for (const s of publicSpots) mergedMap.set(s.id, s);
      if (privateData?.spots) {
        for (const ps of privateData.spots) mergedMap.set(ps.id, ps);
      }
      const finalRows = applyPendingOverrides('fishing_spots', Array.from(mergedMap.values()));
      return {
        rows: finalRows,
        deletedIds: [],
        maxUpdatedAt: extractMaxTimestamp(edgeRows) || sinceIso || null,
        isFullSync: true,
      };
    }
  }

  const client = getSupabase();

  if (sinceIso) {
    const { data, error } = await client
      .from('fishing_spots')
      .select('*')
      .gt('updated_at', sinceIso)
      .order('updated_at', { ascending: true });

    if (!error) {
      const records = data || [];
      const activeRows: FishingSpot[] = [];
      const deletedIds: string[] = [];
      for (const r of records) {
        if (r.is_deleted === true) {
          deletedIds.push(r.id);
        } else {
          activeRows.push(fromDbSpotRecord(r));
        }
      }
      return {
        rows: applyPendingOverrides('fishing_spots', activeRows),
        deletedIds,
        maxUpdatedAt: extractMaxTimestamp(records) || sinceIso,
        isFullSync: false,
      };
    }

    if (!isMissingColumnError(error)) {
      throw error;
    }
  }

  // 폴백: Edge CDN 재시도
  const edgeRows = await fetchMasterViaEdgeProxy('fishing_spots');
  if (edgeRows && edgeRows.length > 0) {
    const activeRecords = edgeRows.filter((r: any) => r.is_deleted !== true && r.is_public !== false);
    return {
      rows: applyPendingOverrides('fishing_spots', activeRecords.map(fromDbSpotRecord)),
      deletedIds: [],
      maxUpdatedAt: extractMaxTimestamp(edgeRows),
      isFullSync: true,
    };
  }

  // Edge 프록시 미응답 시 직접 조회 폴백
  const { data, error } = await client
    .from('fishing_spots')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching Supabase spots:', error);
    throw error;
  }

  if (!data || data.length === 0) {
    return { rows: [], deletedIds: [], maxUpdatedAt: null, isFullSync: true };
  }

  const activeRecords = data.filter((r: any) => r.is_deleted !== true);
  return {
    rows: activeRecords.map(fromDbSpotRecord),
    deletedIds: [],
    maxUpdatedAt: extractMaxTimestamp(data),
    isFullSync: true,
  };
}

/** 조과 조회 (VITE_DATA_MODE=local -> 로컬, local_only -> 공용 조과 레퍼런스 + 로컬 조과 병합, cloud_sync -> Edge CDN + 비공개 병합) */
export async function fetchCloudLogsDelta(sinceIso?: string | null): Promise<DeltaSyncResult<CatchLog>> {
  if (isHardLocalDevMode()) {
    return {
      rows: localGetLogs(),
      deletedIds: [],
      maxUpdatedAt: new Date().toISOString(),
      isFullSync: true,
    };
  }

  if (isLocalDataMode()) {
    const edgeRows = await fetchMasterViaEdgeProxy('catch_logs');
    const publicLogs = edgeRows
      ? edgeRows.filter((r: any) => r.is_deleted !== true && r.is_public !== false).map(fromDbLogRecord)
      : [];
    const localLogs = publicLogs.length > 0 ? localGetUserLogsOnly() : localGetLogs();
    const mergedMap = new Map<string, CatchLog>();
    for (const l of publicLogs) mergedMap.set(l.id, l);
    for (const ll of localLogs) mergedMap.set(ll.id, ll);
    const sorted = Array.from(mergedMap.values())
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 200);
    return {
      rows: sorted,
      deletedIds: [],
      maxUpdatedAt: (edgeRows && extractMaxTimestamp(edgeRows)) || new Date().toISOString(),
      isFullSync: true,
    };
  }

  if (getDataMode() === 'cdn') {
    const [edgeRows, privateData] = await Promise.all([
      fetchMasterViaEdgeProxy('catch_logs'),
      fetchMyPrivateData(),
    ]);
    if (edgeRows) {
      const publicLogs = edgeRows
        .filter((r: any) => r.is_deleted !== true && r.is_public !== false)
        .map(fromDbLogRecord);
      const mergedMap = new Map<string, CatchLog>();
      for (const l of publicLogs) mergedMap.set(l.id, l);
      if (privateData?.catch_logs) {
        for (const pl of privateData.catch_logs) mergedMap.set(pl.id, pl);
      }
      const finalRows = applyPendingOverrides('catch_logs', Array.from(mergedMap.values()));
      return {
        rows: finalRows,
        deletedIds: [],
        maxUpdatedAt: extractMaxTimestamp(edgeRows) || sinceIso || null,
        isFullSync: true,
      };
    }
  }

  const client = getSupabase();

  if (sinceIso) {
    const { data, error } = await client
      .from('catch_logs')
      .select('*')
      .gt('updated_at', sinceIso)
      .order('updated_at', { ascending: true })
      .limit(200);

    if (!error) {
      const records = data || [];
      const activeRows: CatchLog[] = [];
      const deletedIds: string[] = [];
      for (const r of records) {
        if (r.is_deleted === true) {
          deletedIds.push(r.id);
        } else {
          activeRows.push(fromDbLogRecord(r));
        }
      }
      return {
        rows: activeRows,
        deletedIds,
        maxUpdatedAt: extractMaxTimestamp(records) || sinceIso,
        isFullSync: false,
      };
    }

    if (!isMissingColumnError(error)) {
      throw error;
    }
  }

  const { data, error } = await client
    .from('catch_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    console.error('Error fetching Supabase logs:', error);
    throw error;
  }

  if (!data || data.length === 0) {
    return { rows: [], deletedIds: [], maxUpdatedAt: null, isFullSync: true };
  }

  const activeRecords = data.filter((r: any) => r.is_deleted !== true);
  return {
    rows: activeRecords.map(fromDbLogRecord),
    deletedIds: [],
    maxUpdatedAt: extractMaxTimestamp(data),
    isFullSync: true,
  };
}

/** Supabase로부터 포인트 목록 불러오기 (테이블이 비어있으면 기본 5대 포인트를 Supabase에 자동 시딩) */
export async function fetchCloudSpots(): Promise<FishingSpot[]> {
  const res = await fetchCloudSpotsDelta(null);
  return res.rows;
}

/** Supabase로부터 조과 목록 불러오기 (최신 200건 제한으로 대량 Egress 방지, 테이블이 비어있으면 기본 조과 시딩) */
export async function fetchCloudLogs(): Promise<CatchLog[]> {
  const res = await fetchCloudLogsDelta(null);
  return res.rows;
}

/** 미인증(user-me 또는 세션 토큰 부재) 상태의 클라우드 쓰기 차단 가드 */
export function canWriteCloudRecord(userId?: string): { ok: boolean; reason?: 'auth_required' } {
  if (!userId || userId === 'user-me') {
    return { ok: false, reason: 'auth_required' };
  }
  const hasSessionToken =
    typeof localStorage !== 'undefined' &&
    Boolean(localStorage.getItem('exfish_user_session_token'));
  if (!hasSessionToken) {
    return { ok: false, reason: 'auth_required' };
  }
  return { ok: true };
}

/** 포인트 저장 (local 모드: 로컬 어댑터 / cdn·supabase: DB 저장 + L1 pendingOverrides 등록) */
export async function saveCloudSpot(spot: FishingSpot): Promise<boolean> {
  if (isLocalDataMode()) {
    return localUpsertSpot(spot);
  }
  const authCheck = canWriteCloudRecord(spot.user_id);
  if (!authCheck.ok) {
    console.warn('[cloudDb] Blocked unauthenticated saveCloudSpot:', authCheck.reason);
    return false;
  }
  const client = getSupabase();
  const { error } = await client.from('fishing_spots').upsert(toDbSpotRecord(spot));
  if (error) {
    console.error('Failed to save spot to Supabase:', error);
    throw error;
  }
  recordPendingOverride('fishing_spots', spot.id, 'upsert', spot);
  return true;
}

/** 포인트 삭제 (Soft Delete 우선, L1 pendingOverrides delete tombstone 등록) */
export async function deleteCloudSpot(spotId: string): Promise<boolean> {
  if (isLocalDataMode()) {
    return localDeleteSpot(spotId);
  }
  const client = getSupabase();
  const { error: softErr } = await client
    .from('fishing_spots')
    .update({ is_deleted: true })
    .eq('id', spotId);

  if (!softErr) {
    recordPendingOverride('fishing_spots', spotId, 'delete');
    return true;
  }
  if (!isMissingColumnError(softErr)) {
    console.error('Failed to soft-delete spot from Supabase:', softErr);
    throw softErr;
  }

  const { error } = await client.from('fishing_spots').delete().eq('id', spotId);
  if (error) {
    console.error('Failed to delete spot from Supabase:', error);
    throw error;
  }
  recordPendingOverride('fishing_spots', spotId, 'delete');
  return true;
}

/** 조과 기록 저장 (local 모드: 로컬 어댑터 / cdn·supabase: DB 저장 + L1 pendingOverrides 등록) */
export async function saveCloudCatchLog(log: CatchLog): Promise<boolean> {
  if (isLocalDataMode()) {
    return localUpsertLog(log);
  }
  const authCheck = canWriteCloudRecord(log.user_id);
  if (!authCheck.ok) {
    console.warn('[cloudDb] Blocked unauthenticated saveCloudCatchLog:', authCheck.reason);
    return false;
  }
  const client = getSupabase();
  const { error } = await client.from('catch_logs').upsert(toDbLogRecord(log));
  if (error) {
    console.error('Failed to save catch log to Supabase:', error);
    throw error;
  }
  recordPendingOverride('catch_logs', log.id, 'upsert', log);
  return true;
}

/** 조과 기록 삭제 (Soft Delete 우선, L1 pendingOverrides delete tombstone 등록) */
export async function deleteCloudCatchLog(logId: string): Promise<boolean> {
  if (isLocalDataMode()) {
    return localDeleteLog(logId);
  }
  const client = getSupabase();
  const { error: softErr } = await client
    .from('catch_logs')
    .update({ is_deleted: true })
    .eq('id', logId);

  if (!softErr) {
    recordPendingOverride('catch_logs', logId, 'delete');
    return true;
  }
  if (!isMissingColumnError(softErr)) {
    console.error('Failed to soft-delete catch log from Supabase:', softErr);
    throw softErr;
  }

  const { error } = await client.from('catch_logs').delete().eq('id', logId);
  if (error) {
    console.error('Failed to delete catch log from Supabase:', error);
    throw error;
  }
  return true;
}

/** 데이터 일괄 Supabase 업로드 */
export async function uploadLocalToCloud(
  spots: FishingSpot[],
  logs: CatchLog[]
): Promise<{ spotsCount: number; logsCount: number }> {
  const client = getSupabase();

  if (spots.length > 0) {
    const { error: sError } = await client.from('fishing_spots').upsert(spots.map(toDbSpotRecord));
    if (sError) throw sError;
  }
  if (logs.length > 0) {
    const { error: lError } = await client.from('catch_logs').upsert(logs.map(toDbLogRecord));
    if (lError) throw lError;
  }

  return { spotsCount: spots.length, logsCount: logs.length };
}

/** PC에서 모바일로 1초 자동 연동할 수 있는 공유 링크 생성 */
export function generateMobilePairingUrl(): string | null {
  const config = getSavedCloudConfig();
  const baseUrl = window.location.origin + window.location.pathname;
  return `${baseUrl}?sb_url=${encodeURIComponent(config.url)}&sb_key=${encodeURIComponent(config.anonKey)}`;
}

// -------------------------------------------------------------
// 포인트별 커뮤니티 현장 메모 (Spot Memos / 방명록 / 실시간 팁)
// -------------------------------------------------------------

const DEFAULT_SAMPLE_MEMOS: SpotMemo[] = [
  {
    id: 'memo-sample-1',
    spot_id: 'spot-seonjae-bridge',
    user_id: 'user-angler-kim',
    user_name: '바다사랑김조사',
    content: '간조 2시간 전부터 진입로 자갈길이 완전히 드러납니다. 갯바위 젖은 이끼가 매우 미끄러우니 펠트 갯바위화 필수입니다!',
    tag: 'SAFETY',
    created_at: new Date(Date.now() - 3600 * 1000 * 5).toISOString(),
  },
  {
    id: 'memo-sample-2',
    spot_id: 'spot-seonjae-bridge',
    user_id: 'user-angler-park',
    user_name: '인천루어맨',
    content: '다리 밑 공영주차장 주말 10시 이후 만차됩니다. 도로변 갓길은 주차단속 잦으니 안쪽 유료주차장 이용 권장드려요.',
    tag: 'PARKING',
    created_at: new Date(Date.now() - 3600 * 1000 * 24).toISOString(),
  },
  {
    id: 'memo-sample-3',
    spot_id: 'spot-yeongheung-jindu',
    user_id: 'user-angler-lee',
    user_name: '영흥도원투왕',
    content: '중들물 유속 강할 때 30호 봉돌도 굴러갑니다. 스파이크 봉돌 35호 이상 쓰시거나 물돌이 정조 타임 집중 공략 추천합니다.',
    tag: 'CONDITION',
    created_at: new Date(Date.now() - 3600 * 1000 * 12).toISOString(),
  },
];

function getLocalMemos(): SpotMemo[] {
  if (typeof window === 'undefined') return DEFAULT_SAMPLE_MEMOS;
  const raw = localStorage.getItem(STORAGE_KEY_MEMOS);
  if (!raw) {
    localStorage.setItem(STORAGE_KEY_MEMOS, JSON.stringify(DEFAULT_SAMPLE_MEMOS));
    return DEFAULT_SAMPLE_MEMOS;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return DEFAULT_SAMPLE_MEMOS;
  }
}

function saveLocalMemos(memos: SpotMemo[]): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEY_MEMOS, JSON.stringify(memos));
  }
}

const MEMO_CACHE_TTL_MS = 5 * 60 * 1000;
const memoCache = new Map<string, { expiresAt: number; data: SpotMemo[] }>();
const memoInFlight = new Map<string, Promise<SpotMemo[]>>();

/** 특정 포인트의 현장 메모 목록 조회 (5분 인메모리 TTL 캐시 및 동시 요청 병합 적용) */
export async function fetchCloudMemos(spotId: string): Promise<SpotMemo[]> {
  const now = Date.now();
  const cached = memoCache.get(spotId);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const existingPromise = memoInFlight.get(spotId);
  if (existingPromise) {
    return existingPromise;
  }

  const request = (async (): Promise<SpotMemo[]> => {
    if (isLocalDataMode()) {
      const local = getLocalMemos().filter((m) => m.spot_id === spotId);
      memoCache.set(spotId, { expiresAt: Date.now() + MEMO_CACHE_TTL_MS, data: local });
      return local;
    }

    if (getDataMode() === 'cdn') {
      const edgeRows = await fetchMasterViaEdgeProxy('spot_memos', `spot_id=${encodeURIComponent(spotId)}`);
      if (edgeRows) {
        const memos = edgeRows as SpotMemo[];
        memoCache.set(spotId, { expiresAt: Date.now() + MEMO_CACHE_TTL_MS, data: memos });
        return memos;
      }
    }

    try {
      const client = getSupabase();
      const { data, error } = await client
        .from('spot_memos')
        .select('*')
        .eq('spot_id', spotId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && data) {
        memoCache.set(spotId, { expiresAt: Date.now() + MEMO_CACHE_TTL_MS, data });
        if (data.length > 0) {
          return data;
        }
      }
    } catch {
      // Supabase 테이블이 아직 없거나 네트워크 오프라인 시 fallback
    }

    // Local fallback
    const allMemos = getLocalMemos();
    return allMemos.filter((m) => m.spot_id === spotId);
  })().finally(() => {
    memoInFlight.delete(spotId);
  });

  memoInFlight.set(spotId, request);
  return request;
}

/** 현장 메모 등록 */
export async function saveCloudMemo(memo: SpotMemo): Promise<boolean> {
  if (isLocalDataMode()) {
    const local = getLocalMemos();
    const updated = [memo, ...local.filter((m) => m.id !== memo.id)];
    saveLocalMemos(updated);
    memoCache.delete(memo.spot_id);
    return true;
  }
  // 1. Supabase 시도
  try {
    const client = getSupabase();
    const { error } = await client.from('spot_memos').upsert({
      id: memo.id,
      spot_id: memo.spot_id,
      user_id: memo.user_id,
      user_name: memo.user_name,
      content: memo.content,
      tag: memo.tag || 'GENERAL',
      created_at: memo.created_at,
    });
    if (!error) {
      // Local 및 인메모리 캐시 즉시 동기화
      const local = getLocalMemos();
      const updated = [memo, ...local.filter((m) => m.id !== memo.id)];
      saveLocalMemos(updated);
      const cached = memoCache.get(memo.spot_id);
      if (cached) {
        memoCache.set(memo.spot_id, {
          expiresAt: Date.now() + MEMO_CACHE_TTL_MS,
          data: [memo, ...cached.data.filter((m) => m.id !== memo.id)],
        });
      }
      return true;
    }
  } catch {
    // ignore
  }

  // 2. Local fallback 저장
  const local = getLocalMemos();
  const updated = [memo, ...local.filter((m) => m.id !== memo.id)];
  saveLocalMemos(updated);
  memoCache.delete(memo.spot_id);
  return true;
}

/** 현장 메모 삭제 */
export async function deleteCloudMemo(memoId: string): Promise<boolean> {
  if (!isLocalDataMode()) {
    try {
      const client = getSupabase();
      await client.from('spot_memos').delete().eq('id', memoId);
    } catch {
      // ignore
    }
  }

  const local = getLocalMemos();
  const updated = local.filter((m) => m.id !== memoId);
  saveLocalMemos(updated);
  memoCache.forEach((entry, key) => {
    if (entry.data.some((m) => m.id === memoId)) {
      memoCache.set(key, {
        expiresAt: entry.expiresAt,
        data: entry.data.filter((m) => m.id !== memoId),
      });
    }
  });
  return true;
}

// ==========================================
// 낚시점 (FishingShop) & 낚시점 누적 메모 (ShopMemo)
// ==========================================

export async function fetchCloudShopsDelta(sinceIso?: string | null): Promise<DeltaSyncResult<FishingShop>> {
  if (isHardLocalDevMode()) {
    return {
      rows: localGetShops(),
      deletedIds: [],
      maxUpdatedAt: new Date().toISOString(),
      isFullSync: true,
    };
  }

  if (getDataMode() === 'cdn') {
    const edgeShopRows = await fetchMasterViaEdgeProxy('fishing_shops');
    if (edgeShopRows) {
      const activeRecords = edgeShopRows.filter((r: any) => r.is_deleted !== true);
      return {
        rows: activeRecords.map(fromDbShopRecord),
        deletedIds: [],
        maxUpdatedAt: extractMaxTimestamp(edgeShopRows) || sinceIso || null,
        isFullSync: true,
      };
    }
  }

  const client = getSupabase();

  if (sinceIso) {
    const { data, error } = await client
      .from('fishing_shops')
      .select('*')
      .gt('updated_at', sinceIso)
      .order('updated_at', { ascending: true });

    if (!error) {
      const records = data || [];
      const activeRows: FishingShop[] = [];
      const deletedIds: string[] = [];
      for (const r of records) {
        if (r.is_deleted === true) deletedIds.push(r.id);
        else activeRows.push(fromDbShopRecord(r));
      }
      return {
        rows: activeRows,
        deletedIds,
        maxUpdatedAt: extractMaxTimestamp(records) || sinceIso,
        isFullSync: false,
      };
    }

    if (isMissingTableError(error)) {
      return { rows: [], deletedIds: [], maxUpdatedAt: null, isFullSync: true };
    }
    if (!isMissingColumnError(error)) {
      throw error;
    }
  }

  const edgeShopRows = await fetchMasterViaEdgeProxy('fishing_shops');
  if (edgeShopRows) {
    const activeRecords = edgeShopRows.filter((r: any) => r.is_deleted !== true);
    return {
      rows: activeRecords.map(fromDbShopRecord),
      deletedIds: [],
      maxUpdatedAt: extractMaxTimestamp(edgeShopRows),
      isFullSync: true,
    };
  }

  const { data, error } = await client
    .from('fishing_shops')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      console.warn('[Sync:shops] fishing_shops table not migrated yet; returning empty list');
      return { rows: [], deletedIds: [], maxUpdatedAt: null, isFullSync: true };
    }
    throw error;
  }

  const activeRecords = (data || []).filter((r: any) => r.is_deleted !== true);
  return {
    rows: activeRecords.map(fromDbShopRecord),
    deletedIds: [],
    maxUpdatedAt: extractMaxTimestamp(data || []),
    isFullSync: true,
  };
}

function getAdminShopsApiUrl(): string {
  return `${getApiBaseUrl()}/api/admin/shops`;
}

export async function saveCloudShop(shop: FishingShop): Promise<FishingShop> {
  if (isLocalDataMode()) {
    return shop;
  }
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('exfish_google_access_token') : null;

  if (token) {
    try {
      const res = await fetch(getAdminShopsApiUrl(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(shop),
      });

      if (res.ok) {
        const saved = await res.json();
        const row = Array.isArray(saved) ? saved[0] : saved;
        return row ? fromDbShopRecord(row) : shop;
      }

      const errText = await res.text().catch(() => '');
      // 서버에 SUPABASE_SERVICE_ROLE_KEY가 미설정된 경우 직접 Supabase REST(anon + RLS)로 폴백
      if (res.status !== 500 || !errText.includes('SUPABASE_SERVICE_ROLE_KEY')) {
        throw new Error(errText || `낚시점 저장 실패 (HTTP ${res.status})`);
      }
    } catch (err: any) {
      if (!String(err?.message || '').includes('Failed to fetch')) {
        throw err;
      }
    }
  }

  const client = getSupabase();
  const payload = {
    id: shop.id,
    user_id: shop.user_id,
    author_name: shop.author_name || '관리자',
    is_public: shop.is_public !== false,
    name: shop.name,
    lat: shop.lat,
    lng: shop.lng,
    navi_name: shop.navi_name ?? null,
    navi_url: shop.navi_url ?? null,
    kakao_place_id: shop.kakao_place_id ?? null,
    has_restroom: Boolean(shop.has_restroom),
    has_store: Boolean(shop.has_store),
    is_deleted: false,
    created_at: shop.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await client
    .from('fishing_shops')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      throw new Error('Supabase에 fishing_shops 테이블이 아직 생성되지 않았습니다. 마이그레이션 SQL을 실행해 주세요.');
    }
    throw error;
  }

  return data ? fromDbShopRecord(data) : shop;
}

export async function deleteCloudShop(shopId: string): Promise<void> {
  if (isLocalDataMode()) {
    return;
  }
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('exfish_google_access_token') : null;

  if (token) {
    try {
      const res = await fetch(`${getAdminShopsApiUrl()}?id=${encodeURIComponent(shopId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (res.ok) return;

      const errText = await res.text().catch(() => '');
      if (res.status !== 500 || !errText.includes('SUPABASE_SERVICE_ROLE_KEY')) {
        throw new Error(errText || `낚시점 삭제 실패 (HTTP ${res.status})`);
      }
    } catch (err: any) {
      if (!String(err?.message || '').includes('Failed to fetch')) {
        throw err;
      }
    }
  }

  const client = getSupabase();
  const { error } = await client
    .from('fishing_shops')
    .update({ is_deleted: true, updated_at: new Date().toISOString() })
    .eq('id', shopId);

  if (error) {
    throw error;
  }
}

const shopMemoCache = new Map<string, { expiresAt: number; data: ShopMemo[] }>();
const shopMemoInFlight = new Map<string, Promise<ShopMemo[]>>();

function getLocalShopMemos(): ShopMemo[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SHOP_MEMOS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalShopMemos(memos: ShopMemo[]) {
  try {
    localStorage.setItem(STORAGE_KEY_SHOP_MEMOS, JSON.stringify(memos));
  } catch {
    // ignore
  }
}

export async function fetchShopMemos(shopId: string): Promise<ShopMemo[]> {
  if (isLocalDataMode()) {
    return getLocalShopMemos().filter((m) => m.shop_id === shopId);
  }
  const now = Date.now();
  const cached = shopMemoCache.get(shopId);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const pending = shopMemoInFlight.get(shopId);
  if (pending) return pending;

  const task = (async () => {
    try {
      const client = getSupabase();
      const { data, error } = await client
        .from('shop_memos')
        .select('*')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data)) {
        const list = data as ShopMemo[];
        shopMemoCache.set(shopId, { expiresAt: Date.now() + MEMO_CACHE_TTL_MS, data: list });
        return list;
      }
    } catch {
      // ignore -> local fallback
    }
    const localList = getLocalShopMemos().filter((m) => m.shop_id === shopId);
    shopMemoCache.set(shopId, { expiresAt: Date.now() + 60_000, data: localList });
    return localList;
  })();

  shopMemoInFlight.set(shopId, task);
  try {
    return await task;
  } finally {
    shopMemoInFlight.delete(shopId);
  }
}

export async function saveShopMemo(memo: ShopMemo): Promise<boolean> {
  if (isLocalDataMode()) {
    const local = getLocalShopMemos();
    saveLocalShopMemos([memo, ...local.filter((m) => m.id !== memo.id)]);
    shopMemoCache.delete(memo.shop_id);
    return true;
  }
  try {
    const client = getSupabase();
    const { error } = await client.from('shop_memos').insert({
      id: memo.id,
      shop_id: memo.shop_id,
      user_id: memo.user_id,
      user_name: memo.user_name,
      content: memo.content,
      tag: memo.tag || 'GENERAL',
      created_at: memo.created_at,
    });
    if (!error) {
      const cached = shopMemoCache.get(memo.shop_id);
      if (cached) {
        shopMemoCache.set(memo.shop_id, {
          expiresAt: Date.now() + MEMO_CACHE_TTL_MS,
          data: [memo, ...cached.data.filter((m) => m.id !== memo.id)],
        });
      }
      return true;
    }
  } catch {
    // ignore -> local fallback
  }

  const local = getLocalShopMemos();
  saveLocalShopMemos([memo, ...local.filter((m) => m.id !== memo.id)]);
  shopMemoCache.delete(memo.shop_id);
  return true;
}

export async function deleteShopMemo(memoId: string): Promise<boolean> {
  if (!isLocalDataMode()) {
    try {
      const client = getSupabase();
      await client.from('shop_memos').delete().eq('id', memoId);
    } catch {
      // ignore
    }
  }

  const local = getLocalShopMemos();
  saveLocalShopMemos(local.filter((m) => m.id !== memoId));
  shopMemoCache.forEach((entry, key) => {
    if (entry.data.some((m) => m.id === memoId)) {
      shopMemoCache.set(key, {
        expiresAt: entry.expiresAt,
        data: entry.data.filter((m) => m.id !== memoId),
      });
    }
  });
  return true;
}
