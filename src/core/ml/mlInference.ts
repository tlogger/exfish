/**
 * Pure TypeScript 온디바이스 ML 추론 엔진
 * - 외부 런타임 의존성 0개 (TypedArray/Float arithmetic)
 * - Python ml/train/bundle_infer.py 와 < 1e-4 패리티 보장 (2,000건 정상+예외 벡터 검증)
 * - 생태(수온 쇼크/비활성 시간대)·동해 냉수대·태풍·홍수 탁수·고수온 빈산소·겨울 한파·너울 와류·안전 캡 불변식 강제
 */
import { aggregateSpeciesBiteScore } from '../../utils/biteScore';
import { calculateEnvironmentScore, calculateFishingCondition } from '../../utils/fishingCondition';
import type { CoastRegion } from '../../utils/speciesDatabase';
import {
  extractSpeciesFeatureVector,
  safeFinite,
  sanitizeInputForMl,
  type ExtractedSpeciesFeatures,
} from './featureExtractor';
import { classifyKrCoastRegion, selectActiveSpeciesForPoint } from './speciesSelector';
import type {
  CompactGbdtModel,
  CompactResMlpModel,
  CompactTreeNode,
  ExFishMlBundle,
  MlFactorContribution,
  MlPointEnvInput,
  MlPointInferenceResult,
  MlSpeciesInferenceResult,
} from './types';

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

interface ExceptionalFlags {
  isStormCore: boolean;
  isFloodWashout: boolean;
  isHeatwaveHypoxia: boolean;
  isWinterColdSnap: boolean;
  isSurfTurbulence: boolean;
}

function detectExceptionalFlags(ext: ExtractedSpeciesFeatures): ExceptionalFlags {
  const isStormCore =
    ext.pressureMslHpa <= 994 ||
    ext.pressureDelta3h <= -4.5 ||
    ext.pressureDelta6h <= -8.0 ||
    ext.windGustMs >= 18;
  const isFloodWashout =
    (ext.dischargeAnomalyRatio >= 6.0 && ext.freshwaterPlumeIdx >= 0.65) ||
    (ext.precip72hMm >= 130 && ext.freshwaterPlumeIdx >= 0.55);
  const isHeatwaveHypoxia =
    ext.sstC >= 28.0 && ext.harborConstrictionIdx >= 0.55 && ext.waterExchangeIdx <= 0.35;
  const isWinterColdSnap =
    (ext.month === 12 || ext.month <= 2) &&
    ext.airTempC <= -4.0 &&
    ext.sstObsDelta24h <= -2.5 &&
    ext.depthM <= 4.5;
  const isSurfTurbulence =
    ext.waveHeightM >= 1.6 &&
    (ext.wavePeriodS >= 8.0 || ext.waveHeightM >= 2.0) &&
    ext.depthM <= 5.0;

  return {
    isStormCore,
    isFloodWashout,
    isHeatwaveHypoxia,
    isWinterColdSnap,
    isSurfTurbulence,
  };
}

function evalTreeScalar(root: CompactTreeNode, x: ArrayLike<number>): number {
  let cur: CompactTreeNode = root;
  while (cur.length === 6) {
    const feat = cur[0];
    const thr = cur[1];
    const defaultLeft = cur[2];
    const missCode = cur[3];
    const left = cur[4];
    const right = cur[5];
    const val = x[feat];

    if (Number.isNaN(val)) {
      if (missCode === 1 || missCode === 2) {
        cur = defaultLeft === 1 ? left : right;
      } else {
        cur = 0.0 <= thr ? left : right;
      }
    } else if (missCode === 2 && val === 0.0) {
      cur = defaultLeft === 1 ? left : right;
    } else {
      cur = val <= thr ? left : right;
    }
  }
  return cur[0];
}

export function evalCompactGbdt(model: CompactGbdtModel, x: ArrayLike<number>): number {
  let acc = model.baseScore;
  const trees = model.trees;
  for (let i = 0; i < trees.length; i++) {
    acc += evalTreeScalar(trees[i], x);
  }
  return acc;
}

