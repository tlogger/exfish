import fs from 'node:fs';
import path from 'node:path';
import { SPECIES_ENCYCLOPEDIA } from '../src/utils/speciesDatabase';
import {
  aggregateSpeciesBiteScore,
  calculateSingleSpeciesScore,
  calculateSmoothTempScore,
  estimateTargetWaterTemp,
  evaluateDayNightFeeding,
  evaluateTurbidityEffect,
} from '../src/utils/biteScore';
import {
  calculateEnvironmentScore,
  calculateFishingCondition,
} from '../src/utils/fishingCondition';
import type {
  BiteScoreBreakdown,
  FishingSpot,
  MarineData,
  SpotType,
  TideDayInfo,
  WeatherData,
} from '../src/types';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function randRange(rng: () => number, min: number, max: number, decimals = 2): number {
  const v = min + rng() * (max - min);
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

const REGIONS = ['WEST', 'SOUTH', 'EAST', 'JEJU'] as const;
const SPOT_TYPES: SpotType[] = ['ROCK', 'SEAWALL', 'BREAKWATER', 'BEACH', 'PIER'];
const WEATHER_CODES = [0, 1, 51, 55, 61, 63, 65, 80, 82, 95] as const;
const TIDE_STATES = ['들물', '날물', '물돌이(정조)'] as const;

function sampleCoordForRegion(rng: () => number, region: (typeof REGIONS)[number]): { lat: number; lng: number } {
  // Exact inverse of biteScore.ts region classification rules
  if (region === 'JEJU') {
    return { lat: randRange(rng, 33.15, 33.55, 4), lng: randRange(rng, 126.15, 126.98, 4) };
  }
  if (region === 'EAST') {
    return { lat: randRange(rng, 35.35, 38.2, 4), lng: randRange(rng, 128.95, 129.55, 4) };
  }
  if (region === 'WEST') {
    return { lat: randRange(rng, 34.55, 37.6, 4), lng: randRange(rng, 125.9, 126.8, 4) };
  }
  // SOUTH
  return { lat: randRange(rng, 34.05, 35.15, 4), lng: randRange(rng, 127.0, 129.1, 4) };
}

export async function main(): Promise<void> {
  const root = process.cwd();
  const speciesOutPath = path.join(root, 'ml', 'data', 'species_encyclopedia_kr.json');
  const goldenOutPath = path.join(root, 'ml', 'tests', 'fixtures', 'det_golden_1000.json');

  fs.mkdirSync(path.dirname(speciesOutPath), { recursive: true });
  fs.mkdirSync(path.dirname(goldenOutPath), { recursive: true });

  // 1. Export SPECIES_ENCYCLOPEDIA SSOT
  fs.writeFileSync(speciesOutPath, JSON.stringify(SPECIES_ENCYCLOPEDIA, null, 2), 'utf8');

  const speciesNames = Object.keys(SPECIES_ENCYCLOPEDIA);
  const rng = mulberry32(20261231);
  const N = 1000;
  const vectors: any[] = [];

  for (let i = 0; i < N; i++) {
    // Guarantee every species and region appears evenly before random draws
    const speciesName = i < speciesNames.length * 4 ? speciesNames[i % speciesNames.length] : pick(rng, speciesNames);
    const region = REGIONS[i % REGIONS.length];
    const species = SPECIES_ENCYCLOPEDIA[speciesName];
    const { lat, lng } = sampleCoordForRegion(rng, region);
    const spotType = pick(rng, SPOT_TYPES);

    const month = 1 + (i % 12); // 1..12
    const day = 1 + Math.floor(rng() * 28);
    const hour = Math.floor(rng() * 24); // 0..23
    const targetDate = new Date(2025, month - 1, day, hour, 30, 0, 0);
    const timestampMs = targetDate.getTime();

    const hasArc = rng() < 0.8;
    const castingStartDeg = hasArc ? Math.floor(rng() * 360) : undefined;
    const castingEndDeg = hasArc ? (castingStartDeg! + 30 + Math.floor(rng() * 120)) % 360 : undefined;
    const hasLegacyDirs = !hasArc && rng() < 0.5;
    const castingDirections = hasLegacyDirs ? [pick(rng, ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'])] : undefined;

    const useActualDepth = rng() < 0.7;
    const actualDepthM = useActualDepth ? randRange(rng, 2.0, 22.0, 1) : undefined;
    const effectiveDepthM =
      actualDepthM !== undefined && actualDepthM > 0
        ? actualDepthM
        : spotType === 'ROCK'
          ? 6.0
          : spotType === 'BREAKWATER'
            ? 7.0
            : spotType === 'SEAWALL'
              ? 5.0
              : spotType === 'PIER'
                ? 4.5
                : spotType === 'BEACH'
                  ? 2.5
                  : 5.0;

    const sst = randRange(rng, 0.0, 32.0, 1);
    const waveHeight = randRange(rng, 0.0, 2.5, 2);
    const wavePeriod = randRange(rng, 3.0, 12.0, 1);
    const currentVel = randRange(rng, 0.0, 1.2, 2);
    const windSpeed = randRange(rng, 0.0, 15.0, 1);
    const windDirection = Math.floor(rng() * 360);
    const windGust = Math.round((windSpeed + randRange(rng, 0.0, 5.0, 1)) * 10) / 10;
    const weatherCode = pick(rng, WEATHER_CODES);
    const apparentTemp = randRange(rng, -5.0, 38.0, 1);
    const temp = randRange(rng, -3.0, 36.0, 1);
    const pop = rng() < 0.6 ? Math.floor(rng() * 101) : undefined;
    const mulNumber = 1 + Math.floor(rng() * 15);
    const tideStateText = pick(rng, TIDE_STATES);
    const normalizedSlope =
      tideStateText === '물돌이(정조)' ? randRange(rng, -0.15, 0.15, 2) : randRange(rng, 0.1, 1.0, 2);

    const spot: FishingSpot = {
      id: `gold-${i}`,
      user_id: 'gold',
      author_name: 'gold',
      is_public: true,
      name: `Gold ${i}`,
      spot_type: spotType,
      lat,
      lng,
      directions: '',
      photo_urls: [],
      fishing_methods: ['LURE'],
      target_species: [speciesName],
      casting_start_deg: castingStartDeg,
      casting_end_deg: castingEndDeg,
      casting_directions: castingDirections,
      created_at: '2025-01-01T00:00:00Z',
    };

    const weather: WeatherData & { pop?: number } = {
      temp,
      apparentTemp,
      humidity: 60,
      weatherCode,
      weatherText: '',
      windSpeed,
      windDirection,
      windGust,
      pop,
      hourly: { time: [], temp: [], windSpeed: [], windDirection: [], pop: [] },
    };

    const marine: MarineData = {
      seaSurfaceTemp: sst,
      waveHeight,
      waveDirection: windDirection,
      wavePeriod,
      currentVelocity: currentVel,
      currentDirection: (windDirection + 90) % 360,
    };

    const tide: TideDayInfo = {
      lunarDateStr: '',
      mulText: `${mulNumber}물`,
      mulNumber,
      highTides: [],
      lowTides: [],
      hourlyCurve: [
        {
          hour,
          timeStr: `${String(hour).padStart(2, '0')}:00`,
          height: 300,
          stateText: tideStateText,
          normalizedSlope,
        },
      ],
      hourly72Curve: [],
      threeDays: [],
      sunrise: '06:00',
      sunset: '18:00',
      dawn: '05:30',
      dusk: '18:30',
    };

    const eff = estimateTargetWaterTemp(sst, species.waterLayer, effectiveDepthM, month, region);
    const tempRes = calculateSmoothTempScore(eff.effectiveTemp, species.tempRange);
    const timeRes = evaluateDayNightFeeding(species, targetDate, lat, lng, hour, effectiveDepthM);
    const turbRes = evaluateTurbidityEffect(species, tide, currentVel, region);
    const spScore = calculateSingleSpeciesScore(
      species,
      spot,
      weather,
      marine,
      tide,
      hour,
      month,
      targetDate,
      actualDepthM
    );

    const env = calculateEnvironmentScore(spot, weather, marine);
    const mockBite: BiteScoreBreakdown = {
      totalScore: spScore.score,
      mulScore: 0,
      windScore: 0,
      tempScore: 0,
      timeScore: 0,
      windRelation: '등바람 (최적)',
      verdict: '',
      topSpecies: spScore,
      topSpeciesSubFactors: spScore.subFactors,
    };
    const cond = calculateFishingCondition(env, mockBite);

    vectors.push({
      id: i,
      input: {
        speciesName,
        region,
        spotType,
        lat,
        lng,
        timestampMs,
        localHour: hour,
        localMonth: month,
        castingStartDeg: castingStartDeg ?? null,
        castingEndDeg: castingEndDeg ?? null,
        castingDirections: castingDirections ?? null,
        actualDepthM: actualDepthM ?? null,
        sst,
        waveHeight,
        wavePeriod,
        currentVel,
        windSpeed,
        windDirection,
        windGust,
        weatherCode,
        apparentTemp,
        temp,
        pop: pop ?? null,
        mulNumber,
        tideStateText,
        normalizedSlope,
      },
      expected: {
        effectiveTemp: eff.effectiveTemp,
        isBottomCorrected: eff.isBottomCorrected,
        tempScore: tempRes.score,
        tempRatio: tempRes.ratio,
        isTempStress: tempRes.isStress,
        timeScore: timeRes.timeScore,
        isStrictlyInactive: timeRes.isStrictlyInactiveTime,
        isGoldenFeeding: timeRes.isGoldenFeeding,
        turbidityDelta: turbRes.delta,
        speciesScore: spScore.score,
        envTotalScore: env.totalScore,
        envWindScore: env.windScore,
        envWaveScore: env.waveScore,
        envCurrentScore: env.currentScore,
        envWeatherScore: env.weatherScore,
        envIsHazard: env.isHazardOverride,
        conditionScore: cond.conditionScore,
        conditionIsCapped: cond.isCapped,
      },
    });
  }

  const aggInputs: number[][] = [
    [],
    [82],
    [90, 80],
    [15, 25],
    [92, 85, 78, 12, 8],
    [95, 88, 60, 40, 20],
    [80, 45, 25, 10],
    [29, 25, 18, 12],
    [100, 100, 100, 100],
    [0, 0, 0],
    [30, 30, 30, 10],
    [85, 70, 55, 35, 30],
    [77, 66, 55],
    [10, 8, 5, 2],
    [50, 40],
    [60, 30, 29, 28],
    [88, 86, 84, 82, 80, 78],
    [45, 15, 10],
    [99, 1, 1, 1],
    [33, 32, 31, 30],
  ];
  const aggCases = aggInputs.map((scores) => ({
    scores,
    expected: aggregateSpeciesBiteScore(scores),
  }));

  fs.writeFileSync(
    goldenOutPath,
    JSON.stringify({ count: vectors.length, vectors, aggCases }, null, 2),
    'utf8'
  );

  console.log(
    `Exported ${speciesNames.length} species -> ml/data/species_encyclopedia_kr.json and ${vectors.length} golden vectors + ${aggCases.length} agg cases -> ml/tests/fixtures/det_golden_1000.json`
  );
}
