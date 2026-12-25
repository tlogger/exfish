import React, { useMemo, useState } from 'react';
import { Wind, Waves, Compass } from 'lucide-react';
import type { FishingSpot, MarineData, WeatherData } from '../types';
import {
  classifyRelativeWind,
  getRelativeWindLabel,
  resolveCastCenterDeg,
} from '../utils/spotComparison';
import { findWindShadowSpots } from '../utils/windShadowPivot';
import { formatCurrentVelocity, formatWindSpeed, getCurrentDirectionKor, getWindDirectionKor } from '../utils/weatherApi';
import { currentDirectionFromSi, formatDepthSi, getActiveUnitPreset, windDirectionFromSi } from '../core/units/siBoundary';
import { getCachedAppConfig } from '../core/config/appConfigStore';

interface CompactEnvHudProps {
  spot: FishingSpot;
  weather: WeatherData | null;
  marine: MarineData | null;
}

/**
 * 기상과 물때 첫 카드: 풍향(화살표), 조류 각도(화살표), 파고·너울(0.6m, 3sec)
 */
export const CompactEnvHud: React.FC<CompactEnvHudProps> = ({
  spot,
  weather,
  marine,
}) => {
  const loc = getCachedAppConfig().uiLocale ?? 'ko';
  const windLabel = loc === 'ja' ? '風' : loc === 'en' ? 'Wind' : '바람';
  const currLabel = loc === 'ja' ? '潮流' : loc === 'en' ? 'Current' : '조류';
  const waveLabel = loc === 'ja' ? '波・うねり' : loc === 'en' ? 'Wave' : '파고·너울';
  const windSpeed = weather?.windSpeed ?? 0;
  const windDir = weather?.windDirection ?? 0;
  const castCenter = useMemo(() => resolveCastCenterDeg(spot), [spot]);
  const { windClass } = useMemo(() => classifyRelativeWind(castCenter, windDir), [castCenter, windDir]);

  const windBadgeStyle =
    windClass === 'TAILWIND'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
      : windClass === 'HEADWIND' || windClass === 'CROSSWIND'
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
        : 'bg-slate-800 text-slate-300 border-slate-700';

  return (
    <div className="rounded-[16px] border border-slate-700/60 bg-[#1E293B] p-[10px]">
      <div className="grid grid-cols-3 gap-1.5 text-xs">
        {/* 바람: 풍향 화살표 + 풍속 */}
        <div className="rounded-xl bg-[#0F172A] px-2 py-1.5 border border-slate-700/50">
          <div className="flex items-center justify-between text-[10px] text-slate-400 leading-tight">
            <span className="flex items-center gap-1">
              <Wind className="w-3 h-3 text-slate-400" />
              {windLabel}
            </span>
            <span className={`px-1 py-0 rounded border text-[9px] font-semibold leading-tight ${windBadgeStyle}`}>
              {getRelativeWindLabel(windClass)}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-1">
            <span className="font-bold text-slate-100 text-xs leading-tight tabular-nums">
              {weather ? formatWindSpeed(windSpeed) : '-'}
            </span>
            {weather ? (
              <span
                className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#1E293B] text-emerald-300 font-bold text-xs leading-none shrink-0"
                style={{ transform: `rotate(${windDir}deg)` }}
                title={`${windLabel} ${getWindDirectionKor(windDir, loc)} (${Math.round(windDirectionFromSi(windDir, getActiveUnitPreset().windDirectionConvention))}°)`}
                aria-label={`${windLabel} ${getWindDirectionKor(windDir, loc)}`}
              >
                ↓
              </span>
            ) : (
              <span className="text-[10px] text-slate-500">-</span>
            )}
          </div>
        </div>

        {/* 조류: 조류 각도 화살표 + 유속 */}
        <div className="rounded-xl bg-[#0F172A] px-2 py-1.5 border border-slate-700/50">
          <div className="flex items-center gap-1 text-[10px] text-slate-400 leading-tight">
            <Compass className="w-3 h-3 text-slate-400" />
            {currLabel}
          </div>
          <div className="mt-1 flex items-center justify-between gap-1">
            <span className="font-bold text-slate-100 text-xs leading-tight tabular-nums">
              {marine ? formatCurrentVelocity(marine.currentVelocity) : '-'}
            </span>
            {marine ? (
              <span
                className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#1E293B] text-emerald-300 font-bold text-xs leading-none shrink-0"
                style={{ transform: `rotate(${marine.currentDirection}deg)` }}
                title={`${currLabel} ${getCurrentDirectionKor(marine.currentDirection, loc)} (${Math.round(currentDirectionFromSi(marine.currentDirection, getActiveUnitPreset().currentDirectionConvention))}°)`}
                aria-label={`${currLabel} ${getCurrentDirectionKor(marine.currentDirection, loc)}`}
              >
                ↑
              </span>
            ) : (
              <span className="text-[10px] text-slate-500">-</span>
            )}
          </div>
        </div>

        {/* 파고·너울: 0.6m, 3sec 형태 */}
        <div className="rounded-xl bg-[#0F172A] px-2 py-1.5 border border-slate-700/50">
          <div className="flex items-center gap-1 text-[10px] text-slate-400 leading-tight">
            <Waves className="w-3 h-3 text-slate-400" />
            {waveLabel}
          </div>
          <div className="mt-1 flex items-baseline gap-1 truncate">
            <span className="font-bold text-slate-100 text-xs leading-tight tabular-nums truncate">
              {marine ? `${formatDepthSi(marine.waveHeight)}, ${Math.round(marine.wavePeriod)}s` : '-'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

interface SpotCompareAndWindCardProps {
  spot: FishingSpot;
  allSpots: FishingSpot[];
  weather: WeatherData | null;
  onSelectSpot?: (spot: FishingSpot) => void;
  onOpenCompare?: (spotIds: string[]) => void;
}

/**
 * 물때 표시 카드 아래 배치: 포인트 비교 + 바람 피하기 액션 카드
 */
export const SpotCompareAndWindCard: React.FC<SpotCompareAndWindCardProps> = ({
  spot,
  allSpots,
  weather,
  onSelectSpot,
  onOpenCompare,
}) => {
  const loc = getCachedAppConfig().uiLocale ?? 'ko';
  const [showPivotList, setShowPivotList] = useState(false);
  const L =
    loc === 'ja'
      ? { compare: 'ポイント比較', shelter: '風裏を探す', radius: '半径20km 風裏候補', close: '閉じる', tail: '追い風', cross: '横風', fallback: '候補リスト', empty: '候補なし' }
      : loc === 'en'
      ? { compare: 'Compare Spots', shelter: 'Wind Shelter', radius: '20km Sheltered Spots', close: 'Close', tail: 'Tailwind', cross: 'Crosswind', fallback: 'Candidates', empty: 'No sheltered spots nearby' }
      : { compare: '포인트 비교', shelter: '바람 피하기', radius: '반경 20km 바람 피하기', close: '닫기', tail: '등바람', cross: '옆바람', fallback: '후보 리스트', empty: '후보 리스트 없음' };

  const windSpeed = weather?.windSpeed ?? 0;
  const windDir = weather?.windDirection ?? 0;
  const castCenter = useMemo(() => resolveCastCenterDeg(spot), [spot]);
  const { windClass } = useMemo(() => classifyRelativeWind(castCenter, windDir), [castCenter, windDir]);

  const pivotResult = useMemo(() => {
    if (!showPivotList) return null;
    return findWindShadowSpots(spot, allSpots, windDir, 20, 3);
  }, [allSpots, showPivotList, spot, windDir]);

  const needsWindPivot = windClass === 'HEADWIND' || windSpeed >= 6.0;

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => onOpenCompare?.([spot.id])}
          disabled={!onOpenCompare}
          className="py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 text-xs text-emerald-300 border border-emerald-500/40 flex items-center justify-center font-bold transition cursor-pointer"
        >
          <span>{L.compare}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowPivotList((v) => !v)}
          className={`py-2 px-3 rounded-xl text-xs border flex items-center justify-center font-bold transition cursor-pointer ${
            needsWindPivot || showPivotList
              ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40'
              : 'bg-[#1E293B] hover:bg-slate-800 text-slate-200 border-slate-700/60'
          }`}
        >
          <span>{L.shelter}</span>
        </button>
      </div>

      {/* 바람 피하기 포인트 결과 드롭다운 */}
      {showPivotList && pivotResult && (
        <div className="rounded-xl bg-[#0F172A] border border-amber-500/35 p-2.5 space-y-1.5 text-xs">
          <div className="font-semibold text-amber-300 flex items-center justify-between">
            <span>{L.radius} ({getWindDirectionKor(windDir, loc)})</span>
            <button
              type="button"
              onClick={() => setShowPivotList(false)}
              className="text-[10px] text-slate-400 hover:text-slate-200"
            >
              {L.close}
            </button>
          </div>
          {pivotResult.tailwindSpots.length > 0 ? (
            <div className="space-y-1">
              {pivotResult.tailwindSpots.map((c) => (
                <button
                  key={c.spot.id}
                  type="button"
                  onClick={() => onSelectSpot?.(c.spot)}
                  className="w-full text-left px-2 py-1.5 rounded-lg bg-[#1E293B] hover:bg-slate-700/80 flex items-center justify-between"
                >
                  <span className="font-medium text-slate-100 truncate">{c.spot.name}</span>
                  <span className="shrink-0 text-[10px] text-emerald-300 ml-2">
                    {L.tail} {c.relativeWindAngleDeg}° · {c.distanceKm}km
                  </span>
                </button>
              ))}
            </div>
          ) : pivotResult.crosswindFallback.length > 0 ? (
            <div className="space-y-1">
              <div className="text-[10px] text-amber-300 font-semibold">{L.fallback}</div>
              {pivotResult.crosswindFallback.map((c) => (
                <button
                  key={c.spot.id}
                  type="button"
                  onClick={() => onSelectSpot?.(c.spot)}
                  className="w-full text-left px-2 py-1.5 rounded-lg bg-[#1E293B] hover:bg-slate-700/80 flex items-center justify-between"
                >
                  <span className="text-slate-200 truncate">{c.spot.name}</span>
                  <span className="text-[10px] text-amber-300 ml-2">
                    {L.cross} {c.relativeWindAngleDeg}° · {c.distanceKm}km
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="text-[11px] text-slate-400">{L.empty}</div>
          )}
        </div>
      )}
    </div>
  );
};
