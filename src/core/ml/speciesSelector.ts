/**
 * 포인트별 상위 4~6개 활성·대상 어종 압축기 (비대상·비활성 어종 점수 희석 방지)
 */
import type { FishingSpot } from '../../types';
import {
  JP_SPECIES_DATABASE,
  type JpEcoregion,
  type JpSpeciesEntry,
} from '../../data/jpSpeciesDatabase';
import {
  calculateSmoothTempScore,
  estimateTargetWaterTemp,
  evaluateDayNightFeeding,
  getKrRegionalSpeciesNames,
} from '../../utils/biteScore';
import {
  SPECIES_ENCYCLOPEDIA,
  type CoastRegion,
  type SpeciesEcology,
} from '../../utils/speciesDatabase';
import { resolveRegionByCoord } from '../config/countryManifest';
import { getRegionMonthPresence } from '../ecology/speciesEcologyVectors';
import { getJpRegionMonthPresence } from '../ecology/speciesEcologyVectorsJp';
import { resolveJpEcoregion } from '../ecology/speciesRegistry';
import type { MlCoastRegion } from './types';

export interface SelectActiveSpeciesInput {
  spot: Pick<FishingSpot, 'lat' | 'lng' | 'spot_type' | 'target_species'>;
  sst: number;
  targetDate?: Date;
  depthM?: number;
  favoriteSpecies?: string[];
  candidateSpeciesPool?: string[];
  maxActiveSpecies?: number;
  minRegionMonthPrior?: number;
}

export function classifyKrCoastRegion(lat: number, lng: number): CoastRegion {
  if (lat < 33.6) return 'JEJU';
  if (lng > 128.8 && lat > 35.2) return 'EAST';
  if (lng < 126.9 && lat > 34.4) return 'WEST';
  return 'SOUTH';
}

export function classifyMlCoastRegion(
  lat: number,
  lng: number
): { waterDomain: 'KR' | 'JP'; region: MlCoastRegion } {
  const domain = resolveRegionByCoord(lat, lng);
  if (domain === 'JP') {
    return { waterDomain: 'JP', region: resolveJpEcoregion(lat) };
  }
  return { waterDomain: 'KR', region: classifyKrCoastRegion(lat, lng) };
}

export function findJpSpeciesEntry(nameOrId: string): JpSpeciesEntry | undefined {
  const trimmed = nameOrId.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  return JP_SPECIES_DATABASE.find(
    (entry) =>
      entry.canonicalId === lower ||
      entry.scientificName.toLowerCase() === lower ||
      entry.names.ja === trimmed ||
      entry.names.en.toLowerCase() === lower ||
      entry.names.ko === trimmed ||
      entry.aliases.some((a) => a.toLowerCase() === lower)
  );
}

export function jpEntryToSpeciesEcology(entry: JpSpeciesEntry): SpeciesEcology {
  return {
    name: entry.names.ja,
    scientificName: entry.scientificName,
    category: entry.category,
    categoryName: entry.category,
    description: entry.names.en,
    bottomType: entry.bottomType,
    bottomName: entry.bottomType,
    activityPeriod: entry.activityPeriod,
    activityName: entry.activityPeriod,
    tempRange: entry.tempRange,
    peakMonths: entry.peakMonths,
    currentPref: entry.currentPref,
    currentPrefName: entry.currentPref,
    waterLayer: entry.waterLayer,
    recommendedBait: entry.recommendedRig,
  };
}

