import React from 'react';
import { ChevronRight, AlertTriangle } from 'lucide-react';
import type { MlDisplayMode, UiLocale, UiMode } from '../core/config/countryManifest';
import { getCachedAppConfig } from '../core/config/appConfigStore';
import { useMlBundle } from '../core/ml/useMlBundle';
import { useLiveMlEnvContext } from '../core/ml/liveEnvContext';
import { inferPointMl } from '../core/ml/mlInference';
import { resolveForecastAtOffset } from '../utils/forecastPreview';
import { MlShadowComparisonCard } from './MlShadowComparisonCard';
import { t } from '../i18n';
import type {
  FishingSpot,
  MarineData,
  TideDayInfo,
  WeatherData,
  WindUnit,
} from '../types';
import { localizeConditionGrade, type HourlyConditionPoint } from '../utils/fishingCondition';
import { formatWindSpeed } from '../utils/weatherApi';
import { formatTempSi } from '../core/units/siBoundary';
import { SpotCompareAndWindCard } from './CompactEnvHud';

export interface SpotDashboardTabProps {
  spot: FishingSpot;
  allSpots: FishingSpot[];
  weather: WeatherData | null;
  marine: MarineData | null;
  tide: TideDayInfo | null;
  forecast: HourlyConditionPoint[];
  windUnit: WindUnit;
  uiMode?: UiMode;
  uiLocale?: UiLocale;
  favoriteSpecies?: string[];
  mlDisplayMode?: MlDisplayMode;
  selectedHourIdx?: number;
  onSelectHourIdx?: (idx: number) => void;
  onSelectSpot?: (spot: FishingSpot) => void;
  onOpenCompare?: (spotIds: string[]) => void;
  onNavigateTab: (tab: 'WEATHER_TIDE' | 'LOGS' | 'DIRECTIONS' | 'MEMOS') => void;
}

const RADAR_AXIS_KEYS = [
  'dash.radarWind',
  'dash.radarWave',
  'dash.radarCurrent',
  'dash.radarWeather',
  'dash.radarTemp',
  'dash.radarTide',
] as const;

function getGradeBadgeClass(grade: HourlyConditionPoint['condition']['grade']): string {
  switch (grade) {
    case '출조 추천':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
    case '무난':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/40';
    case '주의':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
    case '출조 비추천':
    default:
      return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
  }
}

function getScoreTextColor(score: number): string {
  if (score >= 75) return 'text-emerald-400';
  if (score >= 55) return 'text-sky-400';
  if (score >= 35) return 'text-amber-400';
  return 'text-rose-400';
}

