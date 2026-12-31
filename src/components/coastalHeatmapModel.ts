/**
 * 해안선 밀착 시계열 히트맵 고속 채점 · 컬러 램프 · 요인 다국어화 모델
 * - 100개 연안 셀 시간 슬라이더(+0h~+24h) 재추론 예산 < 20ms 준수를 위해
 *   어종 선택 및 환경 기준 점수는 타임스텝당 1회만 계산하고, 셀별 지형/물길/탁수만 벡터 교체합니다.
 */
import type { UiLocale } from '../core/config/countryManifest';
import { extractSpeciesFeatureVector } from '../core/ml/featureExtractor';
import { predictRawFromBundle } from '../core/ml/mlInference';
import { selectActiveSpeciesForPoint } from '../core/ml/speciesSelector';
import type {
  ExFishMlBundle,
  MlColdWaterContext,
  MlFactorContribution,
} from '../core/ml/types';
import { aggregateSpeciesBiteScore } from '../utils/biteScore';
import { calculateEnvironmentScore, calculateFishingCondition } from '../utils/fishingCondition';
import { haversineDistanceMeters } from '../utils/zoneSpatial';
import type { FishingSpot, MarineData, TideDayInfo, WeatherData } from '../types';
import type { CoastalEvaluatedCell } from '../workers/coastalHeatmapCore';

export interface ScoredCoastalCell extends CoastalEvaluatedCell {
  detBiteScore: number;
  mlBiteScore: number;
  mlConditionScore: number;
  hitProbPct: number;
  topSpeciesName: string;
  topSpeciesScore: number;
  speciesBreakdown: Array<{ name: string; score: number; detScore: number }>;
  topFactors: MlFactorContribution[];
  isFallback: boolean;
}

export interface ScoreCoastalCellsInput {
  bundle: ExFishMlBundle | null;
  cells: CoastalEvaluatedCell[];
  spot: FishingSpot;
  weather: WeatherData & { pop?: number };
  marine: MarineData;
  tide: TideDayInfo;
  targetDate?: Date;
  favoriteSpecies?: string[];
  coldWater?: MlColdWaterContext;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-Math.min(x, 30));
    return 1 / (1 + z);
  }
  const z = Math.exp(Math.max(x, -30));
  return z / (1 + z);
}

/** 점수(0~100) → 연속 히트맵 RGBA 그라데이션 */
export function scoreToHeatmapRgba(score: number, alpha = 0.62): string {
  const s = clamp(score, 0, 100);
  if (s < 35) {
    return `rgba(56, 114, 158, ${(alpha * 0.45).toFixed(2)})`; // 저조: 청회
  }
  if (s < 55) {
    const t = (s - 35) / 20;
    const r = Math.round(56 + (16 - 56) * t);
    const g = Math.round(114 + (185 - 114) * t);
    const b = Math.round(158 + (129 - 158) * t);
    return `rgba(${r}, ${g}, ${b}, ${(alpha * 0.72).toFixed(2)})`; // 보통: 청록→에메랄드
  }
  if (s < 75) {
    const t = (s - 55) / 20;
    const r = Math.round(16 + (245 - 16) * t);
    const g = Math.round(185 + (158 - 185) * t);
    const b = Math.round(129 + (11 - 129) * t);
    return `rgba(${r}, ${g}, ${b}, ${(alpha * 0.90).toFixed(2)})`; // 우수: 에메랄드→앰버
  }
  const t = (s - 75) / 25;
  const r = Math.round(245 + (239 - 245) * t);
  const g = Math.round(158 + (68 - 158) * t);
  const b = Math.round(11 + (68 - 11) * t);
  return `rgba(${r}, ${g}, ${b}, ${Math.min(0.95, alpha).toFixed(2)})`; // 피크: 앰버→레드-골드
}