export function evalCompactResMlp(model: CompactResMlpModel, x: ArrayLike<number>): [number, number] {
  const d = model.means.length;
  const h1Len = model.b1.length;
  const h2Len = model.b2.length;

  const xNorm = new Float64Array(d);
  for (let j = 0; j < d; j++) {
    const raw = x[j];
    const imp = Number.isNaN(raw) ? model.medians[j] : raw;
    xNorm[j] = clamp((imp - model.means[j]) / model.stds[j], -8, 8);
  }

  const h1 = new Float64Array(h1Len);
  for (let i = 0; i < h1Len; i++) {
    let sum = model.b1[i];
    const row = model.W1[i];
    for (let j = 0; j < d; j++) {
      sum += xNorm[j] * row[j];
    }
    h1[i] = sum > 0 ? sum : 0;
  }

  const h2 = new Float64Array(h2Len);
  for (let i = 0; i < h2Len; i++) {
    let main = model.b2[i];
    let skip = 0;
    const w2Row = model.W2[i];
    const wsRow = model.Wskip[i];
    for (let j = 0; j < h1Len; j++) {
      const hv = h1[j];
      main += hv * w2Row[j];
      skip += hv * wsRow[j];
    }
    h2[i] = (main > 0 ? main : 0) + skip;
  }

  const out: [number, number] = [model.bout[0], model.bout[1]];
  for (let k = 0; k < 2; k++) {
    let sum = model.bout[k];
    const woRow = model.Wout[k];
    for (let j = 0; j < h2Len; j++) {
      sum += h2[j] * woRow[j];
    }
    out[k] = sum;
  }
  return out;
}

export function predictRawFromBundle(
  bundle: ExFishMlBundle,
  features: ArrayLike<number>,
  region?: CoastRegion
): { deltaBiteRaw: number; hitLogitRaw: number; hitProb: number } {
  const wGbdt = bundle.weights.gbdt;
  const wMlp = bundle.weights.resmlp;

  let delta = 0;
  let logit = 0;

  if (wGbdt !== 0 && bundle.gbdtDelta) {
    delta += wGbdt * evalCompactGbdt(bundle.gbdtDelta, features);
  }
  if (wGbdt !== 0 && bundle.gbdtHitLogit) {
    logit += wGbdt * evalCompactGbdt(bundle.gbdtHitLogit, features);
  }

  if (wMlp !== 0 && bundle.resmlp) {
    const [mlpDelta, mlpLogit] = evalCompactResMlp(bundle.resmlp, features);
    delta += wMlp * mlpDelta;
    logit += wMlp * mlpLogit;
  }

  let calLogit = bundle.plattCalibration.a * logit + bundle.plattCalibration.b;

  if (region && bundle.regionalAdapters) {
    const ad = bundle.regionalAdapters[region];
    if (ad) {
      delta += ad.deltaBias ?? 0;
      calLogit = (ad.logitScale ?? 1) * calLogit + (ad.logitBias ?? 0);
    }
  }

  delta = clamp(delta, -45, 35);
  return {
    deltaBiteRaw: delta,
    hitLogitRaw: calLogit,
    hitProb: sigmoid(calLogit),
  };
}