export const SpotDashboardTab: React.FC<SpotDashboardTabProps> = ({
  spot,
  allSpots,
  weather,
  marine,
  tide,
  forecast,
  windUnit,
  uiMode = 'basic',
  uiLocale = 'ko',
  favoriteSpecies,
  mlDisplayMode: mlDisplayModeProp,
  selectedHourIdx: controlledHourIdx,
  onSelectHourIdx,
  onSelectSpot,
  onOpenCompare,
  onNavigateTab,
}) => {
  const RADAR_AXES = RADAR_AXIS_KEYS.map((k) => t(k, undefined, uiLocale));
  const mlDisplayMode: MlDisplayMode =
    mlDisplayModeProp ?? getCachedAppConfig().mapHudConfig?.mlDisplayMode ?? 'shadow';
  const { bundle: mlBundle, isLoading: isMlLoading } = useMlBundle(mlDisplayMode !== 'off');
  const [internalHourIdx, setInternalHourIdx] = React.useState(0);
  const selectedHourIdx = controlledHourIdx ?? internalHourIdx;
  const setSelectedHourIdx = React.useCallback(
    (idx: number) => {
      setInternalHourIdx(idx);
      onSelectHourIdx?.(idx);
    },
    [onSelectHourIdx]
  );
  const barTrackRef = React.useRef<HTMLDivElement | null>(null);
  const isDraggingRef = React.useRef(false);

  React.useEffect(() => {
    setInternalHourIdx(0);
    onSelectHourIdx?.(0);
  }, [spot.id, onSelectHourIdx]);

  const selectedOffsetHours = forecast[selectedHourIdx]?.offsetHours ?? 0;
  const liveEnv = useLiveMlEnvContext(
    spot.lat,
    spot.lng,
    weather,
    marine,
    mlDisplayMode !== 'off',
    selectedOffsetHours
  );

  const slicedAtSelected = React.useMemo(() => {
    if (!weather || !marine || !tide) return null;
    return resolveForecastAtOffset(weather, marine, tide, spot, selectedOffsetHours, uiLocale);
  }, [weather, marine, tide, spot, selectedOffsetHours, uiLocale]);

  const mlResult = React.useMemo(() => {
    if (mlDisplayMode === 'off' || !weather || !marine || !tide) return null;
    const sliced = slicedAtSelected;
    return inferPointMl(mlBundle, {
      spot,
      weather: sliced?.weather ?? weather,
      marine: sliced?.marine ?? marine,
      tide: sliced?.tide ?? tide,
      targetDate: new Date(Date.now() + selectedOffsetHours * 3600 * 1000),
      favoriteSpecies,
      coldWater: liveEnv.coldWater,
      hydro: liveEnv.hydroPatch,
    });
  }, [
    mlDisplayMode,
    mlBundle,
    weather,
    marine,
    tide,
    slicedAtSelected,
    selectedOffsetHours,
    spot,
    favoriteSpecies,
    liveEnv.coldWater,
    liveEnv.hydroPatch,
  ]);

  const mlScores24h = React.useMemo<Array<number | null>>(() => {
    if (
      uiMode !== 'expert' ||
      mlDisplayMode === 'off' ||
      !mlBundle ||
      !weather ||
      !marine ||
      !tide ||
      forecast.length === 0
    ) {
      return [];
    }
    const nowMs = Date.now();
    return forecast.map((pt) => {
      const sliced = resolveForecastAtOffset(weather, marine, tide, spot, pt.offsetHours, uiLocale);
      const res = inferPointMl(mlBundle, {
        spot,
        weather: sliced.weather ?? weather,
        marine: sliced.marine ?? marine,
        tide: sliced.tide ?? tide,
        targetDate: new Date(nowMs + pt.offsetHours * 3600 * 1000),
        favoriteSpecies,
        coldWater: liveEnv.coldWater,
        hydro: liveEnv.hydroPatch,
      });
      return res.mlConditionScore;
    });
  }, [
    uiMode,
    mlDisplayMode,
    mlBundle,
    weather,
    marine,
    tide,
    forecast,
    spot,
    uiLocale,
    favoriteSpecies,
    liveEnv.coldWater,
    liveEnv.hydroPatch,
  ]);

  // 1. 기상 데이터 미수신 시 플랫 스켈레톤
  if (weather === null) {
    return (
      <div className="divide-y divide-slate-800/80 bg-[#0F172A] px-2 py-1 animate-pulse">
        <div className="py-3 space-y-2">
          <div className="h-8 w-36 bg-slate-800 rounded" />
          <div className="h-3.5 w-3/4 bg-slate-800/80 rounded" />
          <div className="h-3.5 w-2/3 bg-slate-800/80 rounded" />
        </div>
        <div className="py-3">
          <div className="h-24 w-full bg-slate-800/60 rounded" />
        </div>
      </div>
    );
  }

  // 2. 부분 장애 (기상은 있으나 해양 또는 물때 누락)
  if (marine === null || tide === null || forecast.length === 0) {
    return (
      <div className="divide-y divide-slate-800/80 bg-[#0F172A] px-2">
        <div className="py-3 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-amber-300 font-semibold">
            <AlertTriangle size={14} className="shrink-0" />
            <span>
              {uiLocale === 'ja'
                ? '海洋・潮汐データが一時遅延中 — 気象・潮汐タブで再試行'
                : uiLocale === 'en'
                  ? 'Marine/tide data temporarily delayed — retry in Weather & Tide tab'
                  : '해양/물때 데이터 일시 지연 — 기상·물때 탭에서 재시도'}
            </span>
          </div>
          <ul className="space-y-1 text-xs text-slate-300 pl-1">
            <li>• {uiLocale === 'ja' ? '天気' : uiLocale === 'en' ? 'Weather' : '기상'}: {weather.weatherText} · {uiLocale === 'ja' ? '気温' : uiLocale === 'en' ? 'Air' : '기온'} {formatTempSi(weather.temp)}</li>
            <li>• {uiLocale === 'ja' ? '風速' : uiLocale === 'en' ? 'Wind' : '풍속'}: {formatWindSpeed(weather.windSpeed, windUnit)}</li>
          </ul>
        </div>
        <div className="py-2 flex items-center justify-between text-xs">
          <button
            type="button"
            onClick={() => onNavigateTab('WEATHER_TIDE')}
            className="min-h-[44px] flex items-center gap-1 text-emerald-400 font-semibold hover:underline"
          >
            <span>
              {uiLocale === 'ja' ? '気象・潮汐タブへ移動' : uiLocale === 'en' ? 'Open Weather & Tide Tab' : '기상·물때 탭으로 이동'}
            </span>
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    );
  }

  const currentPoint = forecast[0];
  const safeSelectedIdx = Math.min(selectedHourIdx, forecast.length - 1);
  const selectedPoint = forecast[safeSelectedIdx] ?? currentPoint;
  const selectedCond = selectedPoint.condition;

  const updateBarFromClientX = (clientX: number) => {
    const el = barTrackRef.current;
    if (!el || forecast.length === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width));
    const idx = Math.floor(ratio * forecast.length);
    setSelectedHourIdx(idx);
  };

  // 6각형 레이더 데이터 (실제 적용된 환경·기상쾌적·어종입질 알고리즘 축 기준)
  const sub = selectedCond.topSpeciesSubFactors;
  const biteFallback = selectedCond.biteScore;
  const radarValues = [
    selectedCond.environment.windScore,
    selectedCond.environment.waveScore,
    selectedCond.environment.currentScore,
    selectedCond.environment.weatherScore,
    sub ? sub.tempPct : biteFallback,
    sub ? Math.round((sub.tideCurrentPct + sub.timePct) / 2) : biteFallback,
  ];

  const cx = 110;
  const cy = 92;
  const maxR = 62;
  const getVertex = (axisIdx: number, pct: number) => {
    const angle = (-Math.PI / 2) + (axisIdx * Math.PI) / 3;
    const r = (Math.max(0, Math.min(100, pct)) / 100) * maxR;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };
  const polygonPoints = radarValues
    .map((val, idx) => {
      const pt = getVertex(idx, val);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    })
    .join(' ');

  const hasLock = Boolean(sub?.isStrictlyInactive || sub?.isTempStress);

  return (
    <div className="divide-y divide-slate-800/80 bg-[#0F172A] px-2 text-slate-100">
      {/* 1. 상단 판정 행: Basic(점수 + GO/CAUTION/NO-GO 엄격 경계) vs Expert(점수 + 등급 + 환경/입질 + 3줄 핵심 불렛) */}
      <section className="py-2.5 space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-400">
              {uiLocale === 'ja' ? '釣り指数' : uiLocale === 'en' ? 'Fishing Index' : '낚시 여건'}
            </span>
            {(() => {
              const useMlPrimary =
                mlDisplayMode === 'ml_primary' && mlResult !== null && !mlResult.isFallback;
              const headlineScore = useMlPrimary
                ? mlResult.mlConditionScore
                : selectedCond.conditionScore;
              return (
                <>
                  <span className={`text-3xl font-black tabular-nums leading-none ${getScoreTextColor(headlineScore)}`}>
                    {headlineScore}
                  </span>
                  {useMlPrimary && (
                    <span className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-mono text-slate-300">
                      {uiLocale === 'ja' ? '従来' : uiLocale === 'en' ? 'Det' : '기존'} {selectedCond.conditionScore}
                    </span>
                  )}
                </>
              );
            })()}
            {uiMode === 'basic' ? (
              (() => {
                const s = selectedCond.conditionScore;
                const tier = s >= 70 ? 'GO' : s >= 45 ? 'CAUTION' : 'NO-GO';
                const badgeCls =
                  tier === 'GO'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60'
                    : tier === 'CAUTION'
                      ? 'bg-amber-500/20 text-amber-300 border-amber-400/60'
                      : 'bg-rose-500/20 text-rose-300 border-rose-400/60';
                const label =
                  tier === 'GO'
                    ? uiLocale === 'ja' ? 'GO · 釣行OK' : uiLocale === 'en' ? 'GO' : 'GO · 출조 추천'
                    : tier === 'CAUTION'
                      ? uiLocale === 'ja' ? 'CAUTION · 注意' : uiLocale === 'en' ? 'CAUTION' : 'CAUTION · 주의'
                      : uiLocale === 'ja' ? 'NO-GO · 見送り' : uiLocale === 'en' ? 'NO-GO' : 'NO-GO · 출조 비추천';
                return (
                  <span className={`px-2.5 py-0.5 rounded-full border text-xs font-black tracking-wide ${badgeCls}`}>
                    {label}
                  </span>
                );
              })()
            ) : (
              <>
                <span className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${getGradeBadgeClass(selectedCond.grade)}`}>
                  {localizeConditionGrade(selectedCond.grade, uiLocale)}
                </span>
                {selectedCond.isCapped && (
                  <span className="px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px] font-semibold">
                    {uiLocale === 'ja' ? '環境制限' : uiLocale === 'en' ? 'Env Cap' : '환경 제한'}
                  </span>
                )}
              </>
            )}
          </div>
          {uiMode === 'expert' && (
            <div className="text-xs font-semibold tabular-nums text-slate-300 shrink-0">
              {t('dash.env', undefined, uiLocale)} <span className="text-sky-300">{selectedCond.environment.totalScore}</span>
              <span className="text-slate-600 mx-1">·</span>
              {t('dash.bite', undefined, uiLocale)} <span className="text-emerald-300">{selectedCond.biteScore}</span>
            </div>
          )}
        </div>

        {uiMode === 'expert' && (
          <ul className="space-y-1 text-xs text-slate-300 leading-snug">
            {selectedCond.bullets.map((line, i) => (
              <li key={i} className="truncate">
                <span className="text-slate-500 mr-1.5">•</span>
                {line}
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center justify-between text-[11px] font-mono text-sky-300/90 pt-0.5">
          <span>
            {selectedPoint.dateTimeLabel}
            {selectedPoint.offsetHours === 0 ? ` (${t('dash.now', undefined, uiLocale)})` : ` (+${selectedPoint.offsetHours}h)`}
          </span>
          {selectedPoint.offsetHours > 0 && (
            <button
              type="button"
              onClick={() => setSelectedHourIdx(0)}
              className="text-[10.5px] font-sans text-emerald-400 hover:text-emerald-300 font-semibold"
            >
              {t('dash.backToNow', undefined, uiLocale)}
            </button>
          )}
        </div>

        <MlShadowComparisonCard
          result={mlResult}
          isLoading={isMlLoading}
          mlDisplayMode={mlDisplayMode}
          uiLocale={uiLocale}
          uiMode={uiMode}
          spotId={spot.id}
          coldWaterContext={liveEnv.coldWater}
          estuarySummary={liveEnv.estuarySummary}
          pressureDelta3h={slicedAtSelected?.weather?.pressureDelta3h ?? weather.pressureDelta3h}
        />
      </section>

      {/* 2. 향후 24시간(1시간 단위) 여건 막대 그래프 */}
      <section className="py-2.5 space-y-2">
        <div
          ref={barTrackRef}
          onPointerDown={(e) => {
            isDraggingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            updateBarFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!isDraggingRef.current) return;
            updateBarFromClientX(e.clientX);
          }}
          onPointerUp={() => {
            isDraggingRef.current = false;
          }}
          onPointerCancel={() => {
            isDraggingRef.current = false;
          }}
          className="relative h-24 w-full flex items-end gap-[2px] pt-2 select-none touch-pan-y cursor-pointer"
          role="slider"
          aria-label={uiLocale === 'ja' ? '今後24時間の釣行条件選択' : uiLocale === 'en' ? 'Select 24h fishing condition' : '향후 24시간 낚시 여건 선택'}
          aria-valuemin={0}
          aria-valuemax={forecast.length - 1}
          aria-valuenow={safeSelectedIdx}
        >
          {forecast.map((pt, idx) => {
            const isSelected = idx === safeSelectedIdx;
            const heightPct = Math.max(10, pt.condition.conditionScore);
            const mlPtScore = mlScores24h[idx];
            const barColor = pt.isLowEnv
              ? 'bg-amber-500/80'
              : pt.condition.conditionScore >= 75
                ? 'bg-emerald-500/85'
                : pt.condition.conditionScore >= 55
                  ? 'bg-sky-500/85'
                  : 'bg-slate-500/75';

            return (
              <button
                key={pt.offsetHours}
                type="button"
                onClick={() => setSelectedHourIdx(idx)}
                className="relative flex-1 min-w-0 h-full flex items-end focus:outline-none"
                aria-label={pt.inlineSummary}
              >
                <div
                  className={`w-full rounded-t-[3px] transition-all ${barColor} ${
                    isSelected ? 'ring-1 ring-white brightness-125' : 'opacity-80'
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
                {typeof mlPtScore === 'number' && (
                  <span
                    className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-indigo-400 border border-slate-950 shadow-sm"
                    style={{ bottom: `calc(${Math.max(8, Math.min(96, mlPtScore))}% - 3px)` }}
                    title={`ML ${mlPtScore}`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* 6시간 간격 구체적 날짜·시각 x축 라벨 */}
        <div className="flex justify-between text-[9.5px] text-slate-400 font-mono px-0.5">
          {[0, 6, 12, 18, forecast.length - 1]
            .filter((idx, i, arr) => idx >= 0 && idx < forecast.length && arr.indexOf(idx) === i)
            .map((idx) => (
              <span key={idx}>{forecast[idx].hourLabel}</span>
            ))}
        </div>
        {mlScores24h.length > 0 && (
          <div className="flex items-center justify-end gap-2 text-[9.5px] text-slate-400">
            <span className="flex items-center gap-1">
              <span className="inline-block w-2 h-2 rounded-[2px] bg-sky-500/85" />
              {uiLocale === 'ja' ? '棒: 決定論' : uiLocale === 'en' ? 'Bar: Det' : '막대: 결정론'}
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-indigo-400" />
              {uiLocale === 'ja' ? '点: ML' : uiLocale === 'en' ? 'Dot: ML' : '점: ML'}
            </span>
          </div>
        )}
      </section>

      {/* 3. 점수 레이더 차트 (Expert 모드 전용; Basic 모드에서는 핵심 요약 유지) */}
      {uiMode === 'expert' ? (
      <section className="py-2.5 space-y-2">
        <div className="pb-1 space-y-2">
          <div className="flex justify-center">
            <svg viewBox="0 0 220 184" className="w-full max-w-[260px] h-auto" role="img" aria-label={uiLocale === 'ja' ? 'スコアレーダーチャート' : uiLocale === 'en' ? 'Score radar chart' : '점수 레이더 차트'}>
                {/* 동심 6각형 격자 (33%, 66%, 100%) */}
                {[33, 66, 100].map((ring) => {
                  const pts = RADAR_AXES.map((_, i) => {
                    const p = getVertex(i, ring);
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  }).join(' ');
                  return (
                    <polygon
                      key={ring}
                      points={pts}
                      fill="none"
                      stroke="rgba(148, 163, 184, 0.2)"
                      strokeWidth="1"
                    />
                  );
                })}

                {/* 방사선 축 */}
                {RADAR_AXES.map((_, i) => {
                  const outer = getVertex(i, 100);
                  return (
                    <line
                      key={i}
                      x1={cx}
                      y1={cy}
                      x2={outer.x}
                      y2={outer.y}
                      stroke="rgba(148, 163, 184, 0.22)"
                      strokeWidth="1"
                    />
                  );
                })}

                {/* 데이터 폴리곤 */}
                <polygon
                  points={polygonPoints}
                  fill="rgba(16, 185, 129, 0.24)"
                  stroke="#34d399"
                  strokeWidth="2"
                />

                {/* 꼭짓점 점 및 축 라벨 */}
                {RADAR_AXES.map((label, i) => {
                  const val = radarValues[i];
                  const pt = getVertex(i, val);
                  const labelPt = getVertex(i, 124);
                  const isEnvAxis = i < 4;
                  return (
                    <g key={label}>
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="3"
                        fill={isEnvAxis ? '#38bdf8' : '#34d399'}
                      />
                      <text
                        x={labelPt.x}
                        y={labelPt.y}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize="9"
                        fill={isEnvAxis ? '#7dd3fc' : '#6ee7b7'}
                        fontWeight="600"
                      >
                        {label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="text-[11px] text-slate-400 text-center">
              {selectedCond.topSpeciesName ?? t('common.speciesUnspecified', undefined, uiLocale)} ({selectedCond.topSpeciesScore ?? selectedCond.biteScore}pt)
              {hasLock && <span className="text-amber-300"> · {t('reason.TEMP_OUT', { temp: `${marine.seaSurfaceTemp.toFixed(1)}°C` }, uiLocale)}</span>}
            </div>
        </div>
      </section>
      ) : (
      <section className="py-2 text-[11px] text-slate-400 flex items-center justify-between">
        <span>{t('dash.basicHint', undefined, uiLocale)}</span>
        <span className="text-slate-200 font-semibold shrink-0 ml-2">
          {selectedCond.topSpeciesName ?? t('common.speciesUnspecified', undefined, uiLocale)} ({selectedCond.topSpeciesScore ?? selectedCond.biteScore}pt)
        </span>
      </section>
      )}

      {/* 4. 포인트 비교 & 바람 피하기 */}
      <section className="py-2.5">
        <SpotCompareAndWindCard
          spot={spot}
          allSpots={allSpots}
          weather={weather}
          onSelectSpot={onSelectSpot}
          onOpenCompare={onOpenCompare}
        />
      </section>
    </div>
  );
};
