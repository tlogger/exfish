import type { DepthCalibrationRecord, DepthCalibrationSample } from '../types';
import { simulateSink3D, type SinkSimInput } from './physicsEngine';

export const MIN_CALIB_FALL_SEC = 1.5;
export const MAX_CALIB_FALL_SEC = 90.0;
export const MIN_CALIB_DEPTH_M = 0.5;
export const MAX_CALIB_DEPTH_M = 40.0;
export const CALIB_OUTLIER_RATIO = 0.4; // ±40% vs existing median (sampleCount >= 2)

export interface SolveDepthResult {
  ok: boolean;
  depthM?: number;
  iterations?: number;
  reason?: 'out_of_range' | 'not_reached';
}

/**
 * Countdown Depth Calibrator: 착수→착저 시간(fallTimeSec)으로부터 RK4 이분법 역산으로 현장 수심(m)을 추정합니다.
 * - 물리 유효 범위: 1.5s <= fallTimeSec <= 90s, [0.5m, 40.0m], 최대 9회 반복(0.2m 수렴)
 * - 바닥 미도달(reached === false) 시 오염 방지를 위해 거부
 */
export function solveDepthFromFallTime(
  fallTimeSec: number,
  sinkInputBase: Omit<SinkSimInput, 'depthM'>
): SolveDepthResult {
  if (!Number.isFinite(fallTimeSec) || fallTimeSec < MIN_CALIB_FALL_SEC || fallTimeSec > MAX_CALIB_FALL_SEC) {
    return { ok: false, reason: 'out_of_range' };
  }

  let lo = MIN_CALIB_DEPTH_M;
  let hi = MAX_CALIB_DEPTH_M;
  let bestDepth = lo;
  let iterations = 0;

  for (let i = 0; i < 9; i++) {
    iterations++;
    const mid = (lo + hi) * 0.5;
    const sim = simulateSink3D({ ...sinkInputBase, depthM: mid });
    bestDepth = mid;

    if (!sim.reached) {
      // 이 수심에서는 바닥 미도달 -> 더 얕은 구간 탐색
      hi = mid;
      continue;
    }

    if (Math.abs(sim.bottomTime - fallTimeSec) <= 0.15 || hi - lo <= 0.2) {
      break;
    }

    if (sim.bottomTime < fallTimeSec) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const finalCheck = simulateSink3D({ ...sinkInputBase, depthM: bestDepth });
  if (
    !finalCheck.reached ||
    Math.abs(finalCheck.bottomTime - fallTimeSec) > Math.max(1.5, fallTimeSec * 0.25)
  ) {
    return { ok: false, reason: 'not_reached', iterations };
  }

  return {
    ok: true,
    depthM: Math.round(bestDepth * 10) / 10,
    iterations,
  };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

export interface RecordCalibrationResult {
  ok: boolean;
  record?: DepthCalibrationRecord;
  reason?: 'invalid_depth' | 'outlier_rejected';
}

/**
 * 누적 수심 보정 샘플 기록 (기존 prior 대비 강제 거절 없음; sampleCount >= 2부터 누적 중앙값 대비 ±40% 이상치만 거부)
 */
export function recordDepthCalibrationSample(
  existing: DepthCalibrationRecord | undefined,
  measuredDepthM: number,
  currentTideM: number,
  nowIso: string = new Date().toISOString()
): RecordCalibrationResult {
  if (!Number.isFinite(measuredDepthM) || measuredDepthM < MIN_CALIB_DEPTH_M || measuredDepthM > MAX_CALIB_DEPTH_M) {
    return { ok: false, reason: 'invalid_depth' };
  }

  const refTideM = existing ? existing.refTideM : currentTideM;
  // 기준 조위(refTideM) 시점으로 환산된 수심으로 정규화하여 조석 변화와 무관하게 중앙값 산출
  const normalizedDepthAtRef = measuredDepthM - (currentTideM - refTideM);

  if (existing && existing.sampleCount >= 2) {
    const relDiff = Math.abs(normalizedDepthAtRef - existing.depthM) / Math.max(0.5, existing.depthM);
    if (relDiff > CALIB_OUTLIER_RATIO) {
      return { ok: false, reason: 'outlier_rejected' };
    }
  }

  const newSample: DepthCalibrationSample = {
    depthM: Math.round(measuredDepthM * 10) / 10,
    refTideM: Math.round(currentTideM * 100) / 100,
    measuredAt: nowIso,
  };

  const samples = [...(existing?.samples ?? []), newSample].slice(-12);
  const normalizedSeries = samples.map((s) => s.depthM - (s.refTideM - refTideM));
  const med = median(normalizedSeries);
  const mean = normalizedSeries.reduce((a, b) => a + b, 0) / normalizedSeries.length;
  const variance =
    normalizedSeries.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / normalizedSeries.length;

  return {
    ok: true,
    record: {
      depthM: Math.round(Math.max(MIN_CALIB_DEPTH_M, med) * 10) / 10,
      refTideM: Math.round(refTideM * 100) / 100,
      samples,
      sampleCount: samples.length,
      sigmaM: Math.round(Math.max(0.5, Math.sqrt(variance)) * 10) / 10,
      updatedAt: nowIso,
    },
  };
}

/**
 * 상대 조위차 보정: D(t) = D_solved + (h(t) - h(t_0))
 */
export function resolveCalibratedDepthAtTide(
  record: DepthCalibrationRecord,
  currentTideM: number
): number {
  const adjusted = record.depthM + (currentTideM - record.refTideM);
  return Math.round(Math.max(0.2, adjusted) * 10) / 10;
}
