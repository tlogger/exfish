/**
 * 45개 정규화 ML 피처 추출기 (Python ml/sim/features.py CANONICAL_FEATURE_NAMES 와 1:1 순서 일치)
 */
import { calculateSingleSpeciesScore } from '../../utils/biteScore';
import { calculateEnvironmentScore } from '../../utils/fishingCondition';
import { resolveCastCenterDeg } from '../../utils/spotComparison';
import { SPECIES_ENCYCLOPEDIA, type CoastRegion } from '../../utils/speciesDatabase';
import { computeColdWaterStress, type ColdWaterStressResult } from '../../utils/upwellingApi';
import { getRegionMonthPresence, getSpeciesEcologyVector } from '../ecology/speciesEcologyVectors';
import { classifyKrCoastRegion } from './speciesSelector';
import type { MlPointEnvInput } from './types';

export const REGION_TO_ID: Record<CoastRegion, number> = {
  WEST: 0,
  SOUTH: 1,
  EAST: 2,
  JEJU: 3,
};

export const CANONICAL_FEATURE_NAMES = [
  // Group A: Deterministic Prior (5)
  'det_species_score',
  'det_temp_ratio',
  'det_time_score',
  'det_current_score',
  'det_env_score',
  // Group B: Weather / Pressure / Precip / Solar (10)
  'air_temp_c',
  'wind_speed_ms',
  'wind_gust_ms',
  'rel_wind_cos',
  'pressure_msl_hpa',
  'pressure_delta_3h',
  'pressure_delta_6h',
  'precip_24h_mm',
  'precip_72h_mm',
  'cloud_cover_pct',
  // Group C: Marine / Tide / Cold-Water (10)
  'sst_c',
  'effective_water_temp_c',
  'wave_height_m',
  'wave_period_s',
  'current_vel_ms',
  'mul_number',
  'tide_norm_slope',
  'sst_obs_delta_24h',
  'ekman_upwelling_idx_48h',
  'cold_water_shock_score',
  // Group D: Hydro / Estuary / Terrain (8)
  'openness_1000m',
  'harbor_constriction_idx',
  'water_exchange_idx',
  'effective_local_current_ms',
  'freshwater_plume_idx',
  'discharge_anomaly_ratio',
  'depth_m',
  'reef_cue',
  // Group E: Temporal / Region (3)
  'month_sin',
  'month_cos',
  'region_id',
  // Group F: Species Ecology (7)
  'sp_region_month_prior',
  'sp_harbor_tolerance',
  'sp_exchange_sensitivity',
  'sp_turbidity_pref',
  'sp_salinity_sensitivity',
  'sp_thermal_shock_sensitivity',
  'sp_pressure_delta_pref',
  // Group G: Optional Tackle (nullable NaN, 2)
  'opt_method_affinity',
  'opt_cast_reached_bottom',
] as const;

export interface ExtractedSpeciesFeatures {
  features: number[];
  region: CoastRegion;
  detSpeciesScore: number;
  detTempRatio: number;
  detTimeScore: number;
  detEnvScore: number;
  isTempStress: boolean;
  isStrictlyInactive: boolean;
  coldWater: ColdWaterStressResult;
  harborConstrictionIdx: number;
  waterExchangeIdx: number;
  freshwaterPlumeIdx: number;
  dischargeAnomalyRatio: number;
  pressureDelta3h: number;
  reefCue: number;
  spHarborTolerance: number;
  spSalinitySensitivity: number;
  spTurbidityPref: number;
  spThermalShockSensitivity: number;
  spPressureDeltaPref: number;
}

function defaultDepth(spotType: MlPointEnvInput['spot']['spot_type'], actualDepthM?: number): number {
  if (typeof actualDepthM === 'number' && actualDepthM > 0) return actualDepthM;
  switch (spotType) {
    case 'ROCK':
      return 6.0;
    case 'BREAKWATER':
      return 7.0;
    case 'SEAWALL':
      return 5.0;
    case 'PIER':
      return 4.5;
    case 'BEACH':
      return 2.5;
    default:
      return 5.0;
  }
}

