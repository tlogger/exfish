import { SPECIES_ENCYCLOPEDIA, type SpeciesEcology } from '../../utils/speciesDatabase';
import { resolveRegionByCoord, type UiLocale } from '../config/countryManifest';
import { JP_SPECIES_DATABASE, type JpEcoregion, type JpSpeciesEntry } from '../../data/jpSpeciesDatabase';
import type { SpotType } from '../../types';

export interface CanonicalSpeciesProfile {
  canonicalId: string;
  scientificName: string;
  displayName: string;
  tempRange: {
    min: number;
    optMin: number;
    optMax: number;
    max: number;
  };
  peakMonths: number[];
  category: SpeciesEcology['category'];
  currentPref: SpeciesEcology['currentPref'];
  activityPeriod: SpeciesEcology['activityPeriod'];
}

/**
 * 미확인/미등록 어종용 중립 폴백 프로필 (한국 '우럭' 하드코딩 폴백 대체)
 */
export const NEUTRAL_FALLBACK_SPECIES: CanonicalSpeciesProfile = {
  canonicalId: 'neutral_coastal_fish',
  scientificName: 'Actinopterygii sp.',
  displayName: 'Unspecified',
  tempRange: { min: 10, optMin: 15, optMax: 23, max: 28 },
  peakMonths: [4, 5, 6, 9, 10, 11],
  category: 'PELAGIC',
  currentPref: 'MODERATE',
  activityPeriod: 'CREPUSCULAR',
};

