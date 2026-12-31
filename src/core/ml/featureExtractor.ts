/**
 * 45개 정규화 ML 피처 추출기 (Python ml/sim/features.py CANONICAL_FEATURE_NAMES 와 1:1 순서 일치)
 * - 모든 필수 센서 입력(0..42)은 safeFinite()로 정제하여 NaN/Infinity 오염 원천 차단
 * - 선택 채비 피처(43..44)만 미입력 시 의도적으로 NaN 유지
 */
import { calculateSingleSpeciesScore } from '../../utils/biteScore';
import { calculateEnvironmentScore } from '../../utils/fishingCondition';
import { resolveCastCenterDeg } from '../../utils/spotComparison';
import { SPECIES_ENCYCLOPEDIA } from '../../utils/speciesDatabase';
import type { JpEcoregion } from '../../data/jpSpeciesDatabase';
import { computeColdWaterStress, type ColdWaterStressResult } from '../../utils/upwellingApi';
import { getRegionMonthPresence, getSpeciesEcologyVector } from '../ecology/speciesEcologyVectors';
import {
  getJpRegionMonthPresence,
  getJpSpeciesEcologyVector,
} from '../ecology/speciesEcologyVectorsJp';
import {
  classifyMlCoastRegion,
  findJpSpeciesEntry,
  jpEntryToSpeciesEcology,
} from './speciesSelector';
import type { MlCoastRegion, MlPointEnvInput } from './types';

export const REGION_TO_ID: Record<MlCoastRegion, number> = {
  WEST: 0,
  SOUTH: 1,
  EAST: 2,
  JEJU: 3,
  JP_NORTH: 4,
  JP_CENTRAL: 5,
  JP_WEST: 6,
  JP_OKINAWA: 7,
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
  region: MlCoastRegion;
  month: number;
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
  pressureMslHpa: number;
  pressureDelta3h: number;
  pressureDelta6h: number;
  precip72hMm: number;
  sstC: number;
  airTempC: number;
  sstObsDelta24h: number;
  waveHeightM: number;
  wavePeriodS: number;
  windGustMs: number;
  depthM: number;
  reefCue: number;
  spHarborTolerance: number;
  spSalinitySensitivity: number;
  spTurbidityPref: number;
  spThermalShockSensitivity: number;
  spPressureDeltaPref: number;
}