function explainSpeciesFactors(ext: ExtractedSpeciesFeatures, flags: ExceptionalFlags): MlFactorContribution[] {
  const factors: MlFactorContribution[] = [];

  if (flags.isStormCore) {
    factors.push({
      code: 'STORM_CORE_SUPPRESSION',
      direction: 'down',
      impact: 34,
      label: `태풍/급격한 저기압 중심 (${ext.pressureMslHpa.toFixed(0)}hPa)`,
    });
  }

  if (ext.coldWater.isColdWaterShock || ext.coldWater.thermalShockScore >= 0.35) {
    factors.push({
      code: 'COLD_WATER_SHOCK',
      direction: 'down',
      impact: Math.round(ext.coldWater.thermalShockScore * 30 * (0.5 + 0.5 * ext.spThermalShockSensitivity)),
      label: ext.coldWater.reason ?? '동해 냉수대 열충격 저활성',
    });
  }

  if (flags.isFloodWashout) {
    factors.push({
      code: 'FLOOD_WASHOUT',
      direction: 'down',
      impact: 32,
      label: `홍수급 담수 방류 (유량 ${ext.dischargeAnomalyRatio.toFixed(1)}×)`,
    });
  }

  if (flags.isHeatwaveHypoxia) {
    factors.push({
      code: 'HEATWAVE_HYPOXIA',
      direction: 'down',
      impact: 26,
      label: `고수온(${ext.sstC.toFixed(1)}°C) 내항 정체 빈산소 주의`,
    });
  }

  if (flags.isWinterColdSnap) {
    factors.push({
      code: 'WINTER_COLD_SNAP',
      direction: 'down',
      impact: 24,
      label: `겨울 한파(${ext.airTempC.toFixed(1)}°C) 천수 수온 급강하`,
    });
  }

  if (flags.isSurfTurbulence) {
    factors.push({
      code: 'SURF_TURBULENCE',
      direction: 'down',
      impact: 20,
      label: `장주기 고파고(${ext.waveHeightM.toFixed(1)}m) 연안 와류`,
    });
  }

  const stagnation = clamp(ext.harborConstrictionIdx * (1 - ext.waterExchangeIdx), 0, 1);
  if (stagnation >= 0.35 && ext.spHarborTolerance < 0.7 && !flags.isHeatwaveHypoxia) {
    factors.push({
      code: 'HARBOR_STAGNATION',
      direction: 'down',
      impact: Math.round(stagnation * 24 * (1 - ext.spHarborTolerance)),
      label: '내항 정체로 물길 소통 저하',
    });
  } else if (ext.waterExchangeIdx >= 0.72 && !flags.isStormCore) {
    factors.push({
      code: 'WATER_EXCHANGE_BOOST',
      direction: 'up',
      impact: Math.round((ext.waterExchangeIdx - 0.5) * 18),
      label: '외해 본류 소통 양호',
    });
  }

  if (!flags.isFloodWashout && ext.freshwaterPlumeIdx >= 0.3 && ext.dischargeAnomalyRatio >= 1.5) {
    if (ext.spTurbidityPref > 0 && ext.spSalinitySensitivity < 0.55 && ext.freshwaterPlumeIdx <= 0.55) {
      factors.push({
        code: 'BRACKISH_EDGE_BONUS',
        direction: 'up',
        impact: Math.round(8 * (0.5 + ext.spTurbidityPref)),
        label: '하구 기수 경계 먹이 유입 유리',
      });
    } else {
      factors.push({
        code: 'FRESHWATER_PLUME',
        direction: 'down',
        impact: Math.round(20 * ext.freshwaterPlumeIdx * (0.4 + 0.6 * ext.spSalinitySensitivity)),
        label: '하구 담수 탁수 유입 불리',
      });
    }
  }

  // Moderate pre-frontal pressure drop synergy ONLY when NOT in storm core
  if (!flags.isStormCore && ext.pressureDelta3h <= -1.2 && ext.spPressureDeltaPref < 0) {
    factors.push({
      code: 'BAROMETRIC_DROP',
      direction: 'up',
      impact: Math.round(Math.min(12, -ext.pressureDelta3h * 3.5)),
      label: '기압 하강 피딩 활성 시너지',
    });
  }

  if (ext.reefCue >= 0.65 && !flags.isSurfTurbulence) {
    factors.push({
      code: 'REEF_STRUCTURE',
      direction: 'up',
      impact: Math.round((ext.reefCue - 0.4) * 8),
      label: '수중여·암반 구조물 이점',
    });
  }

  if (ext.isTempStress) {
    factors.push({
      code: 'TEMP_STRESS_LOCK',
      direction: 'down',
      impact: 40,
      label: '생존 한계 수온 쇼크 가드',
    });
  } else if (ext.isStrictlyInactive) {
    factors.push({
      code: 'TIME_INACTIVE_LOCK',
      direction: 'down',
      impact: 35,
      label: '비활성 시간대 가드',
    });
  }

  factors.sort((a, b) => b.impact - a.impact);
  return factors.slice(0, 3);
}

