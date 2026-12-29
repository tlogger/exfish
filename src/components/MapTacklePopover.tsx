import React from 'react';
import { Sliders, Timer, X } from 'lucide-react';
import type { CurrentUnit, FishingSpot, MarineData, TideDayInfo, WeatherData } from '../types';
import type { UiLocale, UiMode } from '../core/config/countryManifest';
import { formatCurrentVelocity } from '../utils/weatherApi';
import { resolveUnifiedWaterDepth } from '../utils/depthSinkEngine';
import { computeCastingLandingPoint, useLandingKhoaDepth } from '../utils/castingLanding';
import { findNearestKhoaStation } from '../utils/tideService';
import {
  deleteTacklePreset,
  formatPresetComboLabel,
  loadTacklePresetStore,
  localizePresetDisplayName,
  MAX_TACKLE_PRESETS,
  saveCurrentRigAsPreset,
  selectTacklePreset,
  type TacklePresetStore,
} from '../utils/tacklePresets';
import { formatDepthSi, formatDistanceSi, formatWeightSi } from '../core/units/siBoundary';
import { t } from '../i18n';
import {
  calculateSinkingPhysics,
  EGI_WEIGHT_PRESETS,
  formatHoLabel,
  getJigSubLabel,
  getLureShapeLabel,
  getVariantFloatWeightByHo,
  getWeightDescription,
  JIGHEAD_PRESETS,
  JUKKUMI_SINKER_PRESETS,
  LURE_SHAPES,
  LureSubMode,
  METAL_WEIGHT_PRESETS,
  REAL_CASTING_BALL_PRESETS,
  RodPower,
  TackleRigConfig,
  TackleUpdateParams,
  VARIANT_FLOAT_HO_PRESETS,
  WEIGHT_PRESETS,
} from '../utils/tackleCalibration';

export interface MapTacklePopoverProps {
  uiLocale: UiLocale;
  uiMode: UiMode;
  currentUnit: CurrentUnit;
  effectiveMarine: MarineData | null;
  effectiveTide: TideDayInfo | null;
  effectiveWeather: WeatherData | null;
  selectedSpot: FishingSpot | null;
  landingKhoaDepth: ReturnType<typeof useLandingKhoaDepth>['khoaDepthRecord'];
  tackleConfig: TackleRigConfig;
  setTackleConfig: React.Dispatch<React.SetStateAction<TackleRigConfig>>;
  presetStore: TacklePresetStore;
  setPresetStore: React.Dispatch<React.SetStateAction<TacklePresetStore>>;
  jigheadUnit: 'g' | 'oz';
  setJigheadUnit: (unit: 'g' | 'oz') => void;
  updateTackle: (params: TackleUpdateParams) => void;
  setIsDepthCalibratorOpen: (open: boolean) => void;
  onClose: () => void;
}

