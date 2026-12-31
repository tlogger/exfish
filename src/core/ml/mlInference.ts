/**
 * Pure TypeScript 온디바이스 ML 추론 엔진
 * - 외부 런타임 의존성 0개 (TypedArray/Float arithmetic)
 * - Python ml/train/bundle_infer.py 와 < 1e-4 패리티 보장
 * - 생태(수온 쇼크/비활성 시간대)·동해 냉수대·안전 캡 불변식 강제
 */
import { aggregateSpeciesBiteScore } from '../../utils/biteScore';
import { calculateEnvironmentScore, calculateFishingCondition } from '../../utils/fishingCondition';
import type { CoastRegion } from '../../utils/speciesDatabase';
import { extractSpeciesFeatureVector, type ExtractedSpeciesFeatures } from './featureExtractor';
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
        // missing_type == "None": NaN treated as 0.0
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

function explainSpeciesFactors(ext: ExtractedSpeciesFeatures): MlFactorContribution[] {
  const factors: MlFactorContribution[] = [];

  if (ext.coldWater.isColdWaterShock || ext.coldWater.thermalShockScore >= 0.35) {
    factors.push({
      code: 'COLD_WATER_SHOCK',
      direction: 'down',
      impact: Math.round(ext.coldWater.thermalShockScore * 30 * (0.5 + 0.5 * ext.spThermalShockSensitivity)),
      label: ext.coldWater.reason ?? '동해 냉수대 열충격 저활성',
    });
  }

  const stagnation = clamp(ext.harborConstrictionIdx * (1 - ext.waterExchangeIdx), 0, 1);
  if (stagnation >= 0.35 && ext.spHarborTolerance < 0.7) {
    factors.push({
      code: 'HARBOR_STAGNATION',
      direction: 'down',
      impact: Math.round(stagnation * 24 * (1 - ext.spHarborTolerance)),
      label: '내항 정체로 물길 소통 저하',
    });
  } else if (ext.waterExchangeIdx >= 0.72) {
    factors.push({
      code: 'WATER_EXCHANGE_BOOST',
      direction: 'up',
      impact: Math.round((ext.waterExchangeIdx - 0.5) * 18),
      label: '외해 본류 소통 양호',
    });
  }

  if (ext.freshwaterPlumeIdx >= 0.3 && ext.dischargeAnomalyRatio >= 1.5) {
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

  if (ext.pressureDelta3h <= -1.2 && ext.spPressureDeltaPref < 0) {
    factors.push({
      code: 'BAROMETRIC_DROP',
      direction: 'up',
      impact: Math.round(Math.min(12, -ext.pressureDelta3h * 3.5)),
      label: '기압 하강 피딩 활성 시너지',
    });
  }

  if (ext.reefCue >= 0.65) {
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
  const dummyBite = {
    totalScore: biteScore,
    mulScore: 0,
    windScore: 0,
    tempScore: 0,
    timeScore: 0,
    windRelation: '등바람 (최적)' as const,
    verdict: '',
  };
  const dummyEnv = {
    totalScore: envScore,
    windScore: envScore,
    waveScore: envScore,
    currentScore: envScore,
    weatherScore: envScore,
    rainPenalty: 0,
    tempComfortPenalty: 0,
    windClass: 'TAILWIND' as const,
    windLabel: '',
    dominantPenalty: 'NONE' as const,
    isHazardOverride: envScore <= 35,
    windSpeedMs: 0,
    windGustMs: 0,
    waveHeightM: 0,
    wavePeriodS: 5,
    currentVelocityMs: 0,
  };
  const res = calculateFishingCondition(dummyEnv, dummyBite);
  return { conditionScore: res.conditionScore, isCapped: res.isCapped };
}

export function inferPointMl(
  bundle: ExFishMlBundle | null,
  input: MlPointEnvInput
): MlPointInferenceResult {
  const region = classifyKrCoastRegion(input.spot.lat, input.spot.lng);
  const selectedSpecies = selectActiveSpeciesForPoint({
    spot: input.spot,
    sst: input.marine.seaSurfaceTemp,
    targetDate: input.targetDate,
    depthM: input.hydro?.depthM ?? input.actualDepthM,
    favoriteSpecies: input.favoriteSpecies,
    candidateSpeciesPool: input.candidateSpeciesPool,
    maxActiveSpecies: input.maxActiveSpecies ?? 5,
  });

  const env = calculateEnvironmentScore(input.spot, input.weather, input.marine);
  const isFallback = bundle === null;

  const speciesResults: MlSpeciesInferenceResult[] = selectedSpecies.map((name) => {
    const ext = extractSpeciesFeatureVector(name, input);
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
        factors: explainSpeciesFactors(ext),
      };
    }

    const raw = predictRawFromBundle(bundle, ext.features, ext.region);
    let mlScore = clamp(Math.round(ext.detSpeciesScore + raw.deltaBiteRaw), 0, 100);
    let hitProb = raw.hitProb;

    // Ecological Guard 1: East Sea summer cold-water thermal shock damping
    if (ext.coldWater.isColdWaterShock) {
      const shockCap = Math.max(12, Math.round(ext.detSpeciesScore * ext.coldWater.bitePenaltyMultiplier));
      mlScore = Math.min(mlScore, shockCap);
      hitProb *= ext.coldWater.bitePenaltyMultiplier;
    }

    // Ecological Guard 2: Strict inactive day/night lock
    if (ext.isStrictlyInactive) {
      mlScore = Math.min(mlScore, 15);
      hitProb = Math.min(hitProb, 0.12);
    }

    // Ecological Guard 3: Survival limit water temp shock lock
    if (ext.isTempStress) {
      mlScore = Math.min(mlScore, 10);
      hitProb = Math.min(hitProb, 0.08);
    }

    return {
      speciesName: name,
      detScore: ext.detSpeciesScore,
      mlDeltaRaw: Math.round(raw.deltaBiteRaw * 100) / 100,
      mlScore,
      hitProbPct: Math.round(clamp(hitProb * 100, 1, 99)),
      isTempStress: ext.isTempStress,
      isStrictlyInactive: ext.isStrictlyInactive,
      isColdWaterShock: ext.coldWater.isColdWaterShock,
      factors: explainSpeciesFactors(ext),
    };
  });

  const detSorted = speciesResults.map((r) => r.detScore).sort((a, b) => b - a);
  const mlSorted = speciesResults.map((r) => r.mlScore).sort((a, b) => b - a);
  const detBiteScore = aggregateSpeciesBiteScore(detSorted);
  const mlBiteScore = isFallback ? detBiteScore : aggregateSpeciesBiteScore(mlSorted);

  const detCond = applySafetyCap(env.totalScore, detBiteScore);
  const mlCond = isFallback ? detCond : applySafetyCap(env.totalScore, mlBiteScore);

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
      impact: Math.max(5, Math.round((env.totalScore + mlBiteScore) * 0.5 - mlCond.conditionScore)),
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
    detBiteScore,
    mlBiteScore,
    detConditionScore: detCond.conditionScore,
    mlConditionScore: mlCond.conditionScore,
    envScore: env.totalScore,
    isSafetyCapped: mlCond.isCapped,
    isColdWaterShock,
    hitProbPct,
    topSpecies,
    speciesResults,
    topFactors,
  };
}
