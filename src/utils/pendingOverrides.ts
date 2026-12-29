// Edge CDN 캐시 지연(s-maxage + SWR) 동안 본인 쓰기/삭제 결과를 즉시 반영하는 L1 로컬 오버라이드 저장소

export const STORAGE_KEY_PENDING_OVERRIDES = 'exfish_pending_overrides_v1';
const PENDING_OVERRIDE_TTL_MS = 30 * 60 * 1000; // 30분 TTL (Edge CDN s-maxage=300 + SWR=600초 상회)

export interface PendingOverrideEntry<T = any> {
  op: 'upsert' | 'delete';
  data?: T;
  expiresAt: number;
}

export type PendingOverridesStore = Record<string, Record<string, PendingOverrideEntry>>;

export function loadPendingOverrides(): PendingOverridesStore {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PENDING_OVERRIDES);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PendingOverridesStore;
    const now = Date.now();
    let pruned = false;
    for (const table of Object.keys(parsed)) {
      for (const id of Object.keys(parsed[table] || {})) {
        if (!parsed[table][id] || parsed[table][id].expiresAt <= now) {
          delete parsed[table][id];
          pruned = true;
        }
      }
    }
    if (pruned) localStorage.setItem(STORAGE_KEY_PENDING_OVERRIDES, JSON.stringify(parsed));
    return parsed;
  } catch {
    return {};
  }
}

export function recordPendingOverride<T>(table: string, id: string, op: 'upsert' | 'delete', data?: T): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const store = loadPendingOverrides();
    if (!store[table]) store[table] = {};
    store[table][id] = { op, data, expiresAt: Date.now() + PENDING_OVERRIDE_TTL_MS };
    localStorage.setItem(STORAGE_KEY_PENDING_OVERRIDES, JSON.stringify(store));
  } catch {}
}

export function applyPendingOverrides<T extends { id: string }>(table: string, rows: T[]): T[] {
  const store = loadPendingOverrides();
  const tableOverrides = store[table];
  if (!tableOverrides || Object.keys(tableOverrides).length === 0) return rows;

  const map = new Map<string, T>();
  for (const r of rows) map.set(r.id, r);
  for (const [id, entry] of Object.entries(tableOverrides)) {
    if (entry.op === 'delete') {
      map.delete(id);
    } else if (entry.op === 'upsert' && entry.data) {
      map.set(id, entry.data as T);
    }
  }
  return Array.from(map.values());
}

/** 로그아웃 또는 계정 전환 시 비공개 캐시 및 pendingOverrides 즉시 폐기 */
export function clearPrivateLocalCaches(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY_PENDING_OVERRIDES);
    localStorage.removeItem('exfish_user_session_token');
  } catch {}
}
