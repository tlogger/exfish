/**
 * 해안선 밀착 시계열 히트맵 고속 채점 · 컬러 램프 · 요인 다국어화 모델
 * - 100개 연안 셀 시간 슬라이더(+0h~+24h) 재추론 예산 < 20ms 준수를 위해
 *   어종 선택 및 환경 기준 점수는 타임스텝당 1회만 계산하고, 셀별 지형/물길/탁수만 벡터 교체합니다.
 */
import type { UiLocale } from '../core/config/countryManifest';
import { extractSpeciesFeatureVector } from '../core/ml/featureExtractor';
import { predictRawFromBundle } from '../core/ml/mlInference';
import { selectActiveSpeciesForPoint, findJpSpeciesEntry } from '../core/ml/speciesSelector';
import type {
  ExFishMlBundle,
  MlColdWaterContext,
  MlFactorContribution,
} from '../core/ml/types';
import { aggregateSpeciesBiteScore } from '../utils/biteScore';
import { SPECIES_ENCYCLOPEDIA } from '../utils/speciesDatabase';
import { calculateEnvironmentScore, type RelativeWindClass } from '../utils/fishingCondition';
import { haversineDistanceMeters } from '../utils/zoneSpatial';
import type { FishingSpot, MarineData, TideDayInfo, WeatherData } from '../types';
import type { CoastalEvaluatedCell } from '../workers/coastalHeatmapCore';

export type HeatmapScoreMode = 'shoreline_env' | 'fish_hydro';

export interface ScoredCoastalCell extends CoastalEvaluatedCell {
  detBiteScore: number;
  mlBiteScore: number;
  fishHydroScore: number;
  cellEnvScore: number;
  mlConditionScore: number;
  windClass: RelativeWindClass;
  viewportPercentile: number;
  hitProbPct: number;
  topSpeciesName: string;
  topSpeciesScore: number;
  speciesBreakdown: Array<{ name: string; score: number; detScore: number }>;
  topFactors: MlFactorContribution[];
  isFallback: boolean;
}