/** 3개국어 ML 보정 요인 라벨 (ko / ja / en) */
export function localizeMlFactorLabel(
  factor: MlFactorContribution,
  locale: UiLocale
): string {
  if (locale === 'ko') return factor.label;
  const jaMap: Record<MlFactorContribution['code'], string> = {
    COLD_WATER_SHOCK: '東海岸 冷水帯の熱ショック注意',
    STORM_CORE_SUPPRESSION: '台風・急激な低気圧による低活性',
    FLOOD_WASHOUT: '洪水級の淡水流入・濁り悪化',
    HEATWAVE_HYPOXIA: '高水温・港内停滞による貧酸素注意',
    WINTER_COLD_SNAP: '冬期寒波による浅場水温急低下',
    SURF_TURBULENCE: '長周期うねり・浅場攪拌',
    HARBOR_STAGNATION: '港内停滞で潮通し低下',
    WATER_EXCHANGE_BOOST: '外海本流の潮通し良好',
    FRESHWATER_PLUME: '河口淡水・濁り流入で不利',
    BRACKISH_EDGE_BONUS: '河口汽水域のベイト効果',
    BAROMETRIC_DROP: '気圧低下の捕食活性相乗効果',
    REEF_STRUCTURE: 'シモリ・岩礁ストラクチャー優位',
    TEMP_STRESS_LOCK: '生存限界水温ガード発動',
    TIME_INACTIVE_LOCK: '非活性時間帯ガード発動',
    SAFETY_CAP: '悪天候・高波の安全上限キャップ',
  };
  const enMap: Record<MlFactorContribution['code'], string> = {
    COLD_WATER_SHOCK: 'East Sea upwelling cold-water shock',
    STORM_CORE_SUPPRESSION: 'Storm/typhoon core suppression',
    FLOOD_WASHOUT: 'Extreme flood freshwater washout',
    HEATWAVE_HYPOXIA: 'Heatwave inner-harbor hypoxia risk',
    WINTER_COLD_SNAP: 'Winter cold-snap shallow drop',
    SURF_TURBULENCE: 'Long-period swell surf turbulence',
    HARBOR_STAGNATION: 'Inner-harbor stagnation',
    WATER_EXCHANGE_BOOST: 'Strong open-water exchange',
    FRESHWATER_PLUME: 'Freshwater runoff turbidity',
    BRACKISH_EDGE_BONUS: 'Brackish plume edge bait boost',
    BAROMETRIC_DROP: 'Pre-frontal pressure drop synergy',
    REEF_STRUCTURE: 'Submerged reef structure bonus',
    TEMP_STRESS_LOCK: 'Thermal survival limit guard',
    TIME_INACTIVE_LOCK: 'Inactive time-window guard',
    SAFETY_CAP: 'Hazard weather safety cap',
  };
  return (locale === 'ja' ? jaMap[factor.code] : enMap[factor.code]) ?? factor.label;
}

function applySafetyCapFast(envScore: number, biteScore: number): number {
  const raw = Math.round(0.5 * envScore + 0.5 * biteScore);
  let cap = 100;
  if (envScore <= 35) cap = envScore + 10;
  else if (envScore < 50) {
    const t = (envScore - 35) / 15;
    cap = Math.round(45 + 30 * t * t * (3 - 2 * t));
  }
  return Math.min(raw, cap);
}

/**
 * 100셀 이상을 < 20ms에 채점하기 위해 타임스텝당 1회 베이스 피처 템플릿을 추출하고
 * 셀별 지형·물길·수심·하구 플룸 슬롯만 교체해 추론합니다.
 */
