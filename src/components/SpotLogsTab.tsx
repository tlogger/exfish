import React from 'react';
import { ChevronDown, Clock, Edit, Fish, PlusCircle, Star, Trash2 } from 'lucide-react';
import type { BiteScoreBreakdown, CatchLog, CurrentUnit, FishingSpot, MarineData, TideDayInfo, WeatherData, WindUnit } from '../types';
import type { MlDisplayMode, UiLocale, UiMode } from '../core/config/countryManifest';
import { getCachedAppConfig } from '../core/config/appConfigStore';
import { useMlBundle } from '../core/ml/useMlBundle';
import { useLiveMlEnvContext } from '../core/ml/liveEnvContext';
import { inferPointMl } from '../core/ml/mlInference';
import type { MlSpeciesInferenceResult } from '../core/ml/types';
import { resolveForecastAtOffset } from '../utils/forecastPreview';
import type { AuthUser } from './LoginModal';
import { formatTempSi } from '../core/units/siBoundary';
import { localizeSpeciesName } from '../core/ecology/speciesRegistry';
import { getSpeciesRigInfo } from '../utils/speciesRigs';
import { formatCurrentVelocity, formatWindSpeed } from '../utils/weatherApi';
import { calculateTideDay, localizeTideState } from '../utils/tideEngine';
import { generatePostMortemReport } from '../utils/postMortemEngine';

export interface SpotLogsTabProps {
  spot: FishingSpot;
  weather?: WeatherData | null;
  marine?: MarineData | null;
  tide: TideDayInfo | null;
  favoriteSpecies?: string[];
  mlDisplayMode?: MlDisplayMode;
  catchLogs: CatchLog[];
  windUnit: WindUnit;
  currentUnit: CurrentUnit;
  currentUser?: AuthUser | null;
  uiMode: UiMode;
  uiLocale: UiLocale;
  isAdmin: boolean;
  timelineOffsetHours: number;
  isNow: boolean;
  simWaterTemp: number;
  simCurrentVel: number;
  effectiveBiteScore: BiteScoreBreakdown | null;
  expandedSpecies: string | null;
  setExpandedSpecies: (sp: string | null) => void;
  isSpeciesBiteDrawerOpen: boolean;
  setIsSpeciesBiteDrawerOpen: (open: boolean) => void;
  scoredList: any[];
  onOpenCatchLogModal: () => void;
  onEditLog?: (log: CatchLog) => void;
  onDeleteLog?: (logId: string) => void;
  openExternalUrl: (url: string) => void;
  renderTimelineSimulator: () => React.ReactNode;
}