export function getCellDisplayScore(
  cell: Pick<ScoredCoastalCell, 'mlConditionScore' | 'fishHydroScore'>,
  mode: HeatmapScoreMode = 'shoreline_env'
): number {
  return mode === 'fish_hydro' ? cell.fishHydroScore : cell.mlConditionScore;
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
    CURRENT_SHADOW_WAKE: '構造物遮蔽による潮の停滞域',
    EDDY_SEAM_BONUS: '先端の反転流・潮目境界（ベイト集積）',
    WIND_CURRENT_CHOP: '風波と逆潮の三角波・表層攪乱',
    SHALLOW_WAVE_DISRUPTION: '浅場うねりの底荒れ（回遊困難）',
    LEEWARD_SHELTER: '追い風・防波堤風裏の好条件',
    HEADWIND_EXPOSURE: '向かい風・うねり正面露出で不利',
    SUBSTRATE_MATCH: '対象魚に適した底質・岩礁地形',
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
    CURRENT_SHADOW_WAKE: 'Upstream-blocked wake stagnation',
    EDDY_SEAM_BONUS: 'Corner eddy / current seam (bait zone)',
    WIND_CURRENT_CHOP: 'Wind-vs-current chop & vertical turbulence',
    SHALLOW_WAVE_DISRUPTION: 'Shallow wave-orbital bottom disruption',
    LEEWARD_SHELTER: 'Leeward wind/swell shelter bonus',
    HEADWIND_EXPOSURE: 'Exposed headwind / swell penalty',
    SUBSTRATE_MATCH: 'Preferred seabed substrate match',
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

function computeSubstrateMatchDelta(
  bottomType: string | undefined,
  substrate: CoastalEvaluatedCell['substrate'],
  reefCue: number | undefined
): number {
  if (!substrate) return 0;
  const rc = clamp(reefCue ?? 0.35, 0, 1);
  if (bottomType === 'ROCK_REEF') {
    return clamp((substrate.rock + rc * 0.6 - substrate.mud) * 8, -6, 8);
  }
  if (bottomType === 'SAND_FLAT') {
    return clamp((substrate.sand - substrate.rock * 0.5) * 8, -5, 7);
  }
  if (bottomType === 'MUD_FLAT') {
    return clamp((substrate.mud + substrate.sand * 0.4 - substrate.rock * 0.5) * 8, -5, 7);
  }
  return clamp((rc - 0.35) * 5, -3, 4);
}

/**
 * 100~180셀을 < 20ms에 채점하기 위해 어종 템플릿은 타임스텝당 1회 추출하고,
 * 셀별 외해 법선 바람/파도 차폐·상류 조류 정체·모서리 와류·역풍-역조 교란·저질 매칭을 개별 적용합니다.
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

  const baseTemplates = selectedSpecies.map((name) => {
    const krSp = SPECIES_ENCYCLOPEDIA[name];
    const jpSp = krSp ? undefined : findJpSpeciesEntry(name);
    return {
      name,
      bottomType: krSp?.bottomType ?? jpSp?.bottomType,
      currentPref: krSp?.currentPref ?? jpSp?.currentPref,
      ext: extractSpeciesFeatureVector(name, {
        spot,
        weather,
        marine,
        tide,
        targetDate,
        favoriteSpecies,
        coldWater,
      }),
    };
  });

  // Canonical indices for dynamic per-cell wind/wave/hydro/estuary/terrain slots
  const IDX_WIND_SPEED = 6;
  const IDX_REL_WIND_COS = 8;
  const IDX_WAVE_H = 17;
  const IDX_OPEN_1000 = 25;
  const IDX_HARBOR = 26;
  const IDX_EXCHANGE = 27;
  const IDX_EFF_CUR = 28;
  const IDX_PLUME = 29;
  const IDX_DISCHARGE_RATIO = 30;
  const IDX_DEPTH = 31;
  const IDX_REEF = 32;

  const windDirFrom = Number.isFinite(weather.windDirection) ? weather.windDirection : 0;
  const windGustRatio =
    weather.windSpeed > 0.5 && Number.isFinite(weather.windGust)
      ? clamp(weather.windGust / weather.windSpeed, 1, 2.2)
      : 1.25;

  const scored: ScoredCoastalCell[] = new Array(cells.length);
  const vecBuf = new Float64Array(45);
  const cellWeatherBuf = { ...weather, windSpeed: weather.windSpeed, windGust: weather.windGust };
  const cellMarineBuf = { ...marine, waveHeight: marine.waveHeight, currentVelocity: marine.currentVelocity };
  const virtualSpotBuf = {
    casting_start_deg: undefined as number | undefined,
    casting_end_deg: undefined as number | undefined,
    casting_directions: undefined,
  };

  for (let cIdx = 0; cIdx < cells.length; cIdx++) {
    const cell = cells[cIdx];
    const hasNormal = typeof cell.seaNormalDeg === 'number' && Number.isFinite(cell.seaNormalDeg);
    if (hasNormal) {
      virtualSpotBuf.casting_start_deg = (cell.seaNormalDeg! - 25 + 360) % 360;
      virtualSpotBuf.casting_end_deg = (cell.seaNormalDeg! + 25) % 360;
    } else {
      virtualSpotBuf.casting_start_deg = undefined;
      virtualSpotBuf.casting_end_deg = undefined;
    }

    const cellWindExp = Number.isFinite(cell.windExposure) ? clamp(cell.windExposure, 0.18, 1) : 1;
    const cellWaveExp = Number.isFinite(cell.waveExposure) ? clamp(cell.waveExposure, 0.15, 1) : 1;
    const localWind = Math.max(
      weather.windSpeed * cellWindExp,
      weather.windSpeed >= 10 ? weather.windSpeed * 0.55 : 0
    );
    const localWave = Math.max(
      marine.waveHeight * cellWaveExp + (Number.isFinite(cell.localChopH) ? cell.localChopH : 0),
      marine.waveHeight >= 1.5 ? marine.waveHeight * 0.55 : 0
    );
    const localCur = Number.isFinite(cell.effectiveLocalCurrentMs)
      ? cell.effectiveLocalCurrentMs
      : marine.currentVelocity;

    cellWeatherBuf.windSpeed = localWind;
    cellWeatherBuf.windGust = Math.max(localWind, localWind * windGustRatio);
    cellMarineBuf.waveHeight = localWave;
    cellMarineBuf.currentVelocity = localCur;

    const cellEnv = calculateEnvironmentScore(virtualSpotBuf, cellWeatherBuf, cellMarineBuf);
    // Extreme synoptic hazard (gale/high swell) cannot be 100% erased by partial breakwater shelter
    const synopticHazard =
      weather.windSpeed >= 10 || weather.windGust >= 14 || marine.waveHeight >= 1.5;
    const cellEnvScore = Math.max(
      0,
      Math.min(
        synopticHazard ? (cellWindExp > 0.4 ? 35 : 48) : 100,
        Math.round(cellEnv.totalScore)
      )
    );
    const relWindCos = hasNormal
      ? Math.cos(((cell.seaNormalDeg! - windDirFrom) * Math.PI) / 180)
      : 0;

    const detScores: number[] = new Array(baseTemplates.length);
    const mlScores: number[] = new Array(baseTemplates.length);
    const speciesBreakdown: ScoredCoastalCell['speciesBreakdown'] = new Array(baseTemplates.length);
    let topSpName = baseTemplates[0]?.name ?? '대상어';
    let topSpScore = -1;
    let topSpBottom: string | undefined = baseTemplates[0]?.bottomType;
    let topSpCurPref: string | undefined = baseTemplates[0]?.currentPref;
    let topHitProb = 0.01;

    for (let sIdx = 0; sIdx < baseTemplates.length; sIdx++) {
      const { name, bottomType, currentPref, ext } = baseTemplates[sIdx];
      detScores[sIdx] = ext.detSpeciesScore;

      if (!bundle) {
        mlScores[sIdx] = ext.detSpeciesScore;
        speciesBreakdown[sIdx] = { name, score: ext.detSpeciesScore, detScore: ext.detSpeciesScore };
        if (ext.detSpeciesScore > topSpScore) {
          topSpScore = ext.detSpeciesScore;
          topSpName = name;
          topSpBottom = bottomType;
          topSpCurPref = currentPref;
          topHitProb = sigmoid((ext.detSpeciesScore - 54) / 14.5);
        }
        continue;
      }

      // Copy template vector and overwrite cell-specific directional wind/wave/hydro/terrain slots
      const baseF = ext.features;
      for (let k = 0; k < 45; k++) vecBuf[k] = baseF[k];
      vecBuf[IDX_WIND_SPEED] = Math.max(0, localWind);
      vecBuf[IDX_REL_WIND_COS] = relWindCos;
      vecBuf[IDX_WAVE_H] = Math.max(0, localWave);
      vecBuf[IDX_OPEN_1000] = clamp(1 - 0.65 * cell.harborConstrictionIdx, 0.05, 1);
      vecBuf[IDX_HARBOR] = clamp(cell.harborConstrictionIdx, 0, 1);
      vecBuf[IDX_EXCHANGE] = clamp(cell.waterExchangeIdx, 0, 1);
      vecBuf[IDX_EFF_CUR] = Math.max(0, localCur);
      vecBuf[IDX_PLUME] = clamp(cell.freshwaterPlumeIdx, 0, 1);
      vecBuf[IDX_DISCHARGE_RATIO] = Math.max(0, cell.dischargeAnomalyRatio);
      vecBuf[IDX_DEPTH] = Math.max(0.5, cell.depthM);
      if (typeof cell.reefCue === 'number' && Number.isFinite(cell.reefCue)) {
        vecBuf[IDX_REEF] = clamp(cell.reefCue, 0, 1);
      }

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
        topSpBottom = bottomType;
        topSpCurPref = currentPref;
        topHitProb = hp;
      }
    }

    detScores.sort((a, b) => b - a);
    mlScores.sort((a, b) => b - a);
    const detBiteScore = aggregateSpeciesBiteScore(detScores);
    const mlBiteScore = isFallback ? detBiteScore : aggregateSpeciesBiteScore(mlScores);

    // Directional hydrodynamic adjustments (fish-eye view, independent of angler casting comfort)
    const wakeIdx = clamp(cell.currentShadowIdx ?? 0, 0, 1);
    const eddyIdx = clamp(cell.eddySeamIdx ?? 0, 0, 1);
    const turbIdx = clamp(cell.surfaceTurbulenceIdx ?? 0, 0, 1);
    const orbIdx = clamp(cell.shallowOrbitalIdx ?? 0, 0, 1);
    const wakeCoef = topSpCurPref === 'SLACK_GENTLE' ? -11 : -18;
    const wakeDelta = wakeCoef * wakeIdx;
    const eddyDelta = 14 * eddyIdx;
    const turbDelta = -16 * turbIdx;
    const orbDelta = -26 * orbIdx;
    const substrateDelta = computeSubstrateMatchDelta(topSpBottom, cell.substrate, cell.reefCue);

    const fishHydroScore = clamp(
      Math.round(mlBiteScore + wakeDelta + eddyDelta + turbDelta + orbDelta + substrateDelta),
      0,
      100
    );
    const mlConditionScore = applySafetyCapFast(cellEnvScore, fishHydroScore);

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
    if (orbIdx >= 0.4) {
      factors.push({
        code: 'SHALLOW_WAVE_DISRUPTION',
        direction: 'down',
        impact: Math.round(Math.abs(orbDelta)),
        label: `천수 너울 바닥 교란 (수심 ${cell.depthM.toFixed(1)}m)`,
      });
    }
    if (wakeIdx >= 0.45) {
      factors.push({
        code: 'CURRENT_SHADOW_WAKE',
        direction: 'down',
        impact: Math.round(Math.abs(wakeDelta)),
        label: '구조물 상류 차단 조류 정체역',
      });
    }
    if (eddyIdx >= 0.45) {
      factors.push({
        code: 'EDDY_SEAM_BONUS',
        direction: 'up',
        impact: Math.round(eddyDelta),
        label: '모서리 와류·조목 경계 (먹이 집결)',
      });
    }
    if (turbIdx >= 0.35) {
      factors.push({
        code: 'WIND_CURRENT_CHOP',
        direction: 'down',
        impact: Math.round(Math.abs(turbDelta)),
        label: '역풍-역조 잔파도·표층 수직와류',
      });
    }
    if (cellEnv.windClass === 'TAILWIND' && cell.windExposure <= 0.65) {
      factors.push({
        code: 'LEEWARD_SHELTER',
        direction: 'up',
        impact: 12,
        label: '등바람·방파제 풍하 차폐 유리',
      });
    } else if (cellEnv.windClass === 'HEADWIND' && localWind >= 4.0) {
      factors.push({
        code: 'HEADWIND_EXPOSURE',
        direction: 'down',
        impact: Math.round(clamp(localWind * 2.2, 8, 22)),
        label: `정면 맞바람·너울 노출 (${localWind.toFixed(1)}m/s)`,
      });
    }
    if (Math.abs(substrateDelta) >= 3) {
      factors.push({
        code: 'SUBSTRATE_MATCH',
        direction: substrateDelta > 0 ? 'up' : 'down',
        impact: Math.round(Math.abs(substrateDelta)),
        label: substrateDelta > 0 ? '대상어 선호 저질·암초 지형' : '비선호 저질 구간',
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
      fishHydroScore,
      cellEnvScore,
      mlConditionScore,
      windClass: cellEnv.windClass,
      viewportPercentile: 50,
      hitProbPct: Math.round(clamp(topHitProb * 100, 1, 99)),
      topSpeciesName: topSpName,
      topSpeciesScore: Math.max(0, topSpScore),
      speciesBreakdown,
      topFactors: factors.slice(0, 3),
      isFallback,
    };
  }

  // Compute viewport percentile (0..100) across scored cells
  if (scored.length > 1) {
    const order = scored
      .map((c, idx) => ({ idx, s: c.mlConditionScore }))
      .sort((a, b) => a.s - b.s);
    for (let rank = 0; rank < order.length; rank++) {
      scored[order[rank].idx].viewportPercentile = Math.round((rank / (order.length - 1)) * 100);
    }
  }

  return scored;
}

export function getTopCoastalCells(
  cells: ScoredCoastalCell[],
  limit = 3,
  minSeparationM = 100,
  mode: HeatmapScoreMode = 'shoreline_env'
): ScoredCoastalCell[] {
  const sorted = [...cells].sort((a, b) => getCellDisplayScore(b, mode) - getCellDisplayScore(a, mode));
  const picked: ScoredCoastalCell[] = [];
  for (const c of sorted) {
    if (picked.every((p) => haversineDistanceMeters(p.lat, p.lng, c.lat, c.lng) >= minSeparationM)) {
      picked.push(c);
      if (picked.length >= limit) break;
    }
  }
  return picked;
}

export interface ViewportScoreRange {
  min: number;
  max: number;
  absMin: number;
  absMax: number;
}

/**
 * 뷰포트 내 활성 점수 분포의 5~95 백분위를 계산해 상대 색상 정규화 범위를 반환합니다.
 * (최소 폭 8점을 보장해 모든 셀이 동일 점수일 때의 과도한 잡음 증폭 방지)
 */
export function computeViewportScoreRange(
  cells: ScoredCoastalCell[],
  mode: HeatmapScoreMode = 'shoreline_env'
): ViewportScoreRange {
  if (cells.length === 0) return { min: 0, max: 100, absMin: 0, absMax: 0 };
  const vals = cells.map((c) => getCellDisplayScore(c, mode)).sort((a, b) => a - b);
  const absMin = vals[0];
  const absMax = vals[vals.length - 1];
  const p5 = vals[Math.floor((vals.length - 1) * 0.05)];
  const p95 = vals[Math.ceil((vals.length - 1) * 0.95)];
  if (p95 - p5 < 8) {
    const mid = (p5 + p95) * 0.5;
    return {
      min: Math.max(0, mid - 4),
      max: Math.min(100, mid + 4),
      absMin,
      absMax,
    };
  }
  return { min: p5, max: p95, absMin, absMax };
}

export interface EddySeamSegment {
  a: ScoredCoastalCell;
  b: ScoredCoastalCell;
  strength: number;
}

/**
 * 와류/조목 지수(eddySeamIdx >= threshold)가 높은 인접 셀들을 선분으로 연결해
 * 지도 위 파선 오버레이용 세그먼트 배열을 생성합니다.
 */
export function extractEddySeamSegments(
  cells: ScoredCoastalCell[],
  maxLinkDistM = 110,
  threshold = 0.52
): EddySeamSegment[] {
  const high = cells.filter((c) => (c.eddySeamIdx ?? 0) >= threshold);
  if (high.length < 2) return [];
  const segs: EddySeamSegment[] = [];
  for (let i = 0; i < high.length; i++) {
    for (let j = i + 1; j < high.length; j++) {
      const a = high[i];
      const b = high[j];
      const d = haversineDistanceMeters(a.lat, a.lng, b.lat, b.lng);
      if (d <= maxLinkDistM) {
        segs.push({
          a,
          b,
          strength: Math.min(1, ((a.eddySeamIdx ?? 0) + (b.eddySeamIdx ?? 0)) * 0.5),
        });
      }
    }
  }
  return segs;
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
  locale: UiLocale,
  mode: HeatmapScoreMode = 'shoreline_env'
): string {
  if (allCells.length === 0) return '';
  let scoreSum = 0;
  let flowSum = 0;
  for (const c of allCells) {
    scoreSum += getCellDisplayScore(c, mode);
    flowSum += c.waterExchangeIdx;
  }
  const avgScore = scoreSum / allCells.length;
  const avgFlow = flowSum / allCells.length;
  const dScore = Math.round(getCellDisplayScore(cell, mode) - avgScore);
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

function normalizedToContourRgb(tRaw: number): [number, number, number] {
  const t = clamp(tRaw, 0, 1);
  // Blue (0.0) -> Cyan/Teal (0.28) -> Emerald (0.52) -> Amber (0.76) -> Red (1.0)
  if (t < 0.28) {
    const u = t / 0.28;
    return [
      Math.round(37 + (14 - 37) * u),
      Math.round(99 + (165 - 99) * u),
      Math.round(215 + (200 - 215) * u),
    ];
  }
  if (t < 0.52) {
    const u = (t - 0.28) / 0.24;
    return [
      Math.round(14 + (16 - 14) * u),
      Math.round(165 + (185 - 165) * u),
      Math.round(200 + (129 - 200) * u),
    ];
  }
  if (t < 0.76) {
    const u = (t - 0.52) / 0.24;
    return [
      Math.round(16 + (245 - 16) * u),
      Math.round(185 + (158 - 185) * u),
      Math.round(129 + (11 - 129) * u),
    ];
  }
  const u = (t - 0.76) / 0.24;
  return [
    Math.round(245 + (239 - 245) * u),
    Math.round(158 + (68 - 158) * u),
    Math.round(11 + (68 - 11) * u),
  ];
}

function scoreToContourRgb(score: number): [number, number, number] {
  return normalizedToContourRgb(clamp((score - 20) / 70, 0, 1));
}

/**
 * 연안 셀 점수를 4px 해상도 가중 스칼라 필드로 보간해 끊김 없는 등고선 그라데이션 RGBA 버퍼를 생성합니다.
 * - normRange 제공 시 뷰포트 p5~p95를 파랑(0)→빨강(1) 전체 대역으로 스트레칭
 * - 가중 평균 보간(scoreSum / weightSum)으로 중첩 포화 왜곡 방지 & 등고선(isoline) 음영 강조
 */
export function rasterizeCoastalContourGrid(
  points: ContourSamplePoint[],
  widthPx: number,
  heightPx: number,
  gridStepPx = 4,
  normRange?: { min: number; max: number }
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
  const hasNorm = Boolean(normRange && Number.isFinite(normRange.min) && Number.isFinite(normRange.max));
  const normMin = hasNorm ? normRange!.min : 20;
  const normSpan = hasNorm ? Math.max(8, normRange!.max - normRange!.min) : 70;
  const CONTOUR_T_STEP = 0.2;

  for (let idx = 0; idx < len; idx++) {
    const w = weightSum[idx];
    if (w <= 0.025) continue;

    const avgScore = clamp(scoreSum[idx] / w, 0, 100);
    const normT = clamp((avgScore - normMin) / normSpan, 0, 1);

    // Smoothstep outer edge fade (0.025 -> 0.30)
    const covT = clamp((w - 0.025) / 0.275, 0, 1);
    const cov = covT * covT * (3 - 2 * covT);

    let [r, g, b] = hasNorm ? normalizedToContourRgb(normT) : scoreToContourRgb(avgScore);

    // Topographic contour isolines every 20% relative band (0.2, 0.4, 0.6, 0.8)
    const modT = normT % CONTOUR_T_STEP;
    const distToIso = Math.min(modT, CONTOUR_T_STEP - modT);
    let isoAlphaBoost = 0;
    if (distToIso < 0.016 && cov > 0.35 && normT > 0.06 && normT < 0.94) {
      const lineStrength = (1 - distToIso / 0.016) * 0.32;
      r = Math.min(255, Math.round(r + (255 - r) * lineStrength));
      g = Math.min(255, Math.round(g + (255 - g) * lineStrength));
      b = Math.min(255, Math.round(b + (255 - b) * lineStrength));
      isoAlphaBoost = 0.14 * (1 - distToIso / 0.016);
    }

    const baseAlpha = 0.38 + 0.34 * normT;
    const alpha = Math.round(clamp(cov * (baseAlpha + isoAlphaBoost), 0, 0.78) * 255);

    const pOff = idx * 4;
    pixels[pOff] = r;
    pixels[pOff + 1] = g;
    pixels[pOff + 2] = b;
    pixels[pOff + 3] = alpha;
  }

  return { gw, gh, pixels };
}
