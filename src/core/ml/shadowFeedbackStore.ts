/**
 * 현장 검증용 로컬 Shadow 피드백 저장소 (localStorage 기반)
 * - 결정론 점수 vs ML 보정 점수 중 실제 현장 체감에 더 가까웠던 쪽을 1탭으로 누적 기록
 * - 외부 서버 전송 없이 기기 로컬에만 최대 200건 보관
 */

export type ShadowVote = 'det' | 'ml' | 'unsure';

export interface ShadowFeedbackRecord {
  id: string;
  spotId: string;
  detScore: number;
  mlScore: number;
  vote: ShadowVote;
  eventTag?: string;
  timestamp: number;
}

export interface ShadowFeedbackSummary {
  total: number;
  detWins: number;
  mlWins: number;
  unsure: number;
  decisive: number;
  mlWinRatePct: number | null;
}

export interface RecordShadowFeedbackInput {
  spotId: string;
  detScore: number;
  mlScore: number;
  vote: ShadowVote;
  eventTag?: string;
  timestamp?: number;
}

export const SHADOW_FEEDBACK_STORAGE_KEY = 'exfish_ml_shadow_feedback_v1';
const MAX_FEEDBACK_RECORDS = 200;

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function isValidRecord(value: unknown): value is ShadowFeedbackRecord {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.spotId === 'string' &&
    typeof v.detScore === 'number' &&
    Number.isFinite(v.detScore) &&
    typeof v.mlScore === 'number' &&
    Number.isFinite(v.mlScore) &&
    (v.vote === 'det' || v.vote === 'ml' || v.vote === 'unsure') &&
    typeof v.timestamp === 'number' &&
    Number.isFinite(v.timestamp)
  );
}

export function loadShadowFeedback(): ShadowFeedbackRecord[] {
  const storage = getSafeLocalStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(SHADOW_FEEDBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidRecord);
  } catch {
    return [];
  }
}

export function recordShadowFeedback(input: RecordShadowFeedbackInput): ShadowFeedbackRecord {
  const ts = typeof input.timestamp === 'number' && Number.isFinite(input.timestamp)
    ? input.timestamp
    : Date.now();
  const entry: ShadowFeedbackRecord = {
    id: `sf_${ts}_${Math.random().toString(36).slice(2, 7)}`,
    spotId: input.spotId,
    detScore: Math.round(input.detScore),
    mlScore: Math.round(input.mlScore),
    vote: input.vote,
    ...(input.eventTag ? { eventTag: input.eventTag } : {}),
    timestamp: ts,
  };

  const existing = loadShadowFeedback();
  const next = [entry, ...existing].slice(0, MAX_FEEDBACK_RECORDS);

  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      storage.setItem(SHADOW_FEEDBACK_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // quota exceeded or restricted storage — keep silent fallback
    }
  }
  return entry;
}

export function summarizeShadowFeedback(spotId?: string): ShadowFeedbackSummary {
  const records = loadShadowFeedback();
  const filtered = spotId ? records.filter((r) => r.spotId === spotId) : records;
  let detWins = 0;
  let mlWins = 0;
  let unsure = 0;

  for (const r of filtered) {
    if (r.vote === 'det') detWins += 1;
    else if (r.vote === 'ml') mlWins += 1;
    else unsure += 1;
  }

  const decisive = detWins + mlWins;
  const mlWinRatePct = decisive > 0 ? Math.round((mlWins / decisive) * 100) : null;

  return {
    total: filtered.length,
    detWins,
    mlWins,
    unsure,
    decisive,
    mlWinRatePct,
  };
}

export function clearShadowFeedback(): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(SHADOW_FEEDBACK_STORAGE_KEY);
  } catch {
    // ignore
  }
}