export const SpotLogsTab: React.FC<SpotLogsTabProps> = ({
  spot,
  weather = null,
  marine = null,
  tide,
  favoriteSpecies,
  mlDisplayMode: mlDisplayModeProp,
  catchLogs,
  windUnit,
  currentUnit,
  currentUser,
  uiMode,
  uiLocale,
  isAdmin,
  timelineOffsetHours,
  isNow,
  simWaterTemp,
  simCurrentVel,
  effectiveBiteScore,
  expandedSpecies,
  setExpandedSpecies,
  isSpeciesBiteDrawerOpen,
  setIsSpeciesBiteDrawerOpen,
  scoredList,
  onOpenCatchLogModal,
  onEditLog,
  onDeleteLog,
  openExternalUrl,
  renderTimelineSimulator,
}) => {
  const mlDisplayMode: MlDisplayMode =
    mlDisplayModeProp ?? getCachedAppConfig().mapHudConfig?.mlDisplayMode ?? 'shadow';
  const { bundle: mlBundle } = useMlBundle(mlDisplayMode !== 'off');
  const liveEnv = useLiveMlEnvContext(
    spot.lat,
    spot.lng,
    weather,
    marine,
    mlDisplayMode !== 'off',
    timelineOffsetHours
  );
  const mlResult = React.useMemo(() => {
    if (mlDisplayMode === 'off' || !weather || !marine || !tide) return null;
    const sliced = resolveForecastAtOffset(weather, marine, tide, spot, timelineOffsetHours, uiLocale);
    return inferPointMl(mlBundle, {
      spot,
      weather: sliced.weather ?? weather,
      marine: sliced.marine ?? marine,
      tide: sliced.tide ?? tide,
      targetDate: new Date(Date.now() + timelineOffsetHours * 3600 * 1000),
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
    spot,
    timelineOffsetHours,
    uiLocale,
    favoriteSpecies,
    liveEnv.coldWater,
    liveEnv.hydroPatch,
  ]);
  const mlSpeciesMap = React.useMemo(() => {
    const map = new Map<string, MlSpeciesInferenceResult>();
    if (!mlResult) return map;
    for (const sp of mlResult.speciesResults) {
      map.set(sp.speciesName, sp);
    }
    return map;
  }, [mlResult]);
  return (
          <div className="divide-y divide-slate-800/80">
            {uiMode === 'expert' && (
              <div className="py-2">
                <div className="p-[10px] bg-[#1E293B] border border-slate-700/60 rounded-[16px]">
                  {renderTimelineSimulator()}
                </div>
              </div>
            )}
            {/* [요구사항 6] 입질 종합 지수 브리핑 (좌측 종합 카드 · 우측 1순위 · 바람 배지 제거, 큰 글씨 강조) */}
            {effectiveBiteScore && (
              <div className="py-2.5 px-1 space-y-1.5">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-base sm:text-lg font-black text-emerald-300 tracking-tight">
                    {uiLocale === 'ja'
                      ? `${isNow ? 'リアルタイム' : '予測'} 総合釣果指数`
                      : uiLocale === 'en'
                        ? `${isNow ? 'Live' : 'Forecast'} Bite Index`
                        : `${isNow ? '실시간' : '예측'} 종합 입질`}
                  </span>
                  <span className="text-2xl sm:text-3xl font-mono font-black text-emerald-400 leading-none tabular-nums">
                    {effectiveBiteScore.totalScore}
                    <span className="text-sm font-sans font-bold text-emerald-300/90 ml-0.5">
                      {uiLocale === 'ja' ? '点' : uiLocale === 'en' ? 'pt' : '점'}
                    </span>
                  </span>
                  {effectiveBiteScore.targetSummaryLabel && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#0F172A] text-slate-300 border border-slate-700/60 break-words">
                      🎯 {effectiveBiteScore.targetSummaryLabel}
                    </span>
                  )}
                  {uiMode === 'expert' && mlResult && mlDisplayMode !== 'off' && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-500/20 text-indigo-200 border border-indigo-400/40 font-mono font-bold">
                      {uiLocale === 'ja'
                        ? `ML Shadow (Beta) ${mlResult.mlBiteScore}点 · ${mlResult.hitProbPct}%`
                        : uiLocale === 'en'
                          ? `ML Shadow (Beta) ${mlResult.mlBiteScore}pt · ${mlResult.hitProbPct}%`
                          : `ML Shadow (Beta) ${mlResult.mlBiteScore}점 · 성공률 ${mlResult.hitProbPct}%`}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-200 leading-relaxed break-words">{effectiveBiteScore.verdict}</p>
                {effectiveBiteScore.waveSweepWarning && (
                  <p className="text-[11px] text-amber-300 font-medium leading-relaxed break-words">
                    {effectiveBiteScore.waveSweepWarning}
                  </p>
                )}
              </div>
            )}

            {/* 1. 이 포인트에서 낚이는 어종별 실시간 입질 지수 */}
            {(() => {
              return (
                <div className="py-2.5 px-1 space-y-2">
                  <button
                    type="button"
                    onClick={() => setIsSpeciesBiteDrawerOpen(!isSpeciesBiteDrawerOpen)}
                    className="w-full flex items-center justify-between cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-1.5">
                      <Fish size={15} className="text-emerald-400" />
                      <span className="text-xs font-bold text-slate-100">
                        {isNow
                          ? (uiLocale === 'ja' ? '魚種別 リアルタイム活性指数' : uiLocale === 'en' ? 'Live Species Bite Index' : '실시간 어종별 입질 지수')
                          : (uiLocale === 'ja' ? `+${timelineOffsetHours}h 予測 魚種別活性指数` : uiLocale === 'en' ? `+${timelineOffsetHours}h Forecast Species Index` : `+${timelineOffsetHours}h 예측 어종별 입질 지수`)}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        ({scoredList.length}{uiLocale === 'ja' ? '種' : uiLocale === 'en' ? '' : '종'})
                      </span>
                    </div>
                    <ChevronDown
                      size={15}
                      className={`text-slate-400 transition-transform duration-200 ${
                        isSpeciesBiteDrawerOpen ? 'rotate-180 text-emerald-400' : ''
                      }`}
                    />
                  </button>

                  {/* 리스트 뷰 형태의 실시간 어종 목록 (Drawer 접힘/펼침 지원) */}
                  {isSpeciesBiteDrawerOpen && (
                    <div className="divide-y divide-slate-800/80 bg-[#0F172A] rounded-xl border border-slate-700/50 overflow-hidden">
                      {scoredList.map((item) => {
                        const { name, ecology, scoreInfo, isFavorite, hitsCount, isPeakSeason } = item;
                        const score = scoreInfo.score;
                        const isExpanded = expandedSpecies === name;
                        const rigInfo = getSpeciesRigInfo(name);

                        // 점수 등급별 스타일 (강조 Emerald / 경고 Amber / 중립 Slate)
                        const scoreBg = score >= 65
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                          : score >= 50
                          ? 'bg-[#1E293B] text-slate-300 border-slate-700/60'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/40';

                        const scoreLabel =
                          score >= 80
                            ? (uiLocale === 'ja' ? '激熱' : uiLocale === 'en' ? 'Hot' : '대박 찬스')
                            : score >= 65
                              ? (uiLocale === 'ja' ? '好調' : uiLocale === 'en' ? 'Good' : '호조황 기대')
                              : score >= 50
                                ? (uiLocale === 'ja' ? '標準' : uiLocale === 'en' ? 'Fair' : '무난한 편')
                                : (uiLocale === 'ja' ? '低活性' : uiLocale === 'en' ? 'Slow' : '비활성');

                        return (
                          <div
                            key={`scored-species-${name}`}
                            onClick={() => setExpandedSpecies(isExpanded ? null : name)}
                            className={`p-2.5 transition select-none cursor-pointer ${
                              isFavorite
                                ? 'bg-emerald-500/5 hover:bg-emerald-500/10'
                                : 'hover:bg-[#1E293B]/60'
                            } ${isExpanded ? 'bg-[#1E293B]/80 ring-1 ring-emerald-500/35' : ''}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isFavorite && (
                                  <span className="flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 text-[9px] font-bold">
                                    <Star size={9} className="fill-emerald-300" /> {uiLocale === 'ja' ? '注目' : uiLocale === 'en' ? 'Fav' : '관심'}
                                  </span>
                                )}

                                {/* [요구사항 7] 물고기명 (클릭 시 아코디언으로 설명+선호물때+시간대+채비 일체형 펼침) */}
                                <span className="font-bold text-sm text-slate-100 flex items-center gap-1">
                                  <span>🐟 {name}</span>
                                  <ChevronDown
                                    size={13}
                                    className={`text-slate-400 transition-transform duration-200 ${isExpanded ? 'rotate-180 text-emerald-400' : ''}`}
                                  />
                                </span>

                                <span className="px-1.5 py-0.2 rounded bg-[#1E293B] text-slate-300 text-[10px]">
                                  {ecology.categoryName}
                                </span>
                                {isPeakSeason && (
                                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 text-[9px] font-semibold">
                                    {uiLocale === 'ja' ? '旬' : uiLocale === 'en' ? 'Peak' : '제철'}
                                  </span>
                                )}
                                {hitsCount > 0 && (
                                  <span className="text-[10px] text-emerald-400 font-mono">
                                    ({hitsCount}{uiLocale === 'ja' ? '匹' : uiLocale === 'en' ? '' : '수'})
                                  </span>
                                )}
                              </div>

                              {/* 입질 점수 뱃지 (점수는 크게, 평가는 아래에 작게 표기) */}
                              <div className="flex flex-col items-end gap-1 shrink-0">
                                <div className={`px-2 py-0.5 rounded-lg border font-mono font-bold text-center min-w-[54px] ${scoreBg}`}>
                                  <span className="text-sm font-extrabold block leading-tight">{score}{uiLocale === 'ja' ? '点' : uiLocale === 'en' ? 'pt' : '점'}</span>
                                  <span className="text-[9px] font-sans font-normal opacity-85 block leading-tight">{scoreLabel}</span>
                                </div>
                                {uiMode === 'expert' && mlDisplayMode !== 'off' && (() => {
                                  const mlSp = mlSpeciesMap.get(name);
                                  if (!mlSp) return null;
                                  const d = mlSp.mlScore - mlSp.detScore;
                                  return (
                                    <span className="rounded border border-indigo-400/40 bg-indigo-950/70 px-1.5 py-0.5 font-mono text-[9px] font-bold text-indigo-200">
                                      ML {mlSp.mlScore}{' '}
                                      <span className={d > 0 ? 'text-emerald-400' : d < 0 ? 'text-rose-400' : 'text-slate-400'}>
                                        ({d > 0 ? `+${d}` : d})
                                      </span>
                                    </span>
                                  );
                                })()}
                              </div>
                            </div>

                            {/* [요구사항 5 & 7] 원클릭 어종 설명 + 선호 물때/시간대 + 맞춤 추천 채비 일체형 아코디언 */}
                            {isExpanded && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="mt-2 pt-2 border-t border-slate-700/60 space-y-2 animate-in fade-in duration-150"
                              >
                                {/* 1. 어종 설명 & 생태 요약 */}
                                <div className="p-2.5 bg-[#0F172A] rounded-xl border border-slate-700/50 space-y-1.5 text-xs">
                                  <div className="text-slate-200 leading-relaxed text-[13px] md:text-[15px]">
                                    {ecology.description}
                                  </div>
                                  <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-400 pt-0.5">
                                    {ecology.bottomName && (
                                      <span className="px-1.5 py-0.5 rounded bg-[#1E293B] border border-slate-700/60 text-slate-300">
                                        {uiLocale === 'ja' ? '底質:' : uiLocale === 'en' ? 'Bottom:' : '바닥:'} {ecology.bottomName}
                                      </span>
                                    )}
                                    {ecology.waterLayerName && (
                                      <span className="px-1.5 py-0.5 rounded bg-[#1E293B] border border-slate-700/60 text-slate-300">
                                        {uiLocale === 'ja' ? '水層:' : uiLocale === 'en' ? 'Layer:' : '유영층:'} {ecology.waterLayerName}
                                      </span>
                                    )}
                                    {ecology.minLengthCm && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold">
                                        {uiLocale === 'ja' ? `${ecology.minLengthCm}cm以下リリース` : uiLocale === 'en' ? `Release <${ecology.minLengthCm}cm` : `${ecology.minLengthCm}cm 이하 방생`}
                                      </span>
                                    )}
                                    {ecology.prohibitedNote && (
                                      <span className="px-1.5 py-0.5 rounded bg-[#1E293B] border border-slate-700/60 text-slate-300 text-[9.5px]">
                                        {ecology.prohibitedNote}
                                      </span>
                                    )}
                                  </div>
                                </div>

                              {/* 2. [요구사항 5] 선호 물때 & 선호 시간대 & 적정 수온 브리핑 */}
                              <div className="p-2.5 bg-[#0F172A] rounded-xl border border-emerald-500/30 space-y-1.5 text-xs">
                                <div className="font-bold text-emerald-300 flex items-center gap-1.5 text-xs">
                                  <span>
                                    🌊 {uiLocale === 'ja' ? '最適潮汐・時合ガイド' : uiLocale === 'en' ? 'Optimal Tide & Feeding Window' : '최적 공략 물때 & 피딩 타임'}
                                  </span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                                  <div>
                                    <strong className="text-slate-400">· {uiLocale === 'ja' ? '好みの潮流:' : uiLocale === 'en' ? 'Preferred Flow:' : '선호 물때:'}</strong>{' '}
                                    <span className="text-slate-200">
                                      {ecology.currentPrefName || (spot.best_tides?.length ? spot.best_tides.join(', ') : (uiLocale === 'ja' ? '全潮回り対応' : uiLocale === 'en' ? 'All tides' : '전 물때 무난'))}
                                    </span>
                                  </div>
                                  <div>
                                    <strong className="text-slate-400">· {uiLocale === 'ja' ? '活性時間帯:' : uiLocale === 'en' ? 'Active Hours:' : '선호 시간대:'}</strong>{' '}
                                    <span className="text-slate-200">
                                      {ecology.activityName || (spot.best_times?.length ? spot.best_times.join(', ') : (uiLocale === 'ja' ? '朝夕マズメ' : uiLocale === 'en' ? 'Dawn / Dusk' : '새벽/해질녘 피딩'))}
                                    </span>
                                  </div>
                                  <div className="sm:col-span-2">
                                    <strong className="text-slate-400">· {uiLocale === 'ja' ? '適水温:' : uiLocale === 'en' ? 'Water Temp:' : '적정 수온:'}</strong>{' '}
                                    <span className="text-slate-200">
                                      {uiLocale === 'ja' ? '最適' : uiLocale === 'en' ? 'Optimal' : '최적'} {formatTempSi(ecology.tempRange.optMin)}~{formatTempSi(ecology.tempRange.optMax)} ({uiLocale === 'ja' ? '生息' : uiLocale === 'en' ? 'Range' : '생존한계'} {formatTempSi(ecology.tempRange.min)}~{formatTempSi(ecology.tempRange.max)})
                                    </span>
                                  </div>
                                </div>
                                {uiLocale === 'ko' && (
                                  <div className="text-[10.5px] text-emerald-300 pt-1 border-t border-slate-800">
                                    <strong>히트 골든타임:</strong> {rigInfo.goldenHoursText(tide?.sunrise || '06:30', tide?.sunset || '18:30', tide?.mulNumber || 7)}
                                  </div>
                                )}
                              </div>

                              {/* 3. [요구사항 7] 맞춤 추천 채비 상세 (한국어 상세 DB 또는 해외 권장 채비) */}
                              <div className="p-2.5 bg-[#0F172A] rounded-xl border border-slate-700/50 space-y-2 text-[11px]">
                                <div className="font-bold text-emerald-300 flex items-center justify-between flex-wrap gap-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span>
                                      {uiLocale === 'ja' ? `おすすめ仕掛け (${name})` : uiLocale === 'en' ? `Recommended Rig (${name})` : `맞춤 추천 채비 (${name})`}
                                    </span>
                                    {uiLocale === 'ko' && (
                                      <span className="px-1.5 py-0.2 rounded text-[9.5px] font-bold border bg-emerald-500/15 text-emerald-300 border-emerald-500/40">
                                        {rigInfo.primaryMethodName}
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-slate-400">
                                    {uiLocale === 'ja' ? '水温' : uiLocale === 'en' ? 'SST' : '수온'} {formatTempSi(simWaterTemp)} · {uiLocale === 'ja' ? '潮流' : uiLocale === 'en' ? 'Flow' : '조류'} {formatCurrentVelocity(simCurrentVel, currentUnit)}
                                  </span>
                                </div>

                                {uiLocale === 'ko' ? (
                                  <>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-slate-300 text-[10px]">
                                      {rigInfo.rig?.isLureApplicable ? (
                                        <div>
                                          <strong className="text-emerald-300">· 루어/에기:</strong> {rigInfo.recommendedRig.lure}
                                        </div>
                                      ) : (
                                        <div>
                                          <strong className="text-emerald-300">· 원투/채비:</strong> {rigInfo.rig?.hookRig || rigInfo.recommendedRig.hookWeight}
                                        </div>
                                      )}
                                      <div>
                                        <strong className="text-slate-400">· 주력 미끼:</strong> {rigInfo.recommendedRig.bait}
                                      </div>
                                      <div>
                                        <strong className="text-slate-400">· 원줄/목줄:</strong> {rigInfo.recommendedRig.line}
                                      </div>
                                      <div>
                                        <strong className="text-slate-400">· 봉돌/싱커:</strong> {rigInfo.recommendedRig.hookWeight}
                                      </div>
                                      {rigInfo.rig?.rodReel && (
                                        <div className="sm:col-span-2 text-[9.5px] text-slate-400">
                                          <strong className="text-slate-300">· 추천 낚싯대/릴:</strong> {rigInfo.rig.rodReel}
                                        </div>
                                      )}
                                    </div>

                                    {!rigInfo.rig?.isLureApplicable && rigInfo.rig?.lureAltText && (
                                      <div className="text-[9.5px] text-amber-300 bg-amber-500/10 px-2 py-1 rounded border border-amber-500/35">
                                        ⚠️ <strong>주의:</strong> {rigInfo.rig.lureAltText}
                                      </div>
                                    )}

                                    <div className="text-[10px] text-slate-200 bg-[#1E293B] p-1.5 rounded-lg border border-slate-700/60">
                                      <strong>핵심 액션:</strong> {rigInfo.recommendedRig.action}
                                    </div>
                                  </>
                                ) : (
                                  <div className="text-[11px] text-slate-200 bg-[#1E293B] p-2 rounded-lg border border-slate-700/60 leading-relaxed">
                                    {ecology.recommendedBait || ecology.description}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  )}
                </div>
              );
            })()}

            {/* 2. 채비 및 수심 공략 팁 (실시간 어종별 입질 지수 아래로 이동) */}
            {spot.description && (
              <div className="py-2.5 px-1 space-y-1">
                <span className="text-[13.5px] font-bold text-slate-100">
                  💡 {uiLocale === 'ja' ? '仕掛け・水深攻略ガイド' : uiLocale === 'en' ? 'Rig & Depth Guide' : '채비 및 수심 공략 팁'}
                </span>
                <p className="text-sm text-slate-200 leading-relaxed">{spot.description}</p>
              </div>
            )}

            {/* 3. 조과 히스토리 및 조과 등록 (실시간 어종별 입질 지수 아래로 이동) */}
            <div className="flex justify-between items-center px-1 pt-0.5">
              <span className="text-xs font-semibold text-slate-300">
                {uiLocale === 'ja'
                  ? `釣果履歴 (${catchLogs.length}件)`
                  : uiLocale === 'en'
                    ? `Catch History (${catchLogs.length})`
                    : `조과 히스토리 (${catchLogs.length}건)`}
              </span>
              <button
                onClick={onOpenCatchLogModal}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition active:scale-95 cursor-pointer"
              >
                <PlusCircle size={14} />
                <span>{uiLocale === 'ja' ? '釣果・ボウズ記録' : uiLocale === 'en' ? 'Log Catch / Skunk' : '조과/꽝 등록'}</span>
              </button>
            </div>

            {/* 빅데이터 조과 & 꽝 통계 카드 (출조 1건 이상일 때 표시) */}
            {catchLogs.length > 0 && (() => {
              const total = catchLogs.length;
              const hitLogs = catchLogs.filter((l) => (l.fish_count ?? 0) > 0 && !l.is_hitless);
              const hitlessLogs = catchLogs.filter((l) => (l.fish_count ?? 0) === 0 || l.is_hitless);
              const hitRate = Math.round((hitLogs.length / total) * 100);
              const avgHitTemp = hitLogs.length > 0
                ? (hitLogs.reduce((acc, cur) => acc + (cur.water_temp || 0), 0) / hitLogs.length).toFixed(1)
                : null;
              const avgHitlessTemp = hitlessLogs.length > 0
                ? (hitlessLogs.reduce((acc, cur) => acc + (cur.water_temp || 0), 0) / hitlessLogs.length).toFixed(1)
                : null;

              return (
                <div className="py-2.5 px-1 space-y-2 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-slate-100">
                      {uiLocale === 'ja' ? '釣果統計' : uiLocale === 'en' ? 'Catch Stats' : '손맛 통계'}
                    </span>
                    <span className="text-[11px] text-emerald-300 font-mono font-bold">
                      {uiLocale === 'ja' ? 'ヒット率:' : uiLocale === 'en' ? 'Hit Rate:' : '히트율:'} {hitRate}%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="bg-[#0F172A] p-2 rounded-xl border border-slate-700/50">
                      <div className="text-[10px] text-slate-400">{uiLocale === 'ja' ? '総釣行' : uiLocale === 'en' ? 'Trips' : '총 출조'}</div>
                      <div className="text-sm font-bold text-white font-mono">{total}{uiLocale === 'ja' ? '回' : uiLocale === 'en' ? '' : '회'}</div>
                    </div>
                    <div className="bg-[#0F172A] p-2 rounded-xl border border-emerald-500/35">
                      <div className="text-[10px] text-emerald-400">{uiLocale === 'ja' ? 'ヒット' : uiLocale === 'en' ? 'Catches' : '손맛 성공'}</div>
                      <div className="text-sm font-bold text-emerald-300 font-mono">{hitLogs.length}{uiLocale === 'ja' ? '回' : uiLocale === 'en' ? '' : '회'}</div>
                    </div>
                    <div className="bg-[#0F172A] p-2 rounded-xl border border-amber-500/35">
                      <div className="text-[10px] text-amber-400">{uiLocale === 'ja' ? 'ボウズ' : uiLocale === 'en' ? 'Skunks' : '꽝 (노피시)'}</div>
                      <div className="text-sm font-bold text-amber-300 font-mono">{hitlessLogs.length}{uiLocale === 'ja' ? '回' : uiLocale === 'en' ? '' : '회'}</div>
                    </div>
                  </div>
                  {(avgHitTemp || avgHitlessTemp) && (
                    <div className="text-[11px] text-slate-400 pt-1 flex justify-between border-t border-slate-700/60">
                      {avgHitTemp && <span>🐟 {uiLocale === 'ja' ? '成功時平均水温:' : uiLocale === 'en' ? 'Avg Catch SST:' : '성공 시 평균수온:'} <strong className="text-emerald-300">{formatTempSi(Number(avgHitTemp))}</strong></span>}
                      {avgHitlessTemp && <span>❌ {uiLocale === 'ja' ? 'ボウズ平均水温:' : uiLocale === 'en' ? 'Avg Skunk SST:' : '꽝 당시 평균수온:'} <strong className="text-amber-300">{formatTempSi(Number(avgHitlessTemp))}</strong></span>}
                    </div>
                  )}
                </div>
              );
            })()}

            {catchLogs.length === 0 ? null : (
              catchLogs.map((log) => {
                const isHitless = (log.fish_count ?? 0) === 0 || log.is_hitless;

                return (
                  <div
                    key={log.id}
                    className="py-2.5 px-1 space-y-2 text-xs"
                  >
                    <div className="flex justify-between items-start">
                      <div className="flex items-center gap-2 flex-wrap">
                        {isHitless ? (
                          <>
                            <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/40 font-bold text-[11px] flex items-center gap-1">
                              <span>💔 {uiLocale === 'ja' ? 'ボウズ' : uiLocale === 'en' ? 'Skunk' : '꽝'}</span>
                            </span>
                            <span className="text-sm font-bold text-slate-100">
                              {uiLocale === 'ja' ? '対象魚:' : uiLocale === 'en' ? 'Target:' : '대상어:'} {localizeSpeciesName(log.fish_species, uiLocale)}
                            </span>
                            <span className="text-slate-400 text-[11px]">(0)</span>
                          </>
                        ) : (
                          <>
                            <span className="text-base font-bold text-emerald-400">
                              {localizeSpeciesName(log.fish_species, uiLocale)}
                            </span>
                            {log.fish_size_cm && (
                              <span className="px-1.5 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 font-mono font-bold">
                                {log.fish_size_cm} cm
                              </span>
                            )}
                            <span className="text-slate-300">({log.fish_count}{uiLocale === 'ja' ? '匹' : uiLocale === 'en' ? '' : '수'})</span>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[11px] text-slate-400">
                          {log.catch_date} {log.catch_time}
                        </span>
                        {Boolean(isAdmin || log.user_id === 'user-me' || (currentUser && log.user_id === currentUser.id)) && (
                          <>
                            <button
                              onClick={() => onEditLog?.(log)}
                              className="p-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-slate-300 hover:text-emerald-300 transition"
                              title={uiLocale === 'ja' ? '釣果を編集' : uiLocale === 'en' ? 'Edit Catch Log' : '조과 기록 수정'}
                            >
                              <Edit size={13} />
                            </button>
                            <button
                              onClick={() => {
                                const delMsg =
                                  uiLocale === 'ja'
                                    ? `「${log.fish_species}」の釣果記録を削除しますか？`
                                    : uiLocale === 'en'
                                      ? `Delete catch log for "${log.fish_species}"?`
                                      : `'${log.fish_species}' 조과 기록을 삭제하시겠습니까?`;
                                if (confirm(delMsg)) {
                                  onDeleteLog?.(log.id);
                                }
                              }}
                              className="p-1 rounded-lg bg-[#0F172A] hover:bg-amber-500/15 text-slate-400 hover:text-amber-300 transition"
                              title={uiLocale === 'ja' ? '釣果を削除' : uiLocale === 'en' ? 'Delete Catch Log' : '조과 기록 삭제'}
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* 출조 시간대 정보 (시작~종료 및 총 낚시시간) */}
                    {(log.start_time || log.end_time || log.duration_minutes) && (
                      <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
                        <Clock size={11} className="text-slate-400" />
                        <span>{uiLocale === 'ja' ? '釣行時間:' : uiLocale === 'en' ? 'Duration:' : '낚시 시간:'} </span>
                        <span className="font-mono text-slate-100">
                          {log.start_time || ''} ~ {log.end_time || ''}
                        </span>
                        {log.duration_minutes != null && log.duration_minutes > 0 && (
                          <span className="text-emerald-300 font-medium">
                            ({Math.floor(log.duration_minutes / 60)}h {log.duration_minutes % 60}m)
                          </span>
                        )}
                      </div>
                    )}

                    {/* 당시 환경 스냅샷 배지 */}
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      <span className="px-2 py-0.5 rounded-lg bg-[#0F172A] text-slate-300 border border-slate-700/60">
                        🌊 {log.catch_mul} ({localizeTideState(log.tide_state, uiLocale)})
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-[#0F172A] text-slate-300 border border-slate-700/60">
                        🌡️ {uiLocale === 'ja' ? '水温' : uiLocale === 'en' ? 'SST' : '수온'} {formatTempSi(log.water_temp)}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-[#0F172A] text-slate-300 border border-slate-700/60 inline-flex items-center gap-1">
                        <span>💨</span>
                        {log.wind_direction != null && (
                          <span
                            className="inline-flex items-center justify-center w-3.5 h-3.5 font-bold"
                            style={{ transform: `rotate(${log.wind_direction}deg)` }}
                          >
                            ↓
                          </span>
                        )}
                        <span>{formatWindSpeed(log.wind_speed, windUnit)}</span>
                      </span>
                      {log.current_velocity != null && (
                        <span className="px-2 py-0.5 rounded-lg bg-[#0F172A] text-emerald-300 border border-emerald-500/35 font-mono">
                          🧭 조류 {formatCurrentVelocity(log.current_velocity, currentUnit)}
                        </span>
                      )}
                      {log.lat != null && log.lng != null && (
                        <button
                          type="button"
                          onClick={() =>
                            openExternalUrl(
                              `https://map.kakao.com/link/map/${encodeURIComponent(spot.name)},${log.lat},${log.lng}`
                            )
                          }
                          className="px-2 py-0.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-emerald-300 border border-slate-700/60 font-mono cursor-pointer transition"
                        >
                          📍 {log.lat.toFixed(4)}, {log.lng.toFixed(4)}
                        </button>
                      )}
                    </div>

                    {log.lure_bait && (
                      <div className="text-slate-300">
                        <span className="text-slate-500">채비: </span>
                        {log.lure_bait} ({log.catch_method === 'LURE' ? '루어' : log.catch_method === 'SURF' ? '원투' : '찌낚'})
                      </div>
                    )}

                    {log.memo && (
                      <div className="p-2 rounded-xl text-slate-300 leading-relaxed bg-[#0F172A] border border-slate-700/50">
                        {log.memo}
                      </div>
                    )}

                    {/* AI 꽝 사후 복기 브리핑 ("떠나버린 물고기를 기리며") */}
                    {isHitless && (() => {
                      const rawLogDate = log.catch_date ? new Date(`${log.catch_date}T${log.catch_time || '12:00'}:00`) : new Date();
                      const validLogDate = isNaN(rawLogDate.getTime()) ? new Date() : rawLogDate;
                      const historicalTide = calculateTideDay(spot.lat, spot.lng, validLogDate);
                      let spotCastBearing: number | undefined;
                      if (spot.casting_start_deg != null && spot.casting_end_deg != null) {
                        const span = (spot.casting_end_deg - spot.casting_start_deg + 360) % 360;
                        spotCastBearing = (spot.casting_start_deg + span / 2) % 360;
                      }
                      const pm = generatePostMortemReport({
                        targetSpecies: log.fish_species || '우럭',
                        catchTime: log.catch_time || '16:00',
                        weather: {
                          temp: 18,
                          apparentTemp: 18,
                          windSpeed: log.wind_speed || 4.5,
                          windDirection: log.wind_direction || 180,
                          windGust: (log.wind_speed || 4.5) * 1.3,
                          weatherCode: 0,
                          weatherText: '맑음',
                          humidity: 60,
                          hourly: { time: [], temp: [], windSpeed: [], windDirection: [], pop: [] },
                        },
                        marine: {
                          seaSurfaceTemp: log.water_temp || 16.5,
                          waveHeight: 0.8,
                          wavePeriod: 6.0,
                          currentVelocity: log.current_velocity ?? 0.35,
                          waveDirection: 180,
                          currentDirection: log.current_direction ?? 135,
                          hourly: { time: [], seaSurfaceTemp: [], waveHeight: [], currentVelocity: [], currentDirection: [] },
                        },
                        tide: historicalTide,
                        biteScore: null,
                        castingBearingDeg: spotCastBearing,
                        lat: spot.lat,
                        lng: spot.lng,
                        spotType: spot.spot_type,
                        catchMethod: log.catch_method,
                        lureBait: log.lure_bait,
                        tackleSnapshot: log.tackle_snapshot,
                        mulTextOverride: log.catch_mul,
                      });
                      return (
                        <div className="mt-1.5 p-2.5 rounded-xl bg-[#0F172A] border border-amber-500/35 text-[12.5px] space-y-1.5 animate-in fade-in duration-150">
                          <div className="flex items-center justify-between text-amber-300 font-bold border-b border-slate-800 pb-1">
                            <span>💔 실패 원인 분석: {pm.topFactors[0]?.name} ({pm.topFactors[0]?.contributionPercent}%)</span>
                            <span className="text-[11px] text-slate-400 font-mono">정밀 환경·물리벡터</span>
                          </div>
                          <div className="text-[12px] text-slate-200 leading-relaxed">
                            {pm.topFactors[0]?.description}
                            {pm.topFactors[1] && (
                              <span className="block text-[11.5px] text-slate-400 mt-0.5">
                                2순위: {pm.topFactors[1].name} ({pm.topFactors[1].contributionPercent}% · {pm.topFactors[1].metricLabel})
                              </span>
                            )}
                          </div>
                          <div className="text-[11.5px] text-amber-300 bg-[#1E293B] p-2 rounded-lg border border-slate-700/60 mt-0.5 leading-relaxed">
                            {pm.tacticalAdvice}
                          </div>
                        </div>
                      );
                    })()}

                    {log.photo_url && (
                      <div className="mt-2 h-32 rounded-xl overflow-hidden border border-slate-700/50">
                        <img src={log.photo_url} alt="Catch" className="w-full h-full object-cover" />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
  );
};