function applySafetyCap(envScore: number, biteScore: number): { conditionScore: number; isCapped: boolean } {
  const sEnv = Math.round(safeFinite(envScore, 0, 0, 100));
  const sBite = Math.round(safeFinite(biteScore, 0, 0, 100));
  const dummyBite = {
    totalScore: sBite,
    mulScore: 0,
    windScore: 0,
    tempScore: 0,
    timeScore: 0,
    windRelation: '등바람 (최적)' as const,
    verdict: '',
  };
  const dummyEnv = {
    totalScore: sEnv,
    windScore: sEnv,
    waveScore: sEnv,
    currentScore: sEnv,
    weatherScore: sEnv,
    rainPenalty: 0,
    tempComfortPenalty: 0,
    windClass: 'TAILWIND' as const,
    windLabel: '',
    dominantPenalty: 'NONE' as const,
    isHazardOverride: sEnv <= 35,
    windSpeedMs: 0,
    windGustMs: 0,
    waveHeightM: 0,
    wavePeriodS: 5,
    currentVelocityMs: 0,
  };
  const res = calculateFishingCondition(dummyEnv, dummyBite);
  return {
    conditionScore: Math.round(safeFinite(res.conditionScore, 0, 0, 100)),
    isCapped: Boolean(res.isCapped),
  };
}