function defaultDepthForSpotType(spotType?: FishingSpot['spot_type']): number {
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

/**
 * 1) 사용자 지정 대상어종(favoriteSpecies) 모드: 선택된 어종만(최대 6종) 반환.
 * 2) 자동 모드: 해역×월 출현확률 >= 0.15 + 수온 생존 + 일중 활동 시간대 게이트를 통과한
 *    상위 4~6개(기본 5종, 최대 6종) 활성 어종을 반환.
 */
export function selectActiveSpeciesForPoint(input: SelectActiveSpeciesInput): string[] {
  const maxSpecies = Math.max(1, Math.min(6, input.maxActiveSpecies ?? 5));
  const targetDate = input.targetDate ?? new Date();
  const month = targetDate.getMonth() + 1;
  const hour = targetDate.getHours();
  const geo = classifyMlCoastRegion(input.spot.lat, input.spot.lng);
  const depthM =
    typeof input.depthM === 'number' && input.depthM > 0
      ? input.depthM
      : defaultDepthForSpotType(input.spot.spot_type);
  const minPrior = input.minRegionMonthPrior ?? 0.15;

  // 0. JP 수역 완전 분리 분기 (절대 KR SPECIES_ENCYCLOPEDIA / '우럭' 참조 금지)
  if (geo.waterDomain === 'JP') {
    const jpRegion = geo.region as JpEcoregion;

    if (input.favoriteSpecies && input.favoriteSpecies.length > 0) {
      const validJp: string[] = [];
      const seen = new Set<string>();
      for (const raw of input.favoriteSpecies) {
        const entry = findJpSpeciesEntry(raw);
        if (entry && !seen.has(entry.canonicalId)) {
          seen.add(entry.canonicalId);
          validJp.push(entry.names.ja);
        }
      }
      if (validJp.length > 0) {
        return validJp.slice(0, Math.min(6, Math.max(maxSpecies, validJp.length)));
      }
    }

    const poolEntries: JpSpeciesEntry[] =
      input.candidateSpeciesPool && input.candidateSpeciesPool.length > 0
        ? Array.from(
            new Map(
              input.candidateSpeciesPool
                .map((n) => findJpSpeciesEntry(n))
                .filter((e): e is JpSpeciesEntry => Boolean(e))
                .map((e) => [e.canonicalId, e])
            ).values()
          )
        : JP_SPECIES_DATABASE.filter((e) => e.ecoregions.includes(jpRegion));

    const sourceEntries = poolEntries.length > 0 ? poolEntries : JP_SPECIES_DATABASE;
    const pinnedSet = new Set(
      (input.spot.target_species ?? [])
        .map((n) => findJpSpeciesEntry(n)?.canonicalId)
        .filter((id): id is string => Boolean(id))
    );

    const scoredJp = sourceEntries.map((entry) => {
      const prior = getJpRegionMonthPresence(entry.canonicalId, jpRegion, month);
      const { effectiveTemp } = estimateTargetWaterTemp(
        input.sst,
        entry.waterLayer,
        depthM,
        month,
        'SOUTH'
      );
      const tempRes = calculateSmoothTempScore(effectiveTemp, entry.tempRange);
      const timeRes = evaluateDayNightFeeding(
        jpEntryToSpeciesEcology(entry),
        targetDate,
        input.spot.lat,
        input.spot.lng,
        hour,
        depthM
      );
      const isPinned = pinnedSet.has(entry.canonicalId);
      const eligible = prior >= minPrior && !tempRes.isStress && !timeRes.isStrictlyInactiveTime;
      const rankScore =
        prior * 50 +
        tempRes.ratio * 35 +
        (timeRes.timeScore / 25) * 20 +
        (isPinned ? 8 : 0) -
        (tempRes.isStress ? 60 : 0) -
        (timeRes.isStrictlyInactiveTime ? 40 : 0);
      return {
        name: entry.names.ja,
        prior,
        eligible,
        isTempStress: tempRes.isStress,
        rankScore,
      };
    });

    scoredJp.sort((a, b) => b.rankScore - a.rankScore);
    const eligibleNames = scoredJp.filter((s) => s.eligible).map((s) => s.name);
    if (eligibleNames.length >= 4) {
      return eligibleNames.slice(0, Math.min(6, Math.max(4, maxSpecies)));
    }
    const nonStressNames = scoredJp.filter((s) => !s.isTempStress && s.prior >= 0.08).map((s) => s.name);
    if (nonStressNames.length >= 4) {
      return Array.from(new Set([...eligibleNames, ...nonStressNames])).slice(
        0,
        Math.min(6, Math.max(4, maxSpecies))
      );
    }
    return scoredJp.map((s) => s.name).slice(0, Math.min(6, Math.max(1, maxSpecies)));
  }

  const region = geo.region as CoastRegion;

  // 1. 사용자 지정 대상어종 모드
  if (input.favoriteSpecies && input.favoriteSpecies.length > 0) {
    const valid = Array.from(
      new Set(
        input.favoriteSpecies
          .map((name) => name.trim())
          .filter((name) => Boolean(SPECIES_ENCYCLOPEDIA[name]))
      )
    );
    if (valid.length > 0) {
      return valid.slice(0, Math.min(6, Math.max(maxSpecies, valid.length)));
    }
  }

  // 2. 자동 후보 풀 구성
  const rawPool =
    input.candidateSpeciesPool && input.candidateSpeciesPool.length > 0
      ? input.candidateSpeciesPool
      : [
          ...(input.spot.target_species ?? []),
          ...getKrRegionalSpeciesNames(input.spot.lat, input.spot.lng),
        ];

  const uniquePool = Array.from(new Set(rawPool.filter((n) => Boolean(SPECIES_ENCYCLOPEDIA[n]))));
  if (uniquePool.length === 0) {
    return getKrRegionalSpeciesNames(input.spot.lat, input.spot.lng).slice(0, maxSpecies);
  }

  const scored = uniquePool.map((name) => {
    const sp = SPECIES_ENCYCLOPEDIA[name];
    const prior = getRegionMonthPresence(name, region, month);
    const { effectiveTemp } = estimateTargetWaterTemp(
      input.sst,
      sp.waterLayer,
      depthM,
      month,
      region
    );
    const tempRes = calculateSmoothTempScore(effectiveTemp, sp.tempRange);
    const timeRes = evaluateDayNightFeeding(sp, targetDate, input.spot.lat, input.spot.lng, hour, depthM);
    const isPinned = (input.spot.target_species ?? []).includes(name);

    const eligible =
      prior >= minPrior && !tempRes.isStress && !timeRes.isStrictlyInactiveTime;
    const rankScore =
      prior * 50 +
      tempRes.ratio * 35 +
      (timeRes.timeScore / 25) * 20 +
      (isPinned ? 8 : 0) -
      (tempRes.isStress ? 60 : 0) -
      (timeRes.isStrictlyInactiveTime ? 40 : 0);

    return {
      name,
      prior,
      eligible,
      isTempStress: tempRes.isStress,
      isInactive: timeRes.isStrictlyInactiveTime,
      rankScore,
    };
  });

  scored.sort((a, b) => b.rankScore - a.rankScore);

  const eligibleNames = scored.filter((s) => s.eligible).map((s) => s.name);
  if (eligibleNames.length >= 4) {
    return eligibleNames.slice(0, Math.min(6, Math.max(4, maxSpecies)));
  }

  // Fallback Tier 1: relax strictly inactive gate before stress gate
  const nonStressNames = scored.filter((s) => !s.isTempStress && s.prior >= 0.08).map((s) => s.name);
  if (nonStressNames.length >= 4) {
    const merged = Array.from(new Set([...eligibleNames, ...nonStressNames]));
    return merged.slice(0, Math.min(6, Math.max(4, maxSpecies)));
  }

  // Fallback Tier 2: return top scored regardless of stress so result is never empty
  const topFallback = scored.map((s) => s.name).slice(0, Math.min(6, Math.max(1, maxSpecies)));
  return topFallback;
}