export function scoreCoastalCellsAtTimestep(
  input: ScoreCoastalCellsInput
): ScoredCoastalCell[] {
  const { bundle, cells, spot, weather, marine, tide, targetDate, favoriteSpecies, coldWater } = input;
  if (cells.length === 0) return [];

  const isFallback = bundle === null;
  const selectedSpecies = selectActiveSpeciesForPoint({
    spot,
    sst: marine.seaSurfaceTemp,
    targetDate,
    depthM: cells[0].depthM,
    favoriteSpecies,
    maxActiveSpecies: 5,
  });

  const env = calculateEnvironmentScore(spot, weather, marine);
  const envScore = Math.max(0, Math.min(100, Math.round(env.totalScore)));
  // Ensure fishingCondition module remains consistent reference
  void calculateFishingCondition;

  const baseTemplates = selectedSpecies.map((name) => ({
    name,
    ext: extractSpeciesFeatureVector(name, {
      spot,
      weather,
      marine,
      tide,
      targetDate,
      favoriteSpecies,
      coldWater,
    }),
  }));

  // Canonical indices for dynamic per-cell hydro/estuary/terrain slots
  const IDX_OPEN_1000 = 25;
  const IDX_HARBOR = 26;
  const IDX_EXCHANGE = 27;
  const IDX_EFF_CUR = 28;
  const IDX_PLUME = 29;
  const IDX_DISCHARGE_RATIO = 30;
  const IDX_DEPTH = 31;

  const scored: ScoredCoastalCell[] = new Array(cells.length);
  const vecBuf = new Float64Array(45);

  for (let cIdx = 0; cIdx < cells.length; cIdx++) {
    const cell = cells[cIdx];
    const detScores: number[] = new Array(baseTemplates.length);
    const mlScores: number[] = new Array(baseTemplates.length);
    const speciesBreakdown: ScoredCoastalCell['speciesBreakdown'] = new Array(baseTemplates.length);
    let topSpName = baseTemplates[0]?.name ?? '대상어';
    let topSpScore = -1;
    let topHitProb = 0.01;

    for (let sIdx = 0; sIdx < baseTemplates.length; sIdx++) {
      const { name, ext } = baseTemplates[sIdx];
      detScores[sIdx] = ext.detSpeciesScore;

      if (!bundle) {
        mlScores[sIdx] = ext.detSpeciesScore;
        speciesBreakdown[sIdx] = { name, score: ext.detSpeciesScore, detScore: ext.detSpeciesScore };
        if (ext.detSpeciesScore > topSpScore) {
          topSpScore = ext.detSpeciesScore;
          topSpName = name;
          topHitProb = sigmoid((ext.detSpeciesScore - 54) / 14.5);
        }
        continue;
      }

      // Copy template vector and overwrite cell-specific hydro/plume/depth slots
      const baseF = ext.features;
      for (let k = 0; k < 45; k++) vecBuf[k] = baseF[k];
      vecBuf[IDX_OPEN_1000] = clamp(1 - 0.65 * cell.harborConstrictionIdx, 0.05, 1);
      vecBuf[IDX_HARBOR] = clamp(cell.harborConstrictionIdx, 0, 1);
      vecBuf[IDX_EXCHANGE] = clamp(cell.waterExchangeIdx, 0, 1);
      vecBuf[IDX_EFF_CUR] = Math.max(0, cell.effectiveLocalCurrentMs);
      vecBuf[IDX_PLUME] = clamp(cell.freshwaterPlumeIdx, 0, 1);
      vecBuf[IDX_DISCHARGE_RATIO] = Math.max(0, cell.dischargeAnomalyRatio);
      vecBuf[IDX_DEPTH] = Math.max(0.5, cell.depthM);

      const raw = predictRawFromBundle(bundle, vecBuf, ext.region);
      let spScore = clamp(Math.round(ext.detSpeciesScore + raw.deltaBiteRaw), 0, 100);
      let hp = raw.hitProb;

      if (ext.coldWater.isColdWaterShock) {
        spScore = Math.min(spScore, Math.max(12, Math.round(ext.detSpeciesScore * ext.coldWater.bitePenaltyMultiplier)));
        hp *= ext.coldWater.bitePenaltyMultiplier;
      }
      if (ext.isStrictlyInactive) {
        spScore = Math.min(spScore, 15);
        hp = Math.min(hp, 0.12);
      }
      if (ext.isTempStress) {
        spScore = Math.min(spScore, 10);
        hp = Math.min(hp, 0.08);
      }

      mlScores[sIdx] = spScore;
      speciesBreakdown[sIdx] = { name, score: spScore, detScore: ext.detSpeciesScore };
      if (spScore > topSpScore) {
        topSpScore = spScore;
        topSpName = name;
        topHitProb = hp;
      }
    }

    detScores.sort((a, b) => b - a);
    mlScores.sort((a, b) => b - a);
    const detBiteScore = aggregateSpeciesBiteScore(detScores);
    const mlBiteScore = isFallback ? detBiteScore : aggregateSpeciesBiteScore(mlScores);
    const mlConditionScore = applySafetyCapFast(envScore, mlBiteScore);

    const factors: MlFactorContribution[] = [];
    const baseExt0 = baseTemplates[0]?.ext;
    if (baseExt0?.coldWater.isColdWaterShock) {
      factors.push({
        code: 'COLD_WATER_SHOCK',
        direction: 'down',
        impact: 28,
        label: baseExt0.coldWater.reason ?? '동해 냉수대 열충격 저활성',
      });
    }
    if (cell.harborConstrictionIdx >= 0.55 && cell.waterExchangeIdx <= 0.35) {
      factors.push({
        code: 'HARBOR_STAGNATION',
        direction: 'down',
        impact: 20,
        label: '내항 정체로 물길 소통 저하',
      });
    } else if (cell.waterExchangeIdx >= 0.72) {
      factors.push({
        code: 'WATER_EXCHANGE_BOOST',
        direction: 'up',
        impact: 14,
        label: '외해 본류 소통 양호',
      });
    }
    if (cell.freshwaterPlumeIdx >= 0.55 && cell.dischargeAnomalyRatio >= 6.0) {
      factors.push({
        code: 'FLOOD_WASHOUT',
        direction: 'down',
        impact: 30,
        label: `홍수급 담수 방류 (${cell.dischargeAnomalyRatio.toFixed(1)}×)`,
      });
    } else if (cell.freshwaterPlumeIdx >= 0.3) {
      factors.push({
        code: 'FRESHWATER_PLUME',
        direction: 'down',
        impact: 16,
        label: '하구 담수 탁수 유입 주의',
      });
    }
    factors.sort((a, b) => b.impact - a.impact);

    speciesBreakdown.sort((a, b) => b.score - a.score);
    scored[cIdx] = {
      ...cell,
      detBiteScore,
      mlBiteScore,
      mlConditionScore,
      hitProbPct: Math.round(clamp(topHitProb * 100, 1, 99)),
      topSpeciesName: topSpName,
      topSpeciesScore: Math.max(0, topSpScore),
      speciesBreakdown,
      topFactors: factors.slice(0, 3),
      isFallback,
    };
  }

  return scored;
}

