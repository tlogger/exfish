/**
 * Pure TypeScript 온디바이스 ML 번들 및 추론 입출력 타입 정의
 * (Python ml/train/bundle_infer.py 와 1:1 스키마 일치)
 */
import type { CoastRegion } from '../../utils/speciesDatabase';
import type { JpEcoregion } from '../../data/jpSpeciesDatabase';
import type { FishingMethod, FishingSpot, MarineData, TideDayInfo, WeatherData } from '../../types';

export type MlCoastRegion = CoastRegion | JpEcoregion;

/**
 * 압축 트리 노드:
 * - Leaf:     [leafValue]
 * - Internal: [splitFeature, threshold, defaultLeftFlag(0|1), missingCode(0|1|2), leftNode, rightNode]
 *   missingCode: 0 = "None" (NaN treated as 0.0), 1 = "NaN", 2 = "Zero"
 */
export type CompactTreeNode =
  | [number]
  | [number, number, 0 | 1, 0 | 1 | 2, CompactTreeNode, CompactTreeNode];

export interface CompactGbdtModel {
  baseScore: number;
  trees: CompactTreeNode[];
}

export interface CompactResMlpModel {
  medians: number[];
  means: number[];
  stds: number[];
  W1: number[][];
  b1: number[];
  W2: number[][];
  b2: number[];
  Wskip: number[][];
  Wout: number[][];
  bout: number[];
}

export interface RegionalAdapter {
  deltaBias: number;
  logitScale: number;
  logitBias: number;
}

export interface ExFishMlBundle {
  schemaVersion: number;
  version: string;
  trainedAt: string;
  selectedStrategy: string;
  featureNames: string[];
  weights: {
    gbdt: number;
    resmlp: number;
  };
  gbdtDelta: CompactGbdtModel | null;
  gbdtHitLogit: CompactGbdtModel | null;
  resmlp: CompactResMlpModel | null;
  plattCalibration: {
    a: number;
    b: number;
  };
  regionalAdapters: Partial<Record<MlCoastRegion, RegionalAdapter>>;
  metrics: {
    rmse?: number;
    brier?: number;
    auc?: number;
    ece?: number;
    oracleBrier?: number;
    brierDelta?: number;
  };
}

export interface ExFishMlBundleMeta {
  version: string;
  schemaVersion: number;
  fileName: string;
  sha256: string;
  rawSha256?: string;
  rawBytes: number;
  gzipBytes: number;
  selectedStrategy: string;
  featureCount: number;
  metrics: ExFishMlBundle['metrics'];
  trainedAt: string;
}

export interface MlHydroContext {
  openness1000m?: number;
  harborConstrictionIdx?: number;
  waterExchangeIdx?: number;
  effectiveLocalCurrentMs?: number;
  freshwaterPlumeIdx?: number;
  dischargeAnomalyRatio?: number;
  depthM?: number;
  reefCue?: number;
}

export interface MlColdWaterContext {
  sstObsDelta24h?: number;
  sstObsMinusModel?: number;
  ekmanUpwellingIdx48h?: number;
}

export interface MlOptionalTackleContext {
  fishingMethod?: FishingMethod;
  castReachedBottom?: boolean;
}

export interface MlPointEnvInput {
  spot: FishingSpot;
  weather: WeatherData & { pop?: number };
  marine: MarineData;
  tide: TideDayInfo;
  targetDate?: Date;
  actualDepthM?: number;
  favoriteSpecies?: string[];
  candidateSpeciesPool?: string[];
  maxActiveSpecies?: number;
  hydro?: MlHydroContext;
  coldWater?: MlColdWaterContext;
  tackle?: MlOptionalTackleContext;
}

export interface MlFactorContribution {
  code:
    | 'COLD_WATER_SHOCK'
    | 'STORM_CORE_SUPPRESSION'
    | 'FLOOD_WASHOUT'
    | 'HEATWAVE_HYPOXIA'
    | 'WINTER_COLD_SNAP'
    | 'SURF_TURBULENCE'
    | 'HARBOR_STAGNATION'
    | 'WATER_EXCHANGE_BOOST'
    | 'FRESHWATER_PLUME'
    | 'BRACKISH_EDGE_BONUS'
    | 'BAROMETRIC_DROP'
    | 'REEF_STRUCTURE'
    | 'TEMP_STRESS_LOCK'
    | 'TIME_INACTIVE_LOCK'
    | 'SAFETY_CAP'
    | 'CURRENT_SHADOW_WAKE'
    | 'EDDY_SEAM_BONUS'
    | 'WIND_CURRENT_CHOP'
    | 'SHALLOW_WAVE_DISRUPTION'
    | 'LEEWARD_SHELTER'
    | 'HEADWIND_EXPOSURE'
    | 'SUBSTRATE_MATCH';
  direction: 'up' | 'down';
  impact: number;
  label: string;
}

export interface MlSpeciesInferenceResult {
  speciesName: string;
  detScore: number;
  mlDeltaRaw: number;
  mlScore: number;
  hitProbPct: number;
  isTempStress: boolean;
  isStrictlyInactive: boolean;
  isColdWaterShock: boolean;
  factors: MlFactorContribution[];
}

export interface MlPointInferenceResult {
  isFallback: boolean;
  bundleVersion: string | null;
  region: MlCoastRegion;
  selectedSpecies: string[];
  detBiteScore: number;
  mlBiteScore: number;
  detConditionScore: number;
  mlConditionScore: number;
  envScore: number;
  isSafetyCapped: boolean;
  isColdWaterShock: boolean;
  hitProbPct: number;
  topSpecies: MlSpeciesInferenceResult | null;
  speciesResults: MlSpeciesInferenceResult[];
  topFactors: MlFactorContribution[];
}