export function extractSpeciesFeatureVector(
  speciesName: string,
  input: MlPointEnvInput
): ExtractedSpeciesFeatures {
  const { spot, weather, marine, tide } = input;
  const now = input.targetDate ?? new Date();
  const hour = now.getHours();
  const month = now.getMonth() + 1;
  const region = classifyKrCoastRegion(spot.lat, spot.lng);
  const regionId = REGION_TO_ID[region];
  const depthM = input.hydro?.depthM ?? defaultDepth(spot.spot_type, input.actualDepthM);

  const species =
    SPECIES_ENCYCLOPEDIA[speciesName] ??
    SPECIES_ENCYCLOPEDIA['우럭'];
  const spVec = getSpeciesEcologyVector(species.name);

  const detSp = calculateSingleSpeciesScore(
    species,
    spot,
    weather,
    marine,
    tide,
    hour,
    month,
    now,
    input.actualDepthM ?? depthM
  );
  const detEnv = calculateEnvironmentScore(spot, weather, marine);

  // Extract normalized tide slope & current score aligned with biteScore.ts
  const phasePt =
    tide.hourlyCurve?.find((c) => ((c.hour % 24) + 24) % 24 === hour) ||
    tide.hourly72Curve?.find((c) => ((c.hour % 24) + 24) % 24 === hour);
  const tideNormSlope = phasePt?.normalizedSlope ?? 0;

  const detTempRatio = (detSp.subFactors?.tempPct ?? 0) / 100;
  const detTimeScore = Math.round(((detSp.subFactors?.timePct ?? 0) / 100) * 25);
  const detCurrentScore = Math.round(((detSp.subFactors?.tideCurrentPct ?? 0) / 100) * 25);

  const castCenter = resolveCastCenterDeg(spot);
  const relWindCos =
    castCenter !== null
      ? Math.cos(((castCenter - (weather.windDirection ?? 0)) * Math.PI) / 180)
      : 0;

  const sstObsDelta24h = input.coldWater?.sstObsDelta24h ?? 0;
  const sstObsMinusModel = input.coldWater?.sstObsMinusModel ?? sstObsDelta24h * 0.65;
  const ekmanUpwellingIdx48h = input.coldWater?.ekmanUpwellingIdx48h ?? 0;
  const coldWater = computeColdWaterStress({
    region,
    month,
    sstObsDelta24h,
    sstObsMinusModel,
    ekmanUpwellingIndex48h: ekmanUpwellingIdx48h,
  });

  const openness1000m = input.hydro?.openness1000m ?? 0.55;
  const harborConstrictionIdx = input.hydro?.harborConstrictionIdx ?? 0.35;
  const waterExchangeIdx = input.hydro?.waterExchangeIdx ?? 0.55;
  const curVel = marine.currentVelocity ?? 0.3;
  const effLocalCur =
    input.hydro?.effectiveLocalCurrentMs ?? curVel * (0.15 + 0.85 * waterExchangeIdx);
  const freshwaterPlumeIdx = input.hydro?.freshwaterPlumeIdx ?? 0;
  const dischargeAnomalyRatio = input.hydro?.dischargeAnomalyRatio ?? 1.0;
  const reefCue = input.hydro?.reefCue ?? (spot.spot_type === 'ROCK' ? 0.72 : spot.spot_type === 'BEACH' ? 0.15 : 0.45);

  const pressureMslHpa = weather.pressureMslHpa ?? weather.pressureHpa ?? 1013.25;
  const pressureDelta3h = weather.pressureDelta3h ?? 0;
  const pressureDelta6h = weather.pressureDelta6h ?? 0;
  const precip24hMm = weather.precip24hMm ?? 0;
  const precip72hMm = weather.precip72hMm ?? 0;
  const cloudCoverPct = weather.cloudCoverPct ?? 40;

  const angle = (2 * Math.PI * (month - 1)) / 12;
  const prior = getRegionMonthPresence(species.name, region, month);
  const spHarborTolerance = spVec?.harborTolerance ?? 0.5;
  const spExchangeSensitivity = spVec?.exchangeSensitivity ?? 0.2;
  const spTurbidityPref = spVec?.turbidityPref ?? 0.0;
  const spSalinitySensitivity = spVec?.salinitySensitivity ?? 0.5;
  const spThermalShockSensitivity = spVec?.thermalShockSensitivity ?? 0.6;
  const spPressureDeltaPref = spVec?.pressureDeltaPref ?? -0.2;

  const optMethodAffinity =
    input.tackle?.fishingMethod && spVec?.lureBaitAffinity
      ? (spVec.lureBaitAffinity[input.tackle.fishingMethod] ?? Number.NaN)
      : Number.NaN;
  const optCastReachedBottom =
    typeof input.tackle?.castReachedBottom === 'boolean'
      ? input.tackle.castReachedBottom
        ? 1
        : 0
      : Number.NaN;

  const features: number[] = [
    // Group A (5)
    detSp.score,
    detTempRatio,
    detTimeScore,
    detCurrentScore,
    detEnv.totalScore,
    // Group B (10)
    weather.temp ?? 18,
    weather.windSpeed ?? 0,
    weather.windGust ?? weather.windSpeed ?? 0,
    relWindCos,
    pressureMslHpa,
    pressureDelta3h,
    pressureDelta6h,
    precip24hMm,
    precip72hMm,
    cloudCoverPct,
    // Group C (10)
    marine.seaSurfaceTemp,
    detSp.effectiveTemp ?? marine.seaSurfaceTemp,
    marine.waveHeight ?? 0,
    marine.wavePeriod ?? 5,
    curVel,
    tide.mulNumber ?? 8,
    tideNormSlope,
    sstObsDelta24h,
    ekmanUpwellingIdx48h,
    coldWater.thermalShockScore,
    // Group D (8)
    openness1000m,
    harborConstrictionIdx,
    waterExchangeIdx,
    effLocalCur,
    freshwaterPlumeIdx,
    dischargeAnomalyRatio,
    depthM,
    reefCue,
    // Group E (3)
    Math.sin(angle),
    Math.cos(angle),
    regionId,
    // Group F (7)
    prior,
    spHarborTolerance,
    spExchangeSensitivity,
    spTurbidityPref,
    spSalinitySensitivity,
    spThermalShockSensitivity,
    spPressureDeltaPref,
    // Group G (2)
    optMethodAffinity,
    optCastReachedBottom,
  ];

  return {
    features,
    region,
    detSpeciesScore: detSp.score,
    detTempRatio,
    detTimeScore,
    detEnvScore: detEnv.totalScore,
    isTempStress: Boolean(detSp.subFactors?.isTempStress),
    isStrictlyInactive: Boolean(detSp.subFactors?.isStrictlyInactive),
    coldWater,
    harborConstrictionIdx,
    waterExchangeIdx,
    freshwaterPlumeIdx,
    dischargeAnomalyRatio,
    pressureDelta3h,
    reefCue,
    spHarborTolerance,
    spSalinitySensitivity,
    spTurbidityPref,
    spThermalShockSensitivity,
    spPressureDeltaPref,
  };
}