export function getTopCoastalCells(
  cells: ScoredCoastalCell[],
  limit = 3,
  minSeparationM = 100
): ScoredCoastalCell[] {
  const sorted = [...cells].sort((a, b) => b.mlConditionScore - a.mlConditionScore);
  const picked: ScoredCoastalCell[] = [];
  for (const c of sorted) {
    if (picked.every((p) => haversineDistanceMeters(p.lat, p.lng, c.lat, c.lng) >= minSeparationM)) {
      picked.push(c);
      if (picked.length >= limit) break;
    }
  }
  return picked;
}

export function findNearestScoredCell(
  cells: ScoredCoastalCell[],
  lat: number,
  lng: number,
  maxDistM = 180
): ScoredCoastalCell | null {
  let best: ScoredCoastalCell | null = null;
  let bestDist = maxDistM;
  for (const c of cells) {
    const d = haversineDistanceMeters(lat, lng, c.lat, c.lng);
    if (d <= bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

/**
 * 선택된 연안 셀을 현재 뷰포트 내 다른 연안 셀 평균과 비교하는 3개국어 상대 강도 요약
 */
export function describeCellRelativeStrength(
  cell: ScoredCoastalCell,
  allCells: ScoredCoastalCell[],
  locale: UiLocale
): string {
  if (allCells.length === 0) return '';
  let scoreSum = 0;
  let flowSum = 0;
  for (const c of allCells) {
    scoreSum += c.mlConditionScore;
    flowSum += c.waterExchangeIdx;
  }
  const avgScore = scoreSum / allCells.length;
  const avgFlow = flowSum / allCells.length;
  const dScore = Math.round(cell.mlConditionScore - avgScore);
  const dFlowPct = Math.round((cell.waterExchangeIdx - avgFlow) * 100);
  const sSign = dScore > 0 ? '+' : '';
  const fSign = dFlowPct > 0 ? '+' : '';

  if (locale === 'ja') {
    return `周辺平均比 ${sSign}${dScore}点 · 潮通し ${fSign}${dFlowPct}%`;
  }
  if (locale === 'en') {
    return `vs avg ${sSign}${dScore}pt · Flow ${fSign}${dFlowPct}%`;
  }
  return `주변 평균 대비 ${sSign}${dScore}점 · 소통도 ${fSign}${dFlowPct}%`;
}

export interface ContourSamplePoint {
  x: number;
  y: number;
  score: number;
  radiusPx: number;
}

export interface ContourGridOutput {
  gw: number;
  gh: number;
  pixels: Uint8ClampedArray;
}

function scoreToContourRgb(score: number): [number, number, number] {
  const s = clamp(score, 0, 100);
  if (s < 35) {
    const t = s / 35;
    return [
      Math.round(37 + (56 - 37) * t),
      Math.round(99 + (142 - 99) * t),
      Math.round(165 + (175 - 165) * t),
    ];
  }
  if (s < 55) {
    const t = (s - 35) / 20;
    return [
      Math.round(56 + (16 - 56) * t),
      Math.round(142 + (185 - 142) * t),
      Math.round(175 + (129 - 175) * t),
    ];
  }
  if (s < 75) {
    const t = (s - 55) / 20;
    return [
      Math.round(16 + (245 - 16) * t),
      Math.round(185 + (158 - 185) * t),
      Math.round(129 + (11 - 129) * t),
    ];
  }
  const t = (s - 75) / 25;
  return [
    Math.round(245 + (239 - 245) * t),
    Math.round(158 + (68 - 158) * t),
    Math.round(11 + (68 - 11) * t),
  ];
}

/**
 * 연안 셀 점수를 4px 해상도 가중 스칼라 필드로 보간해 끊김 없는 등고선 그라데이션 RGBA 버퍼를 생성합니다.
 * - 가중 평균 보간(scoreSum / weightSum)으로 중첩 포화 왜곡 방지
 * - 12점 간격 등고선(isoline) 음영 강조로 수역별 우위 구간 직관화
 */
export function rasterizeCoastalContourGrid(
  points: ContourSamplePoint[],
  widthPx: number,
  heightPx: number,
  gridStepPx = 4
): ContourGridOutput {
  const step = Math.max(2, Math.round(gridStepPx));
  const gw = Math.max(1, Math.ceil(widthPx / step));
  const gh = Math.max(1, Math.ceil(heightPx / step));
  const len = gw * gh;

  const scoreSum = new Float32Array(len);
  const weightSum = new Float32Array(len);

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const r = Math.max(12, p.radiusPx);
    const rSq = r * r;

    const minGx = Math.max(0, Math.floor((p.x - r) / step));
    const maxGx = Math.min(gw - 1, Math.ceil((p.x + r) / step));
    const minGy = Math.max(0, Math.floor((p.y - r) / step));
    const maxGy = Math.min(gh - 1, Math.ceil((p.y + r) / step));

    for (let gy = minGy; gy <= maxGy; gy++) {
      const py = (gy + 0.5) * step;
      const dy = py - p.y;
      const dySq = dy * dy;
      const rowOff = gy * gw;

      for (let gx = minGx; gx <= maxGx; gx++) {
        const px = (gx + 0.5) * step;
        const dx = px - p.x;
        const dSq = dx * dx + dySq;
        if (dSq >= rSq) continue;

        const q = 1 - dSq / rSq;
        const w = q * q; // Smooth quartic kernel
        const idx = rowOff + gx;
        scoreSum[idx] += w * p.score;
        weightSum[idx] += w;
      }
    }
  }

  const pixels = new Uint8ClampedArray(len * 4);
  const CONTOUR_STEP = 12;

  for (let idx = 0; idx < len; idx++) {
    const w = weightSum[idx];
    if (w <= 0.035) continue;

    const avgScore = clamp(scoreSum[idx] / w, 0, 100);
    // Smoothstep outer edge fade (0.035 -> 0.42)
    const covT = clamp((w - 0.035) / 0.385, 0, 1);
    const cov = covT * covT * (3 - 2 * covT);

    let [r, g, b] = scoreToContourRgb(avgScore);

    // Topographic contour isoline accent every 12 score points
    const mod = avgScore % CONTOUR_STEP;
    const distToIso = Math.min(mod, CONTOUR_STEP - mod);
    let isoAlphaBoost = 0;
    if (distToIso < 0.9 && cov > 0.35) {
      const lineStrength = (1 - distToIso / 0.9) * 0.26;
      r = Math.min(255, Math.round(r + (255 - r) * lineStrength));
      g = Math.min(255, Math.round(g + (255 - g) * lineStrength));
      b = Math.min(255, Math.round(b + (255 - b) * lineStrength));
      isoAlphaBoost = 0.14 * (1 - distToIso / 0.9);
    }

    const baseAlpha = 0.34 + 0.36 * clamp(avgScore / 100, 0, 1);
    const alpha = Math.round(clamp(cov * (baseAlpha + isoAlphaBoost), 0, 0.78) * 255);

    const pOff = idx * 4;
    pixels[pOff] = r;
    pixels[pOff + 1] = g;
    pixels[pOff + 2] = b;
    pixels[pOff + 3] = alpha;
  }

  return { gw, gh, pixels };
}
