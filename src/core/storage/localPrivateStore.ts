import type { CatchLog, FishingSpot, SpotMemo } from '../../types';

export const LOCAL_PRIVATE_STORE_KEY = 'exfish_private_store_v1';
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024; // 10MB

export interface LocalPrivateStoreData {
  version: 1;
  spots: FishingSpot[];
  logs: CatchLog[];
  memos: SpotMemo[];
}

export interface ExFishBackupPayload extends LocalPrivateStoreData {
  exportedAt: string;
}

export interface BackupImportSummary {
  spotsMerged: number;
  logsMerged: number;
  memosMerged: number;
}

let writeQueue: Promise<void> = Promise.resolve();

function enqueueWrite<T>(task: () => T): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function emptyStore(): LocalPrivateStoreData {
  return { version: 1, spots: [], logs: [], memos: [] };
}

export function readLocalPrivateStore(): LocalPrivateStoreData {
  if (typeof localStorage === 'undefined') return emptyStore();
  try {
    const raw = localStorage.getItem(LOCAL_PRIVATE_STORE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<LocalPrivateStoreData>;
    return {
      version: 1,
      spots: Array.isArray(parsed.spots) ? parsed.spots : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      memos: Array.isArray(parsed.memos) ? parsed.memos : [],
    };
  } catch {
    return emptyStore();
  }
}

function writeLocalPrivateStore(data: LocalPrivateStoreData): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(LOCAL_PRIVATE_STORE_KEY, JSON.stringify(data));
}

export function resetLocalPrivateStoreForTest(): void {
  writeQueue = Promise.resolve();
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(LOCAL_PRIVATE_STORE_KEY);
    } catch {
      // ignore
    }
  }
}

function getRecordTimestampMs(rec: { updated_at?: string; created_at?: string }): number {
  const ts = rec.updated_at || rec.created_at;
  if (!ts) return 0;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? ms : 0;
}

function mergeByUuidLww<T extends { id: string; updated_at?: string; created_at?: string }>(
  existing: T[],
  incoming: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of existing) {
    if (item && typeof item.id === 'string') {
      map.set(item.id, item);
    }
  }
  for (const item of incoming) {
    if (!item || typeof item.id !== 'string') continue;
    const prev = map.get(item.id);
    if (!prev || getRecordTimestampMs(item) >= getRecordTimestampMs(prev)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

export function upsertLocalPrivateSpot(spot: FishingSpot): Promise<FishingSpot> {
  return enqueueWrite(() => {
    const nowIso = new Date().toISOString();
    const normalized: FishingSpot = {
      ...spot,
      is_public: spot.is_public ?? false,
      is_deleted: spot.is_deleted ?? false,
      updated_at: spot.updated_at || nowIso,
      created_at: spot.created_at || nowIso,
    };
    const store = readLocalPrivateStore();
    store.spots = mergeByUuidLww(store.spots, [normalized]);
    writeLocalPrivateStore(store);
    return normalized;
  });
}

export function deleteLocalPrivateSpot(spotId: string): Promise<boolean> {
  return enqueueWrite(() => {
    const store = readLocalPrivateStore();
    const nowIso = new Date().toISOString();
    const idx = store.spots.findIndex((s) => s.id === spotId);
    if (idx === -1) return false;
    store.spots[idx] = {
      ...store.spots[idx],
      is_deleted: true,
      updated_at: nowIso,
    };
    writeLocalPrivateStore(store);
    return true;
  });
}

export function upsertLocalPrivateLog(log: CatchLog): Promise<CatchLog> {
  return enqueueWrite(() => {
    const nowIso = new Date().toISOString();
    const normalized: CatchLog = {
      ...log,
      is_public: log.is_public ?? false,
      is_deleted: log.is_deleted ?? false,
      updated_at: log.updated_at || nowIso,
      created_at: log.created_at || nowIso,
    };
    const store = readLocalPrivateStore();
    store.logs = mergeByUuidLww(store.logs, [normalized]);
    writeLocalPrivateStore(store);
    return normalized;
  });
}

export function deleteLocalPrivateLog(logId: string): Promise<boolean> {
  return enqueueWrite(() => {
    const store = readLocalPrivateStore();
    const nowIso = new Date().toISOString();
    const idx = store.logs.findIndex((l) => l.id === logId);
    if (idx === -1) return false;
    store.logs[idx] = {
      ...store.logs[idx],
      is_deleted: true,
      updated_at: nowIso,
    };
    writeLocalPrivateStore(store);
    return true;
  });
}

export function exportExFishBackup(): string {
  const store = readLocalPrivateStore();
  const payload: ExFishBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    spots: store.spots,
    logs: store.logs,
    memos: store.memos,
  };
  return JSON.stringify(payload);
}

export function importExFishBackup(rawJson: string): Promise<BackupImportSummary> {
  if (typeof rawJson !== 'string') {
    return Promise.reject(new Error('Invalid backup payload'));
  }
  const byteSize = typeof Blob !== 'undefined'
    ? new Blob([rawJson]).size
    : Buffer.byteLength(rawJson, 'utf8');
  if (byteSize > MAX_BACKUP_BYTES) {
    return Promise.reject(new Error('Backup file exceeds 10MB limit'));
  }

  let parsed: Partial<ExFishBackupPayload>;
  try {
    parsed = JSON.parse(rawJson) as Partial<ExFishBackupPayload>;
  } catch {
    return Promise.reject(new Error('Malformed .exfish JSON backup'));
  }

  if (parsed.version !== 1 || !Array.isArray(parsed.spots) || !Array.isArray(parsed.logs)) {
    return Promise.reject(new Error('Unsupported .exfish backup schema'));
  }

  const incomingSpots = parsed.spots as FishingSpot[];
  const incomingLogs = parsed.logs as CatchLog[];
  const incomingMemos = Array.isArray(parsed.memos) ? (parsed.memos as SpotMemo[]) : [];

  return enqueueWrite(() => {
    const store = readLocalPrivateStore();
    store.spots = mergeByUuidLww(store.spots, incomingSpots);
    store.logs = mergeByUuidLww(store.logs, incomingLogs);
    store.memos = mergeByUuidLww(store.memos, incomingMemos);
    writeLocalPrivateStore(store);
    return {
      spotsMerged: store.spots.length,
      logsMerged: store.logs.length,
      memosMerged: store.memos.length,
    };
  });
}