export const MapTacklePopover: React.FC<MapTacklePopoverProps> = ({
  uiLocale,
  uiMode,
  currentUnit,
  effectiveMarine,
  effectiveTide,
  effectiveWeather,
  selectedSpot,
  landingKhoaDepth,
  tackleConfig,
  setTackleConfig,
  presetStore,
  setPresetStore,
  jigheadUnit,
  setJigheadUnit,
  updateTackle,
  setIsDepthCalibratorOpen,
  onClose,
}) => {
  return (
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="w-84 sm:w-96 max-w-[95vw] max-h-[85vh] supports-[height:100dvh]:max-h-[85dvh] bg-slate-950/95 border border-cyan-500/60 rounded-2xl shadow-2xl backdrop-blur text-white flex flex-col animate-fade-in text-sm pointer-events-auto overflow-hidden"
          >
            {/* [요구사항 2-6-10] 상단 고정 헤더: 타이틀, 닫기 버튼, 예상 비거리, 예상 바닥 안착 카운트 */}
            <div className="p-3 border-b border-slate-800 bg-slate-900/90 flex flex-col gap-2 shrink-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-bold text-cyan-300 text-sm sm:text-base">
                  <Sliders size={16} className="text-cyan-400" />
                  <span>{t('tackle.title', undefined, uiLocale)}</span>
                </div>
                <button
                  onClick={() => onClose()}
                  className="text-slate-400 hover:text-white text-xs px-2.5 py-1 rounded-md bg-slate-800 transition active:scale-95"
                >
                  {t('common.close', undefined, uiLocale)}
                </button>
              </div>

              {/* [요구사항 1] 현재 선택 채비 기준 비거리·수심·유속·바닥안착·하강속도·흘림(증량권고) 단순 표기 */}
              {(() => {
                const currentVel = effectiveMarine?.currentVelocity ?? 0.3;
                let depthM = 5.0;
                let isExposed = false;
                let bearingDeg: number | undefined;
                if (selectedSpot) {
                  const landingPt = computeCastingLandingPoint(selectedSpot, tackleConfig.calibratedDistanceMeters);
                  bearingDeg = landingPt.bearingDeg;
                  const curHr = new Date().getHours();
                  const tidePt =
                    effectiveTide?.hourlyCurve?.find((c) => c.isCurrent) ||
                    effectiveTide?.hourlyCurve?.find((c) => c.hour === curHr) ||
                    effectiveTide?.hourlyCurve?.[0];
                  const nearestSt = findNearestKhoaStation(selectedSpot.lat, selectedSpot.lng);
                  const dInfo = resolveUnifiedWaterDepth({
                    spotLat: selectedSpot.lat,
                    spotLng: selectedSpot.lng,
                    targetLat: landingPt.lat,
                    targetLng: landingPt.lng,
                    spotType: selectedSpot.spot_type,
                    khoaDpwt: landingKhoaDepth?.dpwt ?? null,
                    khoaDpwtIsAtTarget: true,
                    datumZ0: nearestSt.station.datumZ0,
                    tideHeightCm: tidePt?.height,
                    pressureHpa: effectiveWeather?.pressureHpa,
                    isPredictedTide: true,
                  });
                  depthM = dInfo.realDepthM;
                  isExposed = dInfo.isExposed;
                }
                const sinkRes = calculateSinkingPhysics(
                  tackleConfig.weightGrams,
                  depthM,
                  currentVel,
                  tackleConfig.baitConfig,
                  {
                    castBearingDeg: bearingDeg,
                    currentDirectionDeg: effectiveMarine?.currentDirection,
                    peLineSize: tackleConfig.peLineSize,
                    honorFloatLayer: false,
                  }
                );
                const sinkCmPerSec = Math.round(sinkRes.effSinkSpeedMps * 100);
                return (
                  <div className="bg-slate-950/80 rounded-xl px-2.5 py-2 border border-cyan-500/30 space-y-1 text-[11px] font-mono">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                      <span className="text-slate-300">
                        {t('tackle.cast', undefined, uiLocale)} <strong className="text-cyan-300 text-xs">{formatDistanceSi(tackleConfig.calibratedDistanceMeters)}</strong>
                        <span className="text-slate-500 text-[10px]"> ({formatWeightSi(tackleConfig.totalWeightGrams ?? tackleConfig.weightGrams, undefined, uiLocale)})</span>
                      </span>
                      <span className="text-slate-300">
                        {t('tackle.depth', undefined, uiLocale)} <strong className="text-sky-300">{isExposed ? '0' : formatDepthSi(depthM)}</strong>
                      </span>
                      <span className="text-slate-300">
                        {t('tackle.current', undefined, uiLocale)} <strong className="text-emerald-300">{formatCurrentVelocity(currentVel, currentUnit)}</strong>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-0.5 pt-1 border-t border-slate-800/80 text-[10.5px] sm:text-[11px]">
                      <span className="text-slate-300">
                        {t('tackle.splash', undefined, uiLocale)} <strong className="text-sky-300">{tackleConfig.flightTimeSec}s</strong></span><span className="text-slate-300 whitespace-nowrap">{t('tackle.bottom', undefined, uiLocale)} <strong className="text-amber-300">{sinkRes.fallTimeSec}s</strong>
                      </span>
                      <span className="text-slate-300">
                        {t('tackle.sinkRate', undefined, uiLocale)} <strong className="text-cyan-200">{sinkCmPerSec}cm/s</strong>
                      </span>
                      {sinkRes.driftDistanceM > 0.3 && (
                        <span className="text-slate-300">
                          {t('tackle.drift', undefined, uiLocale)} <strong className="text-emerald-300">+{sinkRes.driftDistanceM}m</strong>
                        </span>
                      )}
                    </div>
                    {sinkRes.canReachBottom === false && (
                      <div className="text-[10px] text-rose-400 font-semibold pt-0.5">
                        {uiLocale === 'ja'
                          ? `ドリフト過大 · ${formatWeightSi(sinkRes.recommendedMinWeightG ?? 0)}+ 増量推奨`
                          : uiLocale === 'en'
                            ? `Excessive drift · ${formatWeightSi(sinkRes.recommendedMinWeightG ?? 0)}+ recommended`
                            : `흘림 과도 · ${formatWeightSi(sinkRes.recommendedMinWeightG ?? 0)}+ 증량 권장`}
                      </div>
                    )}
                    {uiMode === 'expert' && selectedSpot && (
                      <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setIsDepthCalibratorOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-950/60 hover:bg-cyan-900/70 px-2.5 py-1 text-[10.5px] font-semibold text-cyan-200 transition"
                        >
                          <Timer size={12} className="text-cyan-400" />
                          <span>{t('dash.calibrateDepth', undefined, uiLocale)}</span>
                          {selectedSpot.depth_calibration && (
                            <span className="text-[10px] font-mono text-emerald-300">
                              ({formatDepthSi(selectedSpot.depth_calibration.depthM)})
                            </span>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* 스크롤 가능한 상세 설정 영역 (1-Tap 콤보 프리셋 최대 8개 + 가변 미끼/채비) */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 pb-6 space-y-3.5 divide-y divide-slate-800/60">
              {/* Layer 1: 내 1-Tap 콤보 프리셋 (낚싯대 종류 / 길이 / 합사 호수, 최대 8개 입력/삭제) */}
              <div className="space-y-2 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-cyan-300">
                    {t('tackle.comboLayer', undefined, uiLocale)}
                    <span className="ml-1 text-[10px] font-mono text-slate-400">
                      ({presetStore.presets.length}/{MAX_TACKLE_PRESETS})
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={presetStore.presets.length >= MAX_TACKLE_PRESETS}
                    onClick={() => {
                      const label = formatPresetComboLabel(tackleConfig, uiLocale);
                      const nextStore = saveCurrentRigAsPreset(label, tackleConfig);
                      setPresetStore(nextStore);
                    }}
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                      presetStore.presets.length >= MAX_TACKLE_PRESETS
                        ? 'border-slate-700 bg-slate-900 text-slate-500 cursor-not-allowed'
                        : 'border-cyan-500/40 bg-cyan-950/60 hover:bg-cyan-900/70 text-cyan-200'
                    }`}
                  >
                    + {t('tackle.saveCombo', undefined, uiLocale)}
                  </button>
                </div>

                {/* 저장된 내 콤보 슬롯 (최대 8개, 1-Tap 선택 + 개별 삭제) */}
                {presetStore.presets.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-700/80 bg-slate-900/40 px-2.5 py-2 text-[10.5px] text-slate-400 text-center">
                    {uiLocale === 'ja'
                      ? '下のロッド・PE・仕掛けを設定し「+ コンボ保存」で最大8個まで登録できます。'
                      : uiLocale === 'en'
                        ? 'Configure rod/PE/rig below and tap "+ Save Combo" (up to 8 presets).'
                        : '아래에서 낚싯대·길이·합사를 고른 뒤 "+ 콤보 저장"으로 최대 8개까지 등록하세요.'}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {presetStore.presets.map((p) => {
                      const isActive = presetStore.activePresetId === p.id;
                      return (
                        <div
                          key={p.id}
                          className={`inline-flex items-center rounded-lg border transition ${
                            isActive
                              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100 shadow-sm'
                              : 'border-slate-700 bg-slate-900 hover:border-cyan-500/60 text-slate-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              const loaded = selectTacklePreset(p.id);
                              if (loaded) {
                                setTackleConfig(loaded);
                                setPresetStore(loadTacklePresetStore());
                              }
                            }}
                            className="px-2 py-1 text-[10.5px] font-semibold text-left"
                          >
                            {localizePresetDisplayName(p, uiLocale)}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const nextStore = deleteTacklePreset(p.id);
                              setPresetStore(nextStore);
                            }}
                            className="pr-1.5 pl-0.5 py-1 text-slate-400 hover:text-rose-400 transition"
                            aria-label={uiLocale === 'ja' ? 'プリセット削除' : uiLocale === 'en' ? 'Delete preset' : '프리셋 삭제'}
                            title={uiLocale === 'ja' ? '削除' : uiLocale === 'en' ? 'Delete' : '삭제'}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 1. 로드 구분 (루어대 vs 원투대) 및 가변 미끼/채비 설정 */}
              <div className="space-y-1.5 pt-2">
                <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      const newPower: RodPower = tackleConfig.rodPower === 'SURF' ? 'ML' : tackleConfig.rodPower;
                      const newLenM = tackleConfig.rodType === 'SURF' ? 2.6 : tackleConfig.rodLengthM;
                      const nextBaitType = tackleConfig.baitConfig?.type === 'LIVE' ? 'LURE' : (tackleConfig.baitConfig?.type || 'LURE');
                      updateTackle({
                        rodPower: newPower,
                        rodLengthM: newLenM,
                        baitType: nextBaitType,
                      });
                    }}
                    className={`flex-1 py-1.5 text-center text-xs sm:text-sm font-bold rounded-md transition cursor-pointer ${
                      tackleConfig.rodType === 'LURE'
                        ? 'bg-cyan-500 text-slate-950 shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    🎣 {uiLocale === 'ja' ? 'ルアーロッド' : uiLocale === 'en' ? 'Lure Rod' : '루어대'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const newLenM = [2.7, 3.3, 4.2, 4.5, 5.4].includes(tackleConfig.rodLengthM as any) ? tackleConfig.rodLengthM : 4.2;
                      const newW = tackleConfig.weightGrams < 30 ? 93.8 : tackleConfig.weightGrams;
                      updateTackle({
                        weightGrams: newW,
                        rodPower: 'SURF',
                        rodLengthM: newLenM,
                        baitType: 'LIVE',
                      });
                    }}
                    className={`flex-1 py-1.5 text-center text-xs sm:text-sm font-bold rounded-md transition cursor-pointer ${
                      tackleConfig.rodType === 'SURF'
                        ? 'bg-amber-500 text-slate-950 shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    🌊 {uiLocale === 'ja' ? '投げ竿' : uiLocale === 'en' ? 'Surf Rod' : '원투대'}
                  </button>
                </div>

                {/* 루어대: 파워 등급 & 1.6~3.0m 전장 */}
                {tackleConfig.rodType === 'LURE' ? (
                  <div className="space-y-2 bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
                    <div className="grid grid-cols-6 gap-1">
                      {(['UL', 'L', 'ML', 'M', 'MH', 'H'] as RodPower[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => updateTackle({ rodPower: p })}
                          className={`py-1.5 rounded text-xs font-bold font-mono transition ${
                            tackleConfig.rodPower === p
                              ? 'bg-cyan-500 text-slate-950 shadow ring-1 ring-cyan-300'
                              : 'bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>

                    {/* 루어대 전장 버튼 (m 단위) */}
                    <div className="space-y-1.5 pt-1.5 border-t border-slate-800/80">
                      <div className="flex justify-between items-center text-xs sm:text-sm">
                        <span className="text-slate-300">
                          {uiLocale === 'ja' ? 'ロッド全長:' : uiLocale === 'en' ? 'Rod Length:' : '루어대 전장:'}
                        </span>
                        <span className="font-mono font-bold text-cyan-300">
                          {tackleConfig.rodLengthM.toFixed(1)}m
                        </span>
                      </div>
                      <div className="px-1">
                        <input
                          type="range"
                          min={1.6}
                          max={3.0}
                          step={0.1}
                          value={tackleConfig.rodLengthM}
                          onChange={(e) => updateTackle({ rodLengthM: Number(e.target.value) })}
                          className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {[1.8, 2.1, 2.4, 2.6, 3.0].map((mVal) => (
                          <button
                            key={mVal}
                            type="button"
                            onClick={() => updateTackle({ rodLengthM: mVal })}
                            className={`px-2.5 py-1 rounded text-xs font-mono transition ${
                              Math.abs(tackleConfig.rodLengthM - mVal) < 0.05
                                ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-400/80 font-bold'
                                : 'bg-slate-900/90 text-slate-400 hover:text-slate-200 border border-slate-800'
                            }`}
                          >
                            {mVal.toFixed(1)}m
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  /* 원투대: 고정 규격 전장 */
                  <div className="bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
                    <div className="grid grid-cols-5 gap-1">
                      {[2.7, 3.3, 4.2, 4.5, 5.4].map((mVal) => (
                        <button
                          key={mVal}
                          type="button"
                          onClick={() => updateTackle({ rodPower: 'SURF', rodLengthM: mVal })}
                          className={`py-2 px-1 rounded flex items-center justify-center transition cursor-pointer ${
                            Math.abs(tackleConfig.rodLengthM - mVal) < 0.05
                              ? 'bg-amber-500 text-slate-950 font-bold shadow ring-1 ring-amber-300'
                              : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                          }`}
                        >
                          <span className="text-xs font-mono font-bold">{mVal.toFixed(1)}m</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 루어대 선택 시: 미끼 종류 (루어 / 캐스팅볼 / 메탈) 상세 설정 */}
              {tackleConfig.rodType === 'LURE' ? (
                <div className="space-y-3 pt-3">
                  <div className="flex justify-between items-center text-xs sm:text-sm">
                    <span className="text-slate-300 font-medium">
                      {uiLocale === 'ja' ? 'ルアー・仕掛け:' : uiLocale === 'en' ? 'Bait / Rig:' : '미끼 종류:'}
                    </span>
                    <span className="font-mono text-cyan-300 text-xs font-semibold">
                      {tackleConfig.baitConfig?.type === 'CASTING_BALL' ? (
                        tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT' ? (
                          uiLocale === 'ja'
                            ? `円錐ウキ ${formatHoLabel(tackleConfig.baitConfig.castingBallHo ?? 1.0, uiLocale)}(${tackleConfig.baitConfig.castingBallWeightGrams ?? getVariantFloatWeightByHo(tackleConfig.baitConfig.castingBallHo ?? 1.0)}g) + ジグヘッド ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                            : uiLocale === 'en'
                              ? `Float ${formatHoLabel(tackleConfig.baitConfig.castingBallHo ?? 1.0, uiLocale)} (${tackleConfig.baitConfig.castingBallWeightGrams ?? getVariantFloatWeightByHo(tackleConfig.baitConfig.castingBallHo ?? 1.0)}g) + Jighead ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                              : `구멍찌 ${tackleConfig.baitConfig.castingBallHo ?? 1.0}호(${tackleConfig.baitConfig.castingBallWeightGrams ?? getVariantFloatWeightByHo(tackleConfig.baitConfig.castingBallHo ?? 1.0)}g) + 지그헤드 ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                        ) : (
                          uiLocale === 'ja'
                            ? `フロート(${tackleConfig.baitConfig.castingBallSinkType ?? 'F'}) ${tackleConfig.baitConfig.castingBallWeightGrams ?? 10.0}g + ジグヘッド ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                            : uiLocale === 'en'
                              ? `Bombarda(${tackleConfig.baitConfig.castingBallSinkType ?? 'F'}) ${tackleConfig.baitConfig.castingBallWeightGrams ?? 10.0}g + Jighead ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                              : `던질찌(${tackleConfig.baitConfig.castingBallSinkType ?? 'F'}) ${tackleConfig.baitConfig.castingBallWeightGrams ?? 10.0}g + 지그헤드 ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                        )
                      ) : tackleConfig.baitConfig?.type === 'METAL' ? (
                        uiLocale === 'ja'
                          ? `メタル ${tackleConfig.baitConfig.metalWeightGrams ?? 20}g`
                          : uiLocale === 'en'
                            ? `Metal ${tackleConfig.baitConfig.metalWeightGrams ?? 20}g`
                            : `메탈 ${tackleConfig.baitConfig.metalWeightGrams ?? 20}g`
                      ) : tackleConfig.baitConfig?.lureSubMode === 'JUKKUMI' ? (
                        (tackleConfig.baitConfig.sinkerWeightGrams ?? 0) === 0
                          ? uiLocale === 'ja'
                            ? `エギ ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g (0g)`
                            : uiLocale === 'en'
                              ? `Egi ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g (0g)`
                              : `에기 ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g (0g)`
                          : uiLocale === 'ja'
                            ? `エギ ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g + オモリ ${tackleConfig.baitConfig.sinkerWeightGrams}g`
                            : uiLocale === 'en'
                              ? `Egi ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g + Sinker ${tackleConfig.baitConfig.sinkerWeightGrams}g`
                              : `에기 ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g + 봉돌 ${tackleConfig.baitConfig.sinkerWeightGrams}g`
                      ) : (
                        `${tackleConfig.baitConfig?.lengthInches ?? 2}${uiLocale === 'ko' ? '인치' : '"'} ${getLureShapeLabel(tackleConfig.baitConfig?.shape ?? 'GRUB', uiLocale)} (${tackleConfig.weightGrams}g)`
                      )}
                    </span>
                  </div>

                  {/* 미끼 종류 3개 탭: 루어 vs 캐스팅볼 vs 메탈 */}
                  <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
                    <button
                      type="button"
                      onClick={() => updateTackle({ baitType: 'LURE' })}
                      className={`flex-1 py-1.5 text-center text-xs font-bold rounded-md transition cursor-pointer ${
                        tackleConfig.baitConfig?.type === 'LURE' || !tackleConfig.baitConfig?.type
                          ? 'bg-cyan-500 text-slate-950 shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      🐟 {uiLocale === 'ja' ? 'ルアー' : uiLocale === 'en' ? 'Lure' : '루어'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateTackle({ baitType: 'CASTING_BALL' })}
                      className={`flex-1 py-1.5 text-center text-xs font-bold rounded-md transition cursor-pointer ${
                        tackleConfig.baitConfig?.type === 'CASTING_BALL'
                          ? 'bg-cyan-500 text-slate-950 shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      ⚪ {uiLocale === 'ja' ? 'フロート' : uiLocale === 'en' ? 'Float/Bombarda' : '캐스팅볼'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateTackle({ baitType: 'METAL' })}
                      className={`flex-1 py-1.5 text-center text-xs font-bold rounded-md transition cursor-pointer ${
                        tackleConfig.baitConfig?.type === 'METAL'
                          ? 'bg-cyan-500 text-slate-950 shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      ⚡ {uiLocale === 'ja' ? 'メタル' : uiLocale === 'en' ? 'Metal' : '메탈'}
                    </button>
                  </div>

                  {/* 1) 루어 선택 시: 추/봉돌 무게(그램, 온스, 주꾸미/애기) + 루어 길이 + 루어 형상 */}
                  {(tackleConfig.baitConfig?.type === 'LURE' || !tackleConfig.baitConfig?.type) && (
                    <div className="space-y-3 p-2.5 bg-slate-900/60 rounded-xl border border-slate-800">
                      {/* 카테고리 탭 (그램, 온스, 주꾸미/애기) */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-300 font-medium">
                            {uiLocale === 'ja' ? 'ルアー細分類:' : uiLocale === 'en' ? 'Lure Category:' : '루어 세부 분류:'}
                          </span>
                          <span className="font-mono font-bold text-cyan-300">
                            {tackleConfig.baitConfig?.lureSubMode === 'JUKKUMI' ? (
                              (tackleConfig.baitConfig.sinkerWeightGrams ?? 0) === 0
                                ? `${uiLocale === 'ja' ? '計 ' : uiLocale === 'en' ? 'Total ' : '총 '}${(tackleConfig.baitConfig.egiWeightGrams ?? 15)}g (0g)`
                                : `${uiLocale === 'ja' ? '計 ' : uiLocale === 'en' ? 'Total ' : '총 '}${(tackleConfig.baitConfig.egiWeightGrams ?? 15) + (tackleConfig.baitConfig.sinkerWeightGrams ?? 0)}g`
                            ) : (
                              `${tackleConfig.weightGrams}g (${getWeightDescription(tackleConfig.weightGrams, tackleConfig.baitConfig, uiLocale)})`
                            )}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-900 rounded-lg border border-slate-800">
                          {[
                            {
                              cat: 'JIG' as LureSubMode,
                              label: uiLocale === 'ja' ? 'グラム(JIG)' : uiLocale === 'en' ? 'Grams (JIG)' : '그램(JIG)',
                              desc: '1~5g',
                            },
                            {
                              cat: 'OZ' as LureSubMode,
                              label: uiLocale === 'ja' ? 'オンス(OZ)' : uiLocale === 'en' ? 'Ounces (OZ)' : '온스(OZ)',
                              desc: '1/32~2oz',
                            },
                            {
                              cat: 'JUKKUMI' as LureSubMode,
                              label: uiLocale === 'ja' ? 'エギング' : uiLocale === 'en' ? 'Egi / Squid' : '주꾸미/애기',
                              desc: uiLocale === 'ja' ? 'エギ+オモリ(0g~)' : uiLocale === 'en' ? 'Egi+Sinker(0g+)' : '에기+봉돌(0g~)',
                            },
                          ].map((tab) => {
                            const isCurrent = (tackleConfig.baitConfig?.lureSubMode || 'OZ') === tab.cat;
                            return (
                              <button
                                key={tab.cat}
                                type="button"
                                onClick={() => updateTackle({ lureSubMode: tab.cat })}
                                className={`py-1.5 rounded text-center transition cursor-pointer ${
                                  isCurrent
                                    ? 'bg-slate-800 text-cyan-300 font-bold border border-cyan-500/50 shadow-xs'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                <div className="text-xs leading-tight">{tab.label}</div>
                                <div className="text-[9.5px] opacity-75 font-mono leading-tight">{tab.desc}</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* 1.2 주꾸미/에기 선택 시: 에기 무게 + 추 무게 (0g 노싱커 포함), 루어 길이 및 형상은 숨김 */}
                      {tackleConfig.baitConfig?.lureSubMode === 'JUKKUMI' ? (
                        <div className="space-y-3 pt-1 border-t border-slate-800/80">
                          {/* 에기(애기) 무게 */}
                          <div className="space-y-1.5">
                            <div className="flex justify-between items-center text-xs">
                              <span className="text-slate-300 font-medium">
                                {uiLocale === 'ja' ? 'エギ重量:' : uiLocale === 'en' ? 'Egi Weight:' : '에기(애기) 무게:'}
                              </span>
                              <span className="font-mono font-bold text-cyan-300">
                                {tackleConfig.baitConfig.egiWeightGrams ?? 15}g
                              </span>
                            </div>
                            <div className="grid grid-cols-5 gap-1">
                              {EGI_WEIGHT_PRESETS.map((preset) => (
                                <button
                                  key={preset.ho}
                                  type="button"
                                  onClick={() => updateTackle({ egiWeightGrams: preset.weightGrams })}
                                  className={`py-1 rounded text-xs font-mono transition text-center ${
                                    Math.abs((tackleConfig.baitConfig?.egiWeightGrams ?? 15) - preset.weightGrams) < 0.2
                                      ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                      : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                                  }`}
                                >
                                  <div className="font-bold">{formatHoLabel(preset.ho.toFixed(1), uiLocale)}</div>
                                  <div className="text-[9.5px] opacity-75">{preset.weightGrams}g</div>
                                </button>
                              ))}
                            </div>
                            <div className="px-1 pt-0.5">
                              <input
                                type="range"
                                min={5}
                                max={35}
                                step={0.5}
                                value={tackleConfig.baitConfig.egiWeightGrams ?? 15}
                                onChange={(e) => updateTackle({ egiWeightGrams: parseFloat(e.target.value) })}
                                className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                              />
                              <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                                <span>{formatHoLabel('2.0', uiLocale)}(6.5g)</span>
                                <span>{formatHoLabel('2.5', uiLocale)}(10g)</span>
                                <span>{formatHoLabel('3.0', uiLocale)}(15g)</span>
                                <span>{formatHoLabel('3.5', uiLocale)}(20g)</span>
                                <span>{formatHoLabel('4.0', uiLocale)}(25g)</span>
                              </div>
                            </div>
                          </div>

                          {/* 추(봉돌) 무게: 0g ~ 6호(22.5g) */}
                          <div className="space-y-1.5 pt-1.5 border-t border-slate-800/80">
                            <div className="flex justify-between items-center text-xs">
                              <span className="text-slate-300 font-medium">
                                {uiLocale === 'ja' ? 'オモリ重量:' : uiLocale === 'en' ? 'Sinker Weight:' : '추/봉돌 무게:'}
                              </span>
                              <span className="font-mono font-bold text-cyan-300">
                                {(tackleConfig.baitConfig.sinkerWeightGrams ?? 0) === 0 ? (
                                  <span className="text-emerald-400">0g</span>
                                ) : (
                                  `${tackleConfig.baitConfig.sinkerWeightGrams ?? 0}g (${uiLocale === 'ja' ? '約 ' : uiLocale === 'en' ? '~' : '약 '}${formatHoLabel(Math.round(((tackleConfig.baitConfig.sinkerWeightGrams ?? 0) / 3.75) * 10) / 10, uiLocale)})`
                                )}
                              </span>
                            </div>
                            <div className="grid grid-cols-5 gap-1">
                              {JUKKUMI_SINKER_PRESETS.map((preset) => (
                                <button
                                  key={preset.ho}
                                  type="button"
                                  onClick={() => updateTackle({ sinkerWeightGrams: preset.weightGrams })}
                                  className={`py-1 rounded text-xs font-mono transition text-center ${
                                    Math.abs((tackleConfig.baitConfig?.sinkerWeightGrams ?? 0) - preset.weightGrams) < 0.2
                                      ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                      : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                                  }`}
                                >
                                  <div className="font-bold">{preset.ho === 0 ? '0g' : formatHoLabel(preset.ho, uiLocale)}</div>
                                  {preset.ho > 0 && (
                                    <div className="text-[9.5px] opacity-75">{preset.weightGrams}g</div>
                                  )}
                                </button>
                              ))}
                            </div>
                            <div className="px-1 pt-0.5">
                              <input
                                type="range"
                                min={0}
                                max={22.5}
                                step={0.5}
                                value={Math.min(22.5, tackleConfig.baitConfig.sinkerWeightGrams ?? 0)}
                                onChange={(e) => updateTackle({ sinkerWeightGrams: parseFloat(e.target.value) })}
                                className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                              />
                              <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                                <span className="text-emerald-400">0g</span>
                                <span>11.3g({formatHoLabel(3, uiLocale)})</span>
                                <span>15g({formatHoLabel(4, uiLocale)})</span>
                                <span>18.8g({formatHoLabel(5, uiLocale)})</span>
                                <span>22.5g({formatHoLabel(6, uiLocale)})</span>
                              </div>
                            </div>
                          </div>

                          <div className="text-[10.5px] text-cyan-400/80 leading-tight">
                            {uiLocale === 'ja'
                              ? '* コウイカ・イイダコはオモリ(3~6号)、アオリイカは0g(エギ単体)仕掛けとして飛距離と沈下速度を計算します。'
                              : uiLocale === 'en'
                                ? '* Calculates casting distance & sink rate with sinker (#3–#6) for cuttlefish/octopus or 0g (egi-only) for squid.'
                                : '* 주꾸미·갑오징어는 봉돌(3~6호), 무늬오징어·한치는 0g(에기 단독) 채비로 캐스팅 비거리와 침강 속도가 계산됩니다.'}
                          </div>
                        </div>
                      ) : (
                        /* 그램 / 온스 선택 시: 추/봉돌 프리셋 + 슬라이더 + 루어 길이 + 루어 형상 */
                        <div className="space-y-3 pt-1 border-t border-slate-800/80">
                          {/* 프리셋 버튼 목록 */}
                          <div className="space-y-1.5">
                            <div className="text-[11px] text-slate-400">
                              {uiLocale === 'ja' ? 'オモリ / ジグヘッドプリセット:' : uiLocale === 'en' ? 'Sinker / Jighead Presets:' : '봉돌 / 지그헤드 프리셋:'}
                            </div>
                            <div className="flex flex-wrap gap-1 p-1.5 bg-slate-900/70 rounded-lg border border-slate-800">
                              {WEIGHT_PRESETS.filter(
                                (p) => p.category === (tackleConfig.baitConfig?.lureSubMode || 'OZ')
                              ).map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() => updateTackle({ weightGrams: preset.weightGrams })}
                                  className={`px-2.5 py-1 rounded text-xs font-mono flex items-center gap-0.5 transition ${
                                    Math.abs(tackleConfig.weightGrams - preset.weightGrams) < 0.15
                                      ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                      : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                                  }`}
                                >
                                  <span>{preset.label}</span>
                                  {tackleConfig.baitConfig?.lureSubMode === 'JIG' && (
                                    <span className="text-[9.5px] opacity-75">({getJigSubLabel(preset.id, preset.subLabel, uiLocale)})</span>
                                  )}
                                </button>
                              ))}
                            </div>

                            {/* 슬라이더 */}
                            <div className="px-1 pt-0.5">
                              <input
                                type="range"
                                min={1}
                                max={60}
                                step={1}
                                value={Math.min(60, Math.round(tackleConfig.weightGrams))}
                                onChange={(e) => updateTackle({ weightGrams: Number(e.target.value) })}
                                className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                              />
                              <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                                <span>1g</span>
                                <span>14g(1/2oz)</span>
                                <span>28g(1oz)</span>
                                <span>60g</span>
                              </div>
                            </div>
                          </div>

                          {/* 루어 길이 */}
                          <div className="pt-1.5 border-t border-slate-800/80">
                            <div className="text-[11px] text-slate-400 mb-1">
                              {uiLocale === 'ja' ? 'ワーム長さ:' : uiLocale === 'en' ? 'Lure Length:' : '루어 길이:'}
                            </div>
                            <div className="grid grid-cols-4 gap-1">
                              {[1, 2, 3, 4].map((len) => (
                                <button
                                  key={len}
                                  type="button"
                                  onClick={() => updateTackle({ baitLength: len })}
                                  className={`py-1 rounded text-xs font-mono transition ${
                                    (tackleConfig.baitConfig?.lengthInches || 2) === len
                                      ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                      : 'bg-slate-900 text-slate-400 border border-slate-800'
                                  }`}
                                >
                                  {len}{uiLocale === 'ko' ? '인치' : '"'}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* 루어 형상 */}
                          <div>
                            <div className="text-[11px] text-slate-400 mb-1">
                              {uiLocale === 'ja' ? 'ワーム形状:' : uiLocale === 'en' ? 'Lure Shape:' : '루어 형상:'}
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                              {LURE_SHAPES.map((shp) => (
                                <button
                                  key={shp}
                                  type="button"
                                  onClick={() => updateTackle({ baitShape: shp })}
                                  className={`py-1 rounded text-[11px] font-medium transition ${
                                    (tackleConfig.baitConfig?.shape || 'GRUB') === shp
                                      ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                      : 'bg-slate-900 text-slate-400 border border-slate-800'
                                  }`}
                                >
                                  {getLureShapeLabel(shp, uiLocale)}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 2) 캐스팅볼 선택 시: 던질찌 vs 구멍찌 선택 + 지그헤드 무게 + 루어 길이 + 루어 형상 */}
                  {tackleConfig.baitConfig?.type === 'CASTING_BALL' && (
                    <div className="space-y-3 p-2.5 bg-slate-900/60 rounded-xl border border-slate-800">
                      {/* 서브모드 탭: 던질찌 vs 구멍찌 */}
                      <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
                        <button
                          type="button"
                          onClick={() => updateTackle({ castingBallSubMode: 'REAL_BALL' })}
                          className={`flex-1 py-1.5 text-center text-xs font-bold rounded-md transition ${
                            (tackleConfig.baitConfig.castingBallSubMode || 'REAL_BALL') === 'REAL_BALL'
                              ? 'bg-cyan-500 text-slate-950 shadow'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          ⚪ {uiLocale === 'ja' ? 'フロート' : uiLocale === 'en' ? 'Bombarda' : '던질찌'}
                        </button>
                        <button
                          type="button"
                          onClick={() => updateTackle({ castingBallSubMode: 'VARIANT_FLOAT' })}
                          className={`flex-1 py-1.5 text-center text-xs font-bold rounded-md transition ${
                            tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT'
                              ? 'bg-cyan-500 text-slate-950 shadow'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          🎯 {uiLocale === 'ja' ? '円錐ウキ' : uiLocale === 'en' ? 'Slip Float' : '구멍찌'}
                        </button>
                      </div>

                      {/* 2.1 구멍찌: 규격표 직접 선택 (호수/무게/여부력/추천 지그헤드) + 1~40g 슬라이더 */}
                      {tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT' ? (
                        <div className="space-y-2">
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-slate-300 font-medium">
                              {uiLocale === 'ja' ? '円錐ウキ規格 / 重量:' : uiLocale === 'en' ? 'Float Size / Weight:' : '구멍찌 규격 / 무게:'}
                            </span>
                            <span className="font-mono font-bold text-cyan-300">
                              {tackleConfig.baitConfig.castingBallWeightGrams ?? getVariantFloatWeightByHo(tackleConfig.baitConfig.castingBallHo ?? 1.0)}g
                              <span className="text-[10.5px] text-slate-400 font-normal ml-1">
                                ({formatHoLabel(tackleConfig.baitConfig.castingBallHo ?? 1.0, uiLocale)})
                              </span>
                            </span>
                          </div>

                          {/* 구멍찌 규격 선택 표 (버튼 없이 표 행 클릭으로 선택) */}
                          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/70">
                            <table className="w-full text-[11px] font-mono text-center border-collapse">
                              <thead>
                                <tr className="bg-slate-900/90 text-slate-400 border-b border-slate-800">
                                  <th className="py-1.5 px-1.5 font-semibold">{uiLocale === 'ja' ? '号数' : uiLocale === 'en' ? 'Size' : '호수'}</th>
                                  <th className="py-1.5 px-1.5 font-semibold">{uiLocale === 'ja' ? '自重' : uiLocale === 'en' ? 'Weight' : '무게'}</th>
                                  <th className="py-1.5 px-1.5 font-semibold">{uiLocale === 'ja' ? '余浮力' : uiLocale === 'en' ? 'Buoyancy' : '여부력'}</th>
                                  <th className="py-1.5 px-1.5 font-semibold">{uiLocale === 'ja' ? '推奨JH' : uiLocale === 'en' ? 'Rec. JH' : '추천 지그헤드'}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/70">
                                {VARIANT_FLOAT_HO_PRESETS.map((row) => {
                                  const isRowSelected =
                                    Math.abs((tackleConfig.baitConfig?.castingBallHo ?? 1.0) - row.ho) < 0.05 &&
                                    Math.abs((tackleConfig.baitConfig?.castingBallWeightGrams ?? row.weightGrams) - row.weightGrams) < 0.1;
                                  return (
                                    <tr
                                      key={row.ho}
                                      role="button"
                                      tabIndex={0}
                                      onClick={() => updateTackle({ castingBallHo: row.ho, castingBallWeightGrams: row.weightGrams })}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          updateTackle({ castingBallHo: row.ho, castingBallWeightGrams: row.weightGrams });
                                        }
                                      }}
                                      className={`cursor-pointer transition focus:outline-none focus:ring-1 focus:ring-cyan-400 ${
                                        isRowSelected
                                          ? 'bg-cyan-500/25 text-cyan-200 font-bold'
                                          : 'text-slate-300 hover:bg-slate-800/60'
                                      }`}
                                    >
                                      <td className="py-1.5 px-1.5">{formatHoLabel(row.ho.toFixed(1), uiLocale)}</td>
                                      <td className="py-1.5 px-1.5">{row.weightGrams}g</td>
                                      <td className="py-1.5 px-1.5">{row.buoyancyG}g</td>
                                      <td className="py-1.5 px-1.5 text-emerald-300">{row.recJighead}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          {/* 무게 슬라이더 (1~40g) */}
                          <div className="px-1 pt-0.5">
                            <input
                              type="range"
                              min={1}
                              max={40}
                              step={0.5}
                              value={Math.max(1, Math.min(40, tackleConfig.baitConfig.castingBallWeightGrams ?? getVariantFloatWeightByHo(tackleConfig.baitConfig.castingBallHo ?? 1.0)))}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                updateTackle({ castingBallWeightGrams: val });
                              }}
                              className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                            />
                            <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                              <span>1g</span>
                              <span>10g</span>
                              <span>20g</span>
                              <span>30g</span>
                              <span>40g</span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        /* 2.1 던질찌: F/SS/S 타입 + 버튼 3/5/7/10/20g + 슬라이더 1~40g */
                        <div className="space-y-2">
                          <div className="space-y-1">
                            <div className="flex justify-between items-center text-xs">
                              <span className="text-slate-300 font-medium">
                                {uiLocale === 'ja' ? 'フロートタイプ:' : uiLocale === 'en' ? 'Bombarda Type:' : '던질찌 타입:'}
                              </span>
                              <span className="font-mono font-bold text-cyan-300">
                                {(tackleConfig.baitConfig.castingBallSinkType ?? 'F') === 'F'
                                  ? uiLocale === 'ja' ? 'F (フローティング)' : uiLocale === 'en' ? 'F (Floating)' : 'F (플로팅)'
                                  : tackleConfig.baitConfig.castingBallSinkType === 'SS'
                                    ? uiLocale === 'ja' ? 'SS (スローシンキング)' : uiLocale === 'en' ? 'SS (Slow Sinking)' : 'SS (슬로우싱킹)'
                                    : uiLocale === 'ja' ? 'S (シンキング)' : uiLocale === 'en' ? 'S (Sinking)' : 'S (싱킹)'}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                              {(['F', 'SS', 'S'] as const).map((sinkType) => (
                                <button
                                  key={sinkType}
                                  type="button"
                                  onClick={() => updateTackle({ castingBallSinkType: sinkType })}
                                  className={`py-1.5 rounded text-xs font-bold transition text-center ${(tackleConfig.baitConfig?.castingBallSinkType ?? 'F') === sinkType ? 'bg-cyan-500 text-slate-950 shadow' : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'}`}
                                >
                                  {sinkType === 'F'
                                    ? uiLocale === 'ja' ? 'F フローティング' : uiLocale === 'en' ? 'F Float' : 'F 플로팅'
                                    : sinkType === 'SS'
                                      ? uiLocale === 'ja' ? 'SS スロー' : uiLocale === 'en' ? 'SS Slow' : 'SS 슬로우'
                                      : uiLocale === 'ja' ? 'S シンキング' : uiLocale === 'en' ? 'S Sink' : 'S 싱킹'}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-slate-300 font-medium">
                              {uiLocale === 'ja' ? 'フロート重量:' : uiLocale === 'en' ? 'Bombarda Weight:' : '던질찌 무게:'}
                            </span>
                            <span className="font-mono font-bold text-cyan-300">
                              {tackleConfig.baitConfig.castingBallWeightGrams ?? 10.0}g
                            </span>
                          </div>

                          {/* 퀵 프리셋 버튼 */}
                          <div className="grid grid-cols-5 gap-1">
                            {REAL_CASTING_BALL_PRESETS.map((wVal) => (
                              <button
                                key={wVal}
                                type="button"
                                onClick={() => updateTackle({ castingBallWeightGrams: wVal })}
                                className={`py-1.5 rounded text-xs font-mono transition text-center ${
                                  Math.abs((tackleConfig.baitConfig?.castingBallWeightGrams ?? 10.0) - wVal) < 0.2
                                    ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                                }`}
                              >
                                <div className="font-bold">{wVal}g</div>
                              </button>
                            ))}
                          </div>

                          {/* 슬라이더 (1~40g) */}
                          <div className="px-1 pt-0.5">
                            <input
                              type="range"
                              min={1}
                              max={40}
                              step={1}
                              value={Math.max(1, Math.min(40, tackleConfig.baitConfig.castingBallWeightGrams ?? 10.0))}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                updateTackle({ castingBallWeightGrams: val });
                              }}
                              className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                            />
                            <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                              <span>1g</span>
                              <span>10g</span>
                              <span>20g</span>
                              <span>30g</span>
                              <span>40g</span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* 지그헤드 무게: 그램, 온스 */}
                      <div className="space-y-1.5 pt-1.5 border-t border-slate-800/80">
                        <div className="flex justify-between items-center text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-300 font-medium">
                              {uiLocale === 'ja' ? 'ジグヘッド重量:' : uiLocale === 'en' ? 'Jighead Weight:' : '지그헤드 무게:'}
                            </span>
                            <div className="flex rounded bg-slate-900 border border-slate-800 p-0.5">
                              <button
                                type="button"
                                onClick={() => setJigheadUnit('g')}
                                className={`px-1.5 py-0.5 text-[10px] rounded transition ${
                                  jigheadUnit === 'g' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-400'
                                }`}
                              >
                                {uiLocale === 'ja' ? 'g' : uiLocale === 'en' ? 'g' : '그램'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setJigheadUnit('oz')}
                                className={`px-1.5 py-0.5 text-[10px] rounded transition ${
                                  jigheadUnit === 'oz' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-400'
                                }`}
                              >
                                {uiLocale === 'ja' ? 'oz' : uiLocale === 'en' ? 'oz' : '온스'}
                              </button>
                            </div>
                          </div>
                          <span className="font-mono font-bold text-cyan-300">
                            {tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g
                          </span>
                        </div>

                        {/* 지그헤드 프리셋 버튼 */}
                        <div className={`grid ${jigheadUnit === 'g' ? 'grid-cols-4' : 'grid-cols-5'} gap-1`}>
                          {JIGHEAD_PRESETS.filter((p) => p.type === jigheadUnit).map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => updateTackle({ jigheadWeightGrams: preset.weightGrams })}
                              className={`py-1 rounded text-xs font-mono transition text-center ${
                                Math.abs((tackleConfig.baitConfig?.jigheadWeightGrams ?? 1.0) - preset.weightGrams) < 0.1
                                  ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>

                        {/* 지그헤드 슬라이더 (0.5~20g) */}
                        <div className="px-1 pt-0.5">
                          <input
                            type="range"
                            min={0.5}
                            max={20.0}
                            step={0.5}
                            value={Math.max(0.5, Math.min(20.0, tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0))}
                            onChange={(e) => updateTackle({ jigheadWeightGrams: parseFloat(e.target.value) })}
                            className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                          />
                          <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                            <span>0.5g</span>
                            <span>5g</span>
                            <span>10g</span>
                            <span>15g</span>
                            <span>20g</span>
                          </div>
                        </div>
                      </div>

                      {/* 루어 길이 */}
                      <div className="pt-1.5 border-t border-slate-800/80">
                        <div className="text-[11px] text-slate-400 mb-1">
                          {uiLocale === 'ja' ? 'ワーム長さ:' : uiLocale === 'en' ? 'Lure Length:' : '루어 길이:'}
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {[1, 2, 3, 4].map((len) => (
                            <button
                              key={len}
                              type="button"
                              onClick={() => updateTackle({ baitLength: len })}
                              className={`py-1 rounded text-xs font-mono transition ${
                                (tackleConfig.baitConfig?.lengthInches || 2) === len
                                  ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                  : 'bg-slate-900 text-slate-400 border border-slate-800'
                              }`}
                            >
                              {len}{uiLocale === 'ko' ? '인치' : '"'}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 루어 형상 */}
                      <div>
                        <div className="text-[11px] text-slate-400 mb-1">
                          {uiLocale === 'ja' ? 'ワーム形状:' : uiLocale === 'en' ? 'Lure Shape:' : '루어 형상:'}
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {LURE_SHAPES.map((shp) => (
                            <button
                              key={shp}
                              type="button"
                              onClick={() => updateTackle({ baitShape: shp })}
                              className={`py-1 rounded text-[11px] font-medium transition ${
                                (tackleConfig.baitConfig?.shape || 'GRUB') === shp
                                  ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                  : 'bg-slate-900 text-slate-400 border border-slate-800'
                              }`}
                            >
                              {getLureShapeLabel(shp, uiLocale)}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="text-[10.5px] text-cyan-400/80 leading-tight">
                        {uiLocale === 'ja'
                          ? `* ${tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT' ? '円錐ウキ(空気抵抗係数 Cd 0.52)' : 'フロート(空気抵抗係数 Cd 0.36)'} + ジグヘッド + ワーム自重を合算して空力飛距離を計算します。`
                          : uiLocale === 'en'
                            ? `* Combines ${tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT' ? 'Slip Float (Cd 0.52)' : 'Bombarda (Cd 0.36)'} + jighead + worm weight for aerodynamic cast distance.`
                            : `* ${tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT' ? '구멍찌(공기저항계수 Cd 0.52)' : '던질찌(공기저항계수 Cd 0.36)'} + 지그헤드 + 웜 자중이 전체 채비 무게로 합산되어 공기역학적 비거리가 계산됩니다.`}
                      </div>
                    </div>
                  )}

                  {/* 3) 메탈 선택 시: 메탈 무게 (1~80g) */}
                  {tackleConfig.baitConfig?.type === 'METAL' && (
                    <div className="space-y-3 p-2.5 bg-slate-900/60 rounded-xl border border-slate-800">
                      {/* 메탈 무게: 1~80g */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-300 font-medium">
                            {uiLocale === 'ja' ? 'メタル重量 (1~80g):' : uiLocale === 'en' ? 'Metal Jig Weight (1–80g):' : '메탈 무게 (1~80g):'}
                          </span>
                          <span className="font-mono font-bold text-cyan-300">
                            {tackleConfig.baitConfig.metalWeightGrams ?? 20}g
                          </span>
                        </div>

                        {/* 메탈 무게 퀵 프리셋 버튼 (10g~40g) */}
                        <div className="grid grid-cols-4 gap-1">
                          {METAL_WEIGHT_PRESETS.map((wVal) => (
                            <button
                              key={wVal}
                              type="button"
                              onClick={() => updateTackle({ metalWeightGrams: wVal, weightGrams: wVal })}
                              className={`py-1 rounded text-xs font-mono transition text-center ${
                                Math.abs((tackleConfig.baitConfig?.metalWeightGrams ?? 20) - wVal) < 0.2
                                  ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                              }`}
                            >
                              {wVal}g
                            </button>
                          ))}
                        </div>

                        {/* 메탈 무게 슬라이더 (1~80g) */}
                        <div className="px-1 pt-0.5">
                          <input
                            type="range"
                            min={1}
                            max={80}
                            step={1}
                            value={tackleConfig.baitConfig.metalWeightGrams ?? 20}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              updateTackle({ metalWeightGrams: val, weightGrams: val });
                            }}
                            className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                          />
                          <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                            <span>1g</span>
                            <span>20g</span>
                            <span>40g</span>
                            <span>60g</span>
                            <span>80g</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-[10.5px] text-cyan-400/80 leading-tight">
                        {uiLocale === 'ja'
                          ? '* メタルジグは高比重と優れた空力特性により超遠投に最適化されています。'
                          : uiLocale === 'en'
                            ? '* Metal jigs feature high density and low air drag, optimized for long-distance casting.'
                            : '* 메탈 지그는 자체 중량과 우수한 공기역학으로 초원거리 캐스팅에 최적화되어 있습니다.'}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* 원투대 선택 시: 원투 봉돌 무게 선택 (현행대로) */
                <div className="space-y-2 pt-3">
                  <div className="flex justify-between items-center text-xs sm:text-sm">
                    <span className="text-slate-300 font-medium">
                      {uiLocale === 'ja' ? '投げオモリ重量:' : uiLocale === 'en' ? 'Surf Sinker Weight:' : '원투 봉돌 무게 선택:'}
                    </span>
                    <span className="font-mono font-bold text-amber-300">
                      {tackleConfig.weightGrams}g
                      <span className="text-[10.5px] text-slate-400 font-normal ml-1">
                        ({uiLocale === 'ja' ? '約 ' : uiLocale === 'en' ? '~' : '약 '}{formatHoLabel(Math.round((tackleConfig.weightGrams / 3.75) * 10) / 10, uiLocale)})
                      </span>
                    </span>
                  </div>

                  {/* 원투 봉돌 퀵 프리셋 버튼 (16~40호) */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 bg-slate-900/70 rounded-lg border border-slate-800">
                    {WEIGHT_PRESETS.filter((p) => p.category === 'SURF').map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => updateTackle({ weightGrams: preset.weightGrams })}
                        className={`py-1.5 px-1 rounded text-xs font-mono text-center transition ${
                          Math.abs(tackleConfig.weightGrams - preset.weightGrams) < 0.15
                            ? 'bg-amber-500 text-slate-950 font-bold shadow'
                            : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                        }`}
                      >
                        <div className="font-bold">{formatHoLabel(preset.label.replace('호', ''), uiLocale)}</div>
                        <div className="text-[9.5px] opacity-75">{preset.subLabel}</div>
                      </button>
                    ))}
                  </div>

                  {/* 원투 봉돌 슬라이더 (10호~40호) */}
                  <div className="px-1 pt-0.5">
                    <input
                      type="range"
                      min={37.5}
                      max={150}
                      step={3.75}
                      value={tackleConfig.weightGrams}
                      onChange={(e) => updateTackle({ weightGrams: Number(e.target.value) })}
                      className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-400"
                    />
                    <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                      <span>{formatHoLabel(10, uiLocale)}(38g)</span>
                      <span>{formatHoLabel(20, uiLocale)}(75g)</span>
                      <span>{formatHoLabel(30, uiLocale)}(113g)</span>
                      <span>{formatHoLabel(40, uiLocale)}(150g)</span>
                    </div>
                  </div>
                  <div className="text-[10.5px] text-amber-400/80 leading-tight">
                    {uiLocale === 'ja'
                      ? '* 投げ釣り専用の高重量オモリと標準エサ(+2.5g)を組み合わせて飛距離を算出します。'
                      : uiLocale === 'en'
                        ? '* Calculates surf casting distance combining heavy surf sinker + standard bait (+2.5g).'
                        : '* 원투 전용 고중량 봉돌과 표준 생미끼(+2.5g)를 결합하여 비거리를 산출합니다.'}
                  </div>
                </div>
              )}

              {/* 3. 합사 라인 호수 슬라이더 (0.4~3.0호) */}
              <div className="space-y-1.5 pt-3">
                <div className="flex justify-between items-center text-xs sm:text-sm">
                  <span className="text-slate-300 font-medium">
                    {uiLocale === 'ja' ? 'メインライン (PE):' : uiLocale === 'en' ? 'Main Line (PE):' : '원줄 합사 (PE):'}
                  </span>
                  <span className="font-mono font-bold text-cyan-300">{formatHoLabel(tackleConfig.peLineSize.toFixed(1), uiLocale)}</span>
                </div>
                <div className="px-1">
                  <input
                    type="range"
                    min={0.4}
                    max={3.0}
                    step={0.1}
                    value={tackleConfig.peLineSize}
                    onChange={(e) => updateTackle({ peLineSize: Number(e.target.value) })}
                    className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                  />
                  <div className="flex justify-between text-[10px] sm:text-[11px] text-slate-400 font-mono mt-0.5">
                    <span>{uiLocale === 'ja' ? '0.4号 (アジング)' : uiLocale === 'en' ? '#0.4 (Aji)' : '0.4호 (아징)'}</span>
                    <span>{uiLocale === 'ja' ? '1.0号 (エギング)' : uiLocale === 'en' ? '#1.0 (Eging)' : '1.0호 (에깅)'}</span>
                    <span>{uiLocale === 'ja' ? '2.0号 (投げ)' : uiLocale === 'en' ? '#2.0 (Surf)' : '2.0호 (원투)'}</span>
                    <span>{uiLocale === 'ja' ? '3.0号 (大物)' : uiLocale === 'en' ? '#3.0 (Heavy)' : '3.0호 (대물)'}</span>
                  </div>
                </div>
              </div>

              {/* [요구사항 1] 원줄 합사 슬라이더 하단 여백 및 안전 마진 spacer */}
              <div className="pt-3 pb-8 flex flex-col items-center justify-center gap-1.5 text-[11px] text-slate-400 border-none">
                <span className="text-slate-500 text-[10.5px]">
                  {uiLocale === 'ja' ? '─── 仕掛け詳細設定ここまで ───' : uiLocale === 'en' ? '─── End of Tackle Settings ───' : '─── 채비 세부 설정 끝 ───'}
                </span>
                <span className="text-slate-400 text-center text-[10.5px] leading-tight">
                  {uiLocale === 'ja'
                    ? '💡 変更された仕掛けスペックは自動保存され、マップの飛距離リング・飛行ドリフトに即時反映されます。'
                    : uiLocale === 'en'
                      ? '💡 Tackle changes auto-save and immediately update the map cast-distance rings and wind drift.'
                      : '💡 변경된 채비 스펙은 자동 저장되며 지도의 비거리 링 및 비행 편류에 즉시 반영됩니다.'}
                </span>
                <div className="h-6 shrink-0" aria-hidden="true" />
              </div>
            </div>
          </div>
  );
};