export function inferPointMl(
  bundle: ExFishMlBundle | null,
  input: MlPointEnvInput
): MlPointInferenceResult {
  const { safeWeather, safeMarine, safeTide, safeDepthM } = sanitizeInputForMl(input);
  const safeInput: MlPointEnvInput = {
    ...input,
    weather: safeWeather,
    marine: safeMarine,
    tide: safeTide,
    actualDepthM: safeDepthM,
  };

  const region = classifyKrCoastRegion(safeInput.spot.lat, safeInput.spot.lng);
  const selectedSpecies = selectActiveSpeciesForPoint({
    spot: safeInput.spot,
    sst: safeMarine.seaSurfaceTemp,
    targetDate: safeInput.targetDate,
    depthM: safeDepthM,
    favoriteSpecies: safeInput.favoriteSpecies,
    candidateSpeciesPool: safeInput.candidateSpeciesPool,
    maxActiveSpecies: safeInput.maxActiveSpecies ?? 5,
  });

  const env = calculateEnvironmentScore(safeInput.spot, safeWeather, safeMarine);
  const safeEnvTotal = Math.round(safeFinite(env.totalScore, 0, 0, 100));
  const isFallback = bundle === null;

  const speciesResults: MlSpeciesInferenceResult[] = selectedSpecies.map((name) => {
    const ext = extractSpeciesFeatureVector(name, safeInput);
    const flags = detectExceptionalFlags(ext);

    if (!bundle) {
      const fallbackHit = Math.round(clamp(sigmoid((ext.detSpeciesScore - 54) / 14.5) * 100, 1, 99));
      return {
        speciesName: name,
        detScore: ext.detSpeciesScore,
        mlDeltaRaw: 0,
        mlScore: ext.detSpeciesScore,
        hitProbPct: fallbackHit,
        isTempStress: ext.isTempStress,
        isStrictlyInactive: ext.isStrictlyInactive,
        isColdWaterShock: ext.coldWater.isColdWaterShock,
        factors: explainSpeciesFactors(ext, flags),
      };
    }

    const raw = predictRawFromBundle(bundle, ext.features, ext.region);
    const deltaRaw = safeFinite(raw.deltaBiteRaw, 0, -45, 35);
    let mlScore = clamp(Math.round(ext.detSpeciesScore + deltaRaw), 0, 100);
    let hitProb = safeFinite(raw.hitProb, 0.5, 0, 1);

    // Ecological Guard 1: East Sea summer cold-water thermal shock damping
    if (ext.coldWater.isColdWaterShock) {
      const shockCap = Math.max(12, Math.round(ext.detSpeciesScore * ext.coldWater.bitePenaltyMultiplier));
      mlScore = Math.min(mlScore, shockCap);
      hitProb *= ext.coldWater.bitePenaltyMultiplier;
    }

    // Exceptional Guard 2: Typhoon / explosive pressure-core suppression
    if (flags.isStormCore) {
      const stormCap = Math.max(15, Math.round(ext.detSpeciesScore * 0.55));
      mlScore = Math.min(mlScore, stormCap);
      hitProb *= 0.52;
    }

    // Exceptional Guard 3: Extreme flood washout suppression (even brackish-tolerant species)
    if (flags.isFloodWashout) {
      const floodCap = Math.max(15, Math.min(42, Math.round(ext.detSpeciesScore * 0.55)));
      mlScore = Math.min(mlScore, floodCap);
      hitProb *= 0.52;
    }

    // Exceptional Guard 4: Summer heatwave hypoxia in stagnant inner harbor
    if (flags.isHeatwaveHypoxia) {
      const hypoxiaCap = Math.max(14, Math.round(ext.detSpeciesScore * 0.65));
      mlScore = Math.min(mlScore, hypoxiaCap);
      hitProb *= 0.62;
    }

    // Exceptional Guard 5: Winter Siberian cold-snap in shallow water
    if (flags.isWinterColdSnap) {
      const snapCap = Math.max(12, Math.round(ext.detSpeciesScore * 0.65));
      mlScore = Math.min(mlScore, snapCap);
      hitProb *= 0.62;
    }

    // Exceptional Guard 6: Long-period high swell / shallow surf turbulence
    if (flags.isSurfTurbulence) {
      const surfCap = Math.max(15, Math.round(ext.detSpeciesScore * 0.72));
      mlScore = Math.min(mlScore, surfCap);
      hitProb *= 0.70;
    }

    // Ecological Guard 7: Strict inactive day/night lock
    if (ext.isStrictlyInactive) {
      mlScore = Math.min(mlScore, 15);
      hitProb = Math.min(hitProb, 0.12);
    }

    // Ecological Guard 8: Survival limit water temp shock lock
    if (ext.isTempStress) {
      mlScore = Math.min(mlScore, 10);
      hitProb = Math.min(hitProb, 0.08);
    }

    return {
      speciesName: name,
      detScore: ext.detSpeciesScore,
      mlDeltaRaw: Math.round(deltaRaw * 100) / 100,
      mlScore: Math.round(safeFinite(mlScore, ext.detSpeciesScore, 0, 100)),
      hitProbPct: Math.round(clamp(safeFinite(hitProb, 0.5, 0, 1) * 100, 1, 99)),
      isTempStress: ext.isTempStress,
      isStrictlyInactive: ext.isStrictlyInactive,
      isColdWaterShock: ext.coldWater.isColdWaterShock,
      factors: explainSpeciesFactors(ext, flags),
    };
  });

  const detSorted = speciesResults.map((r) => r.detScore).sort((a, b) => b - a);
  const mlSorted = speciesResults.map((r) => r.mlScore).sort((a, b) => b - a);
  const detBiteScore = aggregateSpeciesBiteScore(detSorted);
  const mlBiteScore = isFallback ? detBiteScore : aggregateSpeciesBiteScore(mlSorted);

  const detCond = applySafetyCap(safeEnvTotal, detBiteScore);
  const mlCond = isFallback ? detCond : applySafetyCap(safeEnvTotal, mlBiteScore);

  const byMl = [...speciesResults].sort((a, b) => b.mlScore - a.mlScore);
  const topSpecies = byMl[0] ?? null;

  const factorMap = new Map<MlFactorContribution['code'], MlFactorContribution>();
  for (const r of speciesResults) {
    for (const f of r.factors) {
      const prev = factorMap.get(f.code);
      if (!prev || f.impact > prev.impact) {
        factorMap.set(f.code, f);
      }
    }
  }
  if (mlCond.isCapped) {
    factorMap.set('SAFETY_CAP', {
      code: 'SAFETY_CAP',
      direction: 'down',
      impact: Math.max(5, Math.round((safeEnvTotal + mlBiteScore) * 0.5 - mlCond.conditionScore)),
      label: '위험 기상·해상 안전 상한 캡',
    });
  }
  const topFactors = Array.from(factorMap.values())
    .sort((a, b) => b.impact - a.impact)
    .slice(0, 3);

  const isColdWaterShock = speciesResults.some((r) => r.isColdWaterShock);
  const hitProbPct = topSpecies ? topSpecies.hitProbPct : 1;

  return {
    isFallback,
    bundleVersion: bundle?.version ?? null,
    region,
    selectedSpecies,
    detBiteScore: Math.round(safeFinite(detBiteScore, 0, 0, 100)),
    mlBiteScore: Math.round(safeFinite(mlBiteScore, 0, 0, 100)),
    detConditionScore: detCond.conditionScore,
    mlConditionScore: mlCond.conditionScore,
    envScore: safeEnvTotal,
    isSafetyCapped: mlCond.isCapped,
    isColdWaterShock,
    hitProbPct: Math.round(clamp(safeFinite(hitProbPct, 1, 1, 99), 1, 99)),
    topSpecies,
    speciesResults,
    topFactors,
  };
}