export function safeFinite(
  val: number | undefined | null,
  fallback: number,
  min = -Infinity,
  max = Infinity
): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function defaultDepth(spotType: MlPointEnvInput['spot']['spot_type'], actualDepthM?: number): number {
  if (typeof actualDepthM === 'number' && Number.isFinite(actualDepthM) && actualDepthM > 0) {
    return Math.max(0.5, Math.min(30, actualDepthM));
  }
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

export function sanitizeInputForMl(input: MlPointEnvInput): {
  safeWeather: MlPointEnvInput['weather'];
  safeMarine: MlPointEnvInput['marine'];
  safeTide: MlPointEnvInput['tide'];
  safeDepthM: number;
} {
  const w = input.weather;
  const m = input.marine;
  const t = input.tide;

  const airTemp = safeFinite(w.temp, 16, -25, 45);
  const windSpeed = safeFinite(w.windSpeed, 2.0, 0, 50);
  const windGust = Math.max(windSpeed, safeFinite(w.windGust, windSpeed, 0, 65));
  const windDir = ((safeFinite(w.windDirection, 0, -720, 720) % 360) + 360) % 360;
  const apparentTemp = safeFinite(w.apparentTemp, airTemp, -35, 50);
  const pressureMslHpa =
    typeof w.pressureMslHpa === 'number' && Number.isFinite(w.pressureMslHpa) && w.pressureMslHpa >= 850 && w.pressureMslHpa <= 1080
      ? w.pressureMslHpa
      : typeof w.pressureHpa === 'number' && Number.isFinite(w.pressureHpa) && w.pressureHpa >= 850 && w.pressureHpa <= 1080
      ? w.pressureHpa
      : 1013.25;

  const safeWeather: MlPointEnvInput['weather'] = {
    ...w,
    temp: airTemp,
    apparentTemp,
    humidity: safeFinite(w.humidity, 60, 0, 100),
    weatherCode: Math.round(safeFinite(w.weatherCode, 0, 0, 99)),
    windSpeed,
    windDirection: windDir,
    windGust,
    pressureHpa: pressureMslHpa,
    pressureMslHpa,
    pressureDelta3h: safeFinite(w.pressureDelta3h, 0, -20, 20),
    pressureDelta6h: safeFinite(w.pressureDelta6h, 0, -35, 35),
    precip1hMm: safeFinite(w.precip1hMm, 0, 0, 200),
    precip24hMm: safeFinite(w.precip24hMm, 0, 0, 500),
    precip72hMm: safeFinite(w.precip72hMm, 0, 0, 900),
    cloudCoverPct: safeFinite(w.cloudCoverPct, 40, 0, 100),
    shortwaveRadWm2: safeFinite(w.shortwaveRadWm2, 0, 0, 1500),
    pop: w.pop === undefined ? undefined : safeFinite(w.pop, 0, 0, 100),
  };

  const safeMarine: MlPointEnvInput['marine'] = {
    ...m,
    seaSurfaceTemp: safeFinite(m.seaSurfaceTemp, 16, -2, 36),
    waveHeight: safeFinite(m.waveHeight, 0.4, 0, 12),
    waveDirection: ((safeFinite(m.waveDirection, 0, -720, 720) % 360) + 360) % 360,
    wavePeriod: safeFinite(m.wavePeriod, 5.0, 1.0, 25),
    currentVelocity: safeFinite(m.currentVelocity, 0.25, 0, 5),
    currentDirection: ((safeFinite(m.currentDirection, 0, -720, 720) % 360) + 360) % 360,
  };

  const safeTide: MlPointEnvInput['tide'] = {
    ...t,
    mulNumber: Math.round(safeFinite(t.mulNumber, 8, 1, 15)),
    hourlyCurve: Array.isArray(t.hourlyCurve) ? t.hourlyCurve : [],
    hourly72Curve: Array.isArray(t.hourly72Curve) ? t.hourly72Curve : [],
  };

  const safeDepthM =
    typeof input.hydro?.depthM === 'number' && Number.isFinite(input.hydro.depthM) && input.hydro.depthM > 0
      ? Math.max(0.5, Math.min(30, input.hydro.depthM))
      : defaultDepth(input.spot.spot_type, input.actualDepthM);

  return { safeWeather, safeMarine, safeTide, safeDepthM };
}

export function extractSpeciesFeatureVector(
  speciesName: string,
  input: MlPointEnvInput
): ExtractedSpeciesFeatures {
  const { spot } = input;
  const { safeWeather, safeMarine, safeTide, safeDepthM } = sanitizeInputForMl(input);
  const now = input.targetDate ?? new Date();
  const hour = now.getHours();
  const month = now.getMonth() + 1;
  const geo = classifyMlCoastRegion(spot.lat, spot.lng);
  const region = geo.region;
  const regionId = REGION_TO_ID[region];
  const isJp = geo.waterDomain === 'JP';

  const jpEntry = isJp ? findJpSpeciesEntry(speciesName) : undefined;
  const species = isJp
    ? jpEntry
      ? jpEntryToSpeciesEcology(jpEntry)
      : {
          name: speciesName,
          scientificName: 'Actinopterygii sp.',
          category: 'PELAGIC' as const,
          categoryName: 'PELAGIC',
          description: speciesName,
          bottomType: 'MIXED' as const,
          bottomName: 'MIXED',
          activityPeriod: 'CREPUSCULAR' as const,
          activityName: 'CREPUSCULAR',
          tempRange: { min: 10, optMin: 15, optMax: 23, max: 28 },
          peakMonths: [4, 5, 6, 9, 10, 11],
          currentPref: 'MODERATE' as const,
          currentPrefName: 'MODERATE',
          waterLayer: 'MID' as const,
          recommendedBait: '',
        }
    : SPECIES_ENCYCLOPEDIA[speciesName] ?? SPECIES_ENCYCLOPEDIA['우럭'];
  const spVec = isJp
    ? jpEntry
      ? getJpSpeciesEcologyVector(jpEntry.canonicalId)
      : undefined
    : getSpeciesEcologyVector(species.name);

  const detSp = calculateSingleSpeciesScore(
    species,
    spot,
    safeWeather,
    safeMarine,
    safeTide,
    hour,
    month,
    now,
    safeFinite(input.actualDepthM, safeDepthM, 0.5, 30)
  );
  const detEnv = calculateEnvironmentScore(spot, safeWeather, safeMarine);

  const phasePt =
    safeTide.hourlyCurve.find((c) => ((c.hour % 24) + 24) % 24 === hour) ||
    safeTide.hourly72Curve.find((c) => ((c.hour % 24) + 24) % 24 === hour);
  const tideNormSlope = safeFinite(phasePt?.normalizedSlope, 0, -1, 1);

  const detTempRatio = safeFinite((detSp.subFactors?.tempPct ?? 0) / 100, 0, 0, 1);
  const detTimeScore = Math.round(safeFinite(((detSp.subFactors?.timePct ?? 0) / 100) * 25, 0, 0, 25));
  const detCurrentScore = Math.round(safeFinite(((detSp.subFactors?.tideCurrentPct ?? 0) / 100) * 25, 0, 0, 25));

  const castCenter = resolveCastCenterDeg(spot);
  const relWindCos =
    castCenter !== null
      ? Math.cos(((castCenter - safeWeather.windDirection) * Math.PI) / 180)
      : 0;

  const sstObsDelta24h = safeFinite(input.coldWater?.sstObsDelta24h, 0, -15, 15);
  const sstObsMinusModel = safeFinite(input.coldWater?.sstObsMinusModel, sstObsDelta24h * 0.65, -15, 15);
  const ekmanUpwellingIdx48h = isJp
    ? 0
    : safeFinite(input.coldWater?.ekmanUpwellingIdx48h, 0, 0, 10);
  const coldWater = computeColdWaterStress({
    region: isJp ? 'SOUTH' : (region as 'WEST' | 'SOUTH' | 'EAST' | 'JEJU'),
    month,
    sstObsDelta24h,
    sstObsMinusModel,
    ekmanUpwellingIndex48h: ekmanUpwellingIdx48h,
  });

  const openness1000m = safeFinite(input.hydro?.openness1000m, 0.55, 0, 1);
  const harborConstrictionIdx = safeFinite(input.hydro?.harborConstrictionIdx, 0.35, 0, 1);
  const waterExchangeIdx = safeFinite(input.hydro?.waterExchangeIdx, 0.55, 0, 1);
  const curVel = safeMarine.currentVelocity;
  const effLocalCur = safeFinite(
    input.hydro?.effectiveLocalCurrentMs,
    curVel * (0.15 + 0.85 * waterExchangeIdx),
    0,
    5
  );
  const freshwaterPlumeIdx = safeFinite(input.hydro?.freshwaterPlumeIdx, 0, 0, 1);
  const dischargeAnomalyRatio = safeFinite(input.hydro?.dischargeAnomalyRatio, 1.0, 0, 20);
  const reefCue = safeFinite(
    input.hydro?.reefCue,
    spot.spot_type === 'ROCK' ? 0.72 : spot.spot_type === 'BEACH' ? 0.15 : 0.45,
    0,
    1
  );

  const pressureMslHpa = safeWeather.pressureMslHpa ?? 1013.25;
  const pressureDelta3h = safeWeather.pressureDelta3h ?? 0;
  const pressureDelta6h = safeWeather.pressureDelta6h ?? 0;
  const precip24hMm = safeWeather.precip24hMm ?? 0;
  const precip72hMm = safeWeather.precip72hMm ?? 0;
  const cloudCoverPct = safeWeather.cloudCoverPct ?? 40;

  const angle = (2 * Math.PI * (month - 1)) / 12;
  const prior = isJp
    ? jpEntry
      ? getJpRegionMonthPresence(jpEntry.canonicalId, region as JpEcoregion, month)
      : 0.35
    : getRegionMonthPresence(species.name, region as 'WEST' | 'SOUTH' | 'EAST' | 'JEJU', month);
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

  const detSpeciesScore = safeFinite(detSp.score, 0, 0, 100);
  const detEnvScore = safeFinite(detEnv.totalScore, 0, 0, 100);
  const effTemp = safeFinite(detSp.effectiveTemp, safeMarine.seaSurfaceTemp, -2, 36);

  const features: number[] = [
    // Group A (5)
    detSpeciesScore,
    detTempRatio,
    detTimeScore,
    detCurrentScore,
    detEnvScore,
    // Group B (10)
    safeWeather.temp,
    safeWeather.windSpeed,
    safeWeather.windGust,
    relWindCos,
    pressureMslHpa,
    pressureDelta3h,
    pressureDelta6h,
    precip24hMm,
    precip72hMm,
    cloudCoverPct,
    // Group C (10)
    safeMarine.seaSurfaceTemp,
    effTemp,
    safeMarine.waveHeight,
    safeMarine.wavePeriod,
    curVel,
    safeTide.mulNumber,
    tideNormSlope,
    sstObsDelta24h,
    ekmanUpwellingIdx48h,
    safeFinite(coldWater.thermalShockScore, 0, 0, 1),
    // Group D (8)
    openness1000m,
    harborConstrictionIdx,
    waterExchangeIdx,
    effLocalCur,
    freshwaterPlumeIdx,
    dischargeAnomalyRatio,
    safeDepthM,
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
    month,
    detSpeciesScore,
    detTempRatio,
    detTimeScore,
    detEnvScore,
    isTempStress: Boolean(detSp.subFactors?.isTempStress),
    isStrictlyInactive: Boolean(detSp.subFactors?.isStrictlyInactive),
    coldWater,
    harborConstrictionIdx,
    waterExchangeIdx,
    freshwaterPlumeIdx,
    dischargeAnomalyRatio,
    pressureMslHpa,
    pressureDelta3h,
    pressureDelta6h,
    precip72hMm,
    sstC: safeMarine.seaSurfaceTemp,
    airTempC: safeWeather.temp,
    sstObsDelta24h,
    waveHeightM: safeMarine.waveHeight,
    wavePeriodS: safeMarine.wavePeriod,
    windGustMs: safeWeather.windGust,
    depthM: safeDepthM,
    reefCue,
    spHarborTolerance,
    spSalinitySensitivity,
    spTurbidityPref,
    spThermalShockSensitivity,
    spPressureDeltaPref,
  };
}