export function normalizeScientificId(scientificName: string): string {
  return scientificName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function resolveJpEcoregion(lat: number): JpEcoregion {
  if (lat >= 38.0) return 'JP_NORTH';
  if (lat >= 34.5) return 'JP_CENTRAL';
  if (lat >= 30.0) return 'JP_WEST';
  return 'JP_OKINAWA';
}

const KR_ALIAS_TO_CANONICAL_NAME: Record<string, string> = {
  '풀치(갈치)': '갈치',
  풀치: '갈치',
  방어: '방어',
  부시리: '부시리',
  シーバス: '농어',
  スズキ: '농어',
  マアジ: '전갱이',
  アジ: '전갱이',
  メバル: '볼락',
  アオリイカ: '무늬오징어',
  ヒラメ: '광어',
  クロソイ: '우럭',
  タチウオ: '갈치',
  クロダイ: '감성돔',
  チヌ: '감성돔',
};

export function resolveCanonicalSpeciesId(
  nameOrId: string,
  jpPack?: JpSpeciesEntry[]
): string | null {
  const trimmed = nameOrId.trim();
  if (!trimmed) return null;

  // 1. Check JP pack directly (canonicalId, scientificName, names, aliases)
  if (jpPack && jpPack.length > 0) {
    const lower = trimmed.toLowerCase();
    for (const entry of jpPack) {
      if (
        entry.canonicalId === lower ||
        entry.scientificName.toLowerCase() === lower ||
        entry.names.ja === trimmed ||
        entry.names.en.toLowerCase() === lower ||
        entry.names.ko === trimmed ||
        entry.aliases.some((a) => a.toLowerCase() === lower)
      ) {
        return entry.canonicalId;
      }
    }
  }

  // 2. Check KR encyclopedia & alias map
  const mappedKr = KR_ALIAS_TO_CANONICAL_NAME[trimmed] ?? trimmed;
  const krEntry = SPECIES_ENCYCLOPEDIA[mappedKr];
  if (krEntry?.scientificName) {
    return normalizeScientificId(krEntry.scientificName);
  }

  // 3. Fallback scan by scientificName in KR encyclopedia
  const lower = trimmed.toLowerCase();
  for (const entry of Object.values(SPECIES_ENCYCLOPEDIA)) {
    if (entry.scientificName && normalizeScientificId(entry.scientificName) === lower) {
      return lower;
    }
  }

  return null;
}

/**
 * 좌표 권역별 자동 어종 풀 생성 (pinnedSpecies는 상단 Pin 우선순위로만 반영).
 * 해외 좌표에서는 절대 한국 '우럭' 폴백을 주입하지 않습니다.
 */
export function resolveSpotSpeciesPool(
  lat: number,
  lng: number,
  pinnedSpecies: string[] = [],
  jpPack: JpSpeciesEntry[] = [],
  locale: 'ko' | 'ja' | 'en' = 'ko'
): CanonicalSpeciesProfile[] {
  const region = resolveRegionByCoord(lat, lng);

  if (region === 'JP') {
    const ecoregion = resolveJpEcoregion(lat);
    const regional = jpPack.filter((sp) => sp.ecoregions.includes(ecoregion));
    const sourceList = regional.length > 0 ? regional : jpPack;

    if (sourceList.length === 0) {
      return [NEUTRAL_FALLBACK_SPECIES];
    }

    const pinnedIds = new Set(
      pinnedSpecies
        .map((p) => resolveCanonicalSpeciesId(p, jpPack))
        .filter((id): id is string => Boolean(id))
    );

    const toProfile = (sp: JpSpeciesEntry): CanonicalSpeciesProfile => ({
      canonicalId: sp.canonicalId,
      scientificName: sp.scientificName,
      displayName: sp.names[locale] || sp.names.en,
      tempRange: sp.tempRange,
      peakMonths: sp.peakMonths,
      category: sp.category,
      currentPref: sp.currentPref,
      activityPeriod: sp.activityPeriod,
    });

    const pinned = sourceList.filter((sp) => pinnedIds.has(sp.canonicalId)).map(toProfile);
    const rest = sourceList.filter((sp) => !pinnedIds.has(sp.canonicalId)).map(toProfile);
    return [...pinned, ...rest];
  }

  // KR: 기존 SPECIES_ENCYCLOPEDIA 기반 + pinnedSpecies 상단 정렬
  const allKr = Object.values(SPECIES_ENCYCLOPEDIA).map((sp): CanonicalSpeciesProfile => ({
    canonicalId: sp.scientificName ? normalizeScientificId(sp.scientificName) : sp.name,
    scientificName: sp.scientificName || sp.name,
    displayName: sp.name,
    tempRange: sp.tempRange,
    peakMonths: sp.peakMonths,
    category: sp.category,
    currentPref: sp.currentPref,
    activityPeriod: sp.activityPeriod,
  }));

  if (pinnedSpecies.length === 0) return allKr;

  const pinnedSet = new Set(pinnedSpecies.map((p) => KR_ALIAS_TO_CANONICAL_NAME[p] ?? p));
  const pinned = allKr.filter((sp) => pinnedSet.has(sp.displayName));
  const rest = allKr.filter((sp) => !pinnedSet.has(sp.displayName));
  return [...pinned, ...rest];
}

/**
 * 어종명(일본어·한국어·영문·별칭·canonicalId)을 현재 UI 언어(ko/ja/en)로 정규화 변환
 * 예: JP+en에서 "シーバス" -> "Japanese Seabass", "アオリイカ" -> "Bigfin Reef Squid"
 */
export function localizeSpeciesName(rawName: string, locale: UiLocale = 'ko'): string {
  const trimmed = rawName.trim();
  if (!trimmed) return rawName;
  const lower = trimmed.toLowerCase();

  const jpHit = JP_SPECIES_DATABASE.find(
    (sp) =>
      sp.canonicalId === lower ||
      sp.scientificName.toLowerCase() === lower ||
      sp.names.ja === trimmed ||
      sp.names.ko === trimmed ||
      sp.names.en.toLowerCase() === lower ||
      sp.aliases.some((a) => a.toLowerCase() === lower) ||
      sp.names.ja.includes(trimmed)
  );
  if (jpHit) {
    return jpHit.names[locale] || jpHit.names.en;
  }
  return rawName;
}

/**
 * 지형 유형(SpotType)을 현재 UI 언어(ko/ja/en)로 표기
 */
export function localizeSpotType(spotType: SpotType, locale: UiLocale = 'ko'): string {
  const table: Record<UiLocale, Record<SpotType, string>> = {
    ko: { ROCK: '갯바위', SEAWALL: '석축', BREAKWATER: '방파제', BEACH: '해변/백사장', PIER: '선착장' },
    ja: { ROCK: '磯', SEAWALL: '護岸', BREAKWATER: '防波堤', BEACH: 'サーフ', PIER: '桟橋・ふ頭' },
    en: { ROCK: 'Rocky Shore', SEAWALL: 'Seawall', BREAKWATER: 'Breakwater', BEACH: 'Surf Beach', PIER: 'Pier' },
  };
  return table[locale]?.[spotType] ?? spotType;
}
