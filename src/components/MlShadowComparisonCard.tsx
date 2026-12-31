import React from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { MlDisplayMode, UiLocale, UiMode } from '../core/config/countryManifest';
import type { LiveEstuarySummary } from '../core/ml/liveEnvContext';
import {
  recordShadowFeedback,
  summarizeShadowFeedback,
  type ShadowFeedbackSummary,
  type ShadowVote,
} from '../core/ml/shadowFeedbackStore';
import type {
  MlColdWaterContext,
  MlFactorContribution,
  MlPointInferenceResult,
} from '../core/ml/types';
import { localizeMlFactorLabel } from './coastalHeatmapModel';

interface MlShadowComparisonCardProps {
  result: MlPointInferenceResult | null;
  isLoading: boolean;
  mlDisplayMode: MlDisplayMode;
  uiLocale: UiLocale;
  uiMode?: UiMode;
  spotId?: string;
  coldWaterContext?: MlColdWaterContext;
  estuarySummary?: LiveEstuarySummary | null;
  pressureDelta3h?: number;
}

const SEVERE_GUARD_CODES = new Set<MlFactorContribution['code']>([
  'COLD_WATER_SHOCK',
  'STORM_CORE_SUPPRESSION',
  'FLOOD_WASHOUT',
  'HEATWAVE_HYPOXIA',
  'WINTER_COLD_SNAP',
]);

function formatSignedDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

export const MlShadowComparisonCard: React.FC<MlShadowComparisonCardProps> = ({
  result,
  isLoading,
  mlDisplayMode,
  uiLocale,
  uiMode = 'expert',
  spotId = 'default',
  coldWaterContext,
  estuarySummary,
  pressureDelta3h,
}) => {
  const [summary, setSummary] = React.useState<ShadowFeedbackSummary>(() =>
    summarizeShadowFeedback()
  );
  const [lastVote, setLastVote] = React.useState<ShadowVote | null>(null);

  const deltaCond = result ? result.mlConditionScore - result.detConditionScore : 0;
  const deltaBite = result ? result.mlBiteScore - result.detBiteScore : 0;
  const severeFactor = React.useMemo(() => {
    if (!result) return null;
    if (result.isColdWaterShock) {
      return (
        result.topFactors.find((f) => f.code === 'COLD_WATER_SHOCK') ?? {
          code: 'COLD_WATER_SHOCK' as const,
          direction: 'down' as const,
          impact: 28,
          label: '동해 냉수대 열충격 주의',
        }
      );
    }
    return result.topFactors.find((f) => SEVERE_GUARD_CODES.has(f.code)) ?? null;
  }, [result]);

  const isDivergent = Boolean(
    result &&
      (Math.abs(deltaCond) >= 8 ||
        Math.abs(deltaBite) >= 8 ||
        severeFactor !== null ||
        result.isSafetyCapped)
  );

  const [isExpanded, setIsExpanded] = React.useState<boolean>(isDivergent);

  React.useEffect(() => {
    setIsExpanded(isDivergent);
    setLastVote(null);
  }, [spotId, isDivergent]);

  if (mlDisplayMode === 'off') return null;

  // Easy(basic) 모드: 일반 상황에서는 Shadow 카드 숨김, 중대 예외 가드 발동 시 1줄 안전 경고만 노출
  if (uiMode === 'basic') {
    if (!result || !severeFactor) return null;
    return (
      <div
        role="alert"
        className="flex items-center gap-1.5 rounded-xl border border-amber-500/45 bg-amber-950/45 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200"
      >
        <AlertTriangle size={13} className="shrink-0 text-amber-300" />
        <span className="truncate">{localizeMlFactorLabel(severeFactor, uiLocale)}</span>
      </div>
    );
  }

  if (isLoading && !result) {
    return (
      <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-2.5 text-[11px] text-indigo-300 animate-pulse">
        {uiLocale === 'ja'
          ? 'ML 補正モデル読み込み中…'
          : uiLocale === 'en'
            ? 'Loading ML residual model…'
            : 'ML 보정 모델 로드 중…'}
      </div>
    );
  }

  if (!result) return null;

  const betaLabel =
    uiLocale === 'ja'
      ? 'Beta · 事前学習'
      : uiLocale === 'en'
        ? 'Beta · Pre-trained'
        : 'Beta · 사전학습';
  const modeLabel =
    mlDisplayMode === 'ml_primary'
      ? uiLocale === 'ja' ? 'ML優先' : uiLocale === 'en' ? 'ML Primary' : 'ML 우선'
      : 'Shadow';

  const handleVote = (vote: ShadowVote) => {
    recordShadowFeedback({
      spotId,
      detScore: result.detConditionScore,
      mlScore: result.mlConditionScore,
      vote,
      eventTag: severeFactor?.code,
    });
    setLastVote(vote);
    setSummary(summarizeShadowFeedback());
  };

  // 워터폴용 실측/예보 핵심 입력값 칩 구성
  const inputChips: string[] = [];
  if (typeof pressureDelta3h === 'number' && Number.isFinite(pressureDelta3h) && pressureDelta3h !== 0) {
    const sign = pressureDelta3h > 0 ? '+' : '';
    inputChips.push(
      uiLocale === 'ja'
        ? `3h気圧 ${sign}${pressureDelta3h.toFixed(1)}hPa`
        : uiLocale === 'en'
          ? `3h ΔP ${sign}${pressureDelta3h.toFixed(1)}hPa`
          : `3h 기압 ${sign}${pressureDelta3h.toFixed(1)}hPa`
    );
  }
  if (
    coldWaterContext &&
    typeof coldWaterContext.sstObsDelta24h === 'number' &&
    coldWaterContext.sstObsDelta24h !== 0
  ) {
    const sign = coldWaterContext.sstObsDelta24h > 0 ? '+' : '';
    inputChips.push(
      uiLocale === 'ja'
        ? `24h水温 ${sign}${coldWaterContext.sstObsDelta24h.toFixed(1)}°C`
        : uiLocale === 'en'
          ? `24h SST ${sign}${coldWaterContext.sstObsDelta24h.toFixed(1)}°C`
          : `24h 수온 ${sign}${coldWaterContext.sstObsDelta24h.toFixed(1)}°C`
    );
  }
  if (
    coldWaterContext &&
    typeof coldWaterContext.ekmanUpwellingIdx48h === 'number' &&
    coldWaterContext.ekmanUpwellingIdx48h > 0.1
  ) {
    inputChips.push(
      uiLocale === 'ja'
        ? `湧昇指数 ${coldWaterContext.ekmanUpwellingIdx48h.toFixed(2)}`
        : uiLocale === 'en'
          ? `Upwelling ${coldWaterContext.ekmanUpwellingIdx48h.toFixed(2)}`
          : `용승지수 ${coldWaterContext.ekmanUpwellingIdx48h.toFixed(2)}`
    );
  }
  if (estuarySummary) {
    inputChips.push(
      uiLocale === 'ja'
        ? `河口流量 ${estuarySummary.dischargeAnomalyRatio.toFixed(1)}×`
        : uiLocale === 'en'
          ? `Estuary ${estuarySummary.dischargeAnomalyRatio.toFixed(1)}×`
          : `하구 유량 ${estuarySummary.dischargeAnomalyRatio.toFixed(1)}×`
    );
  }
  inputChips.push(
    uiLocale === 'ja'
      ? `上位${result.speciesResults.length}種`
      : uiLocale === 'en'
        ? `Top ${result.speciesResults.length} spp.`
        : `상위 ${result.speciesResults.length}종`
  );

  return (
    <div className="rounded-xl border border-indigo-500/40 bg-indigo-950/25 p-2.5 space-y-2 text-slate-100">
      {/* Header (항상 표시; 클릭 시 괴리 요약 펼침/접힘) */}
      <button
        type="button"
        onClick={() => setIsExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left"
        aria-expanded={isExpanded}
      >
        <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-bold text-indigo-300">
          <Activity size={13} className="shrink-0" />
          <span>
            {uiLocale === 'ja'
              ? 'ML 補正比較'
              : uiLocale === 'en'
                ? 'ML Residual Comparison'
                : 'ML 보정 비교'}
          </span>
          <span className="rounded bg-indigo-500/20 border border-indigo-400/40 px-1.5 py-0.5 text-[9px] font-black text-indigo-200">
            {modeLabel}
          </span>
          <span className="rounded bg-amber-500/15 border border-amber-400/35 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200">
            {betaLabel}
          </span>
          {result.isFallback && (
            <span className="rounded bg-slate-700 px-1.5 py-0.5 text-[9px] text-slate-300">
              {uiLocale === 'ja' ? '決定論フォールバック' : uiLocale === 'en' ? 'Det Fallback' : '결정론 폴백'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isExpanded && (
            <span className="text-[10.5px] font-mono text-slate-300 tabular-nums">
              {result.detConditionScore}→<strong className="text-white">{result.mlConditionScore}</strong>{' '}
              <span className={deltaCond > 0 ? 'text-emerald-400' : deltaCond < 0 ? 'text-rose-400' : 'text-slate-400'}>
                ({formatSignedDelta(deltaCond)})
              </span>
            </span>
          )}
          <span className="text-[11px] font-mono font-bold text-emerald-300 tabular-nums">
            {result.hitProbPct}%
          </span>
          {isExpanded ? (
            <ChevronUp size={13} className="text-slate-400" />
          ) : (
            <ChevronDown size={13} className="text-slate-400" />
          )}
        </div>
      </button>

      {isExpanded && (
        <div className="space-y-2 pt-0.5">
          {/* Deterministic vs ML Comparison Row */}
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-2 py-1.5">
              <div className="text-[9px] text-slate-400">
                {uiLocale === 'ja' ? '総合指数 (決定論→ML)' : uiLocale === 'en' ? 'Condition (Det → ML)' : '종합 여건 (결정론→ML)'}
              </div>
              <div className="mt-0.5 flex items-center gap-1 font-mono font-bold">
                <span className="text-slate-400">{result.detConditionScore}</span>
                <span className="text-slate-600">→</span>
                <span className="text-white text-xs">{result.mlConditionScore}</span>
                <span
                  className={`ml-auto text-[10px] ${
                    deltaCond > 0 ? 'text-emerald-400' : deltaCond < 0 ? 'text-rose-400' : 'text-slate-400'
                  }`}
                >
                  {formatSignedDelta(deltaCond)}
                </span>
              </div>
            </div>

            <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-2 py-1.5">
              <div className="text-[9px] text-slate-400">
                {uiLocale === 'ja' ? '活性指数 (上位4~6種)' : uiLocale === 'en' ? 'Bite (Top 4–6 spp.)' : '입질 지수 (상위 4~6종)'}
              </div>
              <div className="mt-0.5 flex items-center gap-1 font-mono font-bold">
                <span className="text-slate-400">{result.detBiteScore}</span>
                <span className="text-slate-600">→</span>
                <span className="text-emerald-300 text-xs">{result.mlBiteScore}</span>
                <span
                  className={`ml-auto text-[10px] ${
                    deltaBite > 0 ? 'text-emerald-400' : deltaBite < 0 ? 'text-rose-400' : 'text-slate-400'
                  }`}
                >
                  {formatSignedDelta(deltaBite)}
                </span>
              </div>
            </div>
          </div>

          {/* Cold-water shock alert */}
          {result.isColdWaterShock && (
            <div className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-950/50 px-2 py-1 text-[10px] font-semibold text-cyan-200">
              <AlertTriangle size={12} className="shrink-0 text-cyan-300" />
              <span>
                {uiLocale === 'ja'
                  ? '東海岸 冷水帯の熱ショック補正が適用されています。'
                  : uiLocale === 'en'
                    ? 'East Sea cold-water thermal shock guard applied.'
                    : '동해 냉수대 급락 열충격 감쇠 가드가 적용되었습니다.'}
              </span>
            </div>
          )}

          {/* Numeric Rationale Waterfall (det → ΔML → guards → final) */}
          <div className="rounded-lg border border-slate-800/90 bg-slate-950/65 p-2 space-y-1.5 text-[10px]">
            <div className="font-semibold text-slate-300">
              {uiLocale === 'ja'
                ? '算出根拠ウォーターフォール'
                : uiLocale === 'en'
                  ? 'Score Rationale Waterfall'
                  : '점수 산출 근거 워터폴'}
            </div>
            <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                {uiLocale === 'ja' ? '決定論' : uiLocale === 'en' ? 'Det' : '결정론'} {result.detBiteScore}
              </span>
              <span className="text-slate-500">→</span>
              <span
                className={`rounded px-1.5 py-0.5 ${
                  deltaBite > 0
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : deltaBite < 0
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-slate-800 text-slate-300'
                }`}
              >
                ΔML {formatSignedDelta(deltaBite)}
              </span>
              <span className="text-slate-500">→</span>
              <span className="rounded bg-indigo-500/20 border border-indigo-400/30 px-1.5 py-0.5 text-indigo-200 font-bold">
                ML {result.mlBiteScore} · {uiLocale === 'ja' ? '2hヒット' : uiLocale === 'en' ? '2h Hit' : '성공률'} {result.hitProbPct}%
              </span>
            </div>
            <div className="flex flex-wrap gap-1 pt-0.5">
              {inputChips.map((chip) => (
                <span
                  key={chip}
                  className="rounded border border-slate-700/70 bg-slate-900 px-1.5 py-0.5 text-[9.5px] font-mono text-slate-300"
                >
                  {chip}
                </span>
              ))}
            </div>
            {result.topFactors.length > 0 && (
              <ul className="space-y-0.5 pt-0.5">
                {result.topFactors.map((f) => (
                  <li
                    key={f.code}
                    className={`flex items-center justify-between gap-1.5 ${
                      f.direction === 'up' ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    <span className="flex items-center gap-1 min-w-0 truncate">
                      {f.direction === 'up' ? (
                        <TrendingUp size={11} className="shrink-0" />
                      ) : (
                        <TrendingDown size={11} className="shrink-0" />
                      )}
                      <span className="truncate">{localizeMlFactorLabel(f, uiLocale)}</span>
                    </span>
                    <span className="font-mono text-[9.5px] shrink-0 opacity-85">
                      {f.direction === 'up' ? `+${f.impact}` : `-${f.impact}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Per-species det → ml (Δ) pills */}
          <div className="flex flex-wrap gap-1">
            {result.speciesResults.map((sp) => {
              const spDelta = sp.mlScore - sp.detScore;
              return (
                <span
                  key={sp.speciesName}
                  className="rounded-md border border-slate-700/70 bg-slate-900/70 px-1.5 py-0.5 text-[10px] text-slate-200 font-mono"
                >
                  <span className="font-sans">{sp.speciesName}</span>{' '}
                  <span className="text-slate-400">{sp.detScore}</span>→
                  <strong className="text-emerald-300">{sp.mlScore}</strong>
                  <span
                    className={`ml-0.5 text-[9px] ${
                      spDelta > 0 ? 'text-emerald-400' : spDelta < 0 ? 'text-rose-400' : 'text-slate-500'
                    }`}
                  >
                    ({formatSignedDelta(spDelta)})
                  </span>
                </span>
              );
            })}
          </div>

          {/* 1-Tap Local Field Verification */}
          <div className="pt-1.5 border-t border-indigo-500/25 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="text-slate-300 font-semibold">
                {uiLocale === 'ja'
                  ? '現場体感で検証 (端末内保存)'
                  : uiLocale === 'en'
                    ? 'Field check (stored locally)'
                    : '현장 체감 검증 (기기 내 저장)'}
              </span>
              <span className="font-mono text-indigo-200 tabular-nums">
                {summary.total === 0
                  ? uiLocale === 'ja'
                    ? '検証 0回'
                    : uiLocale === 'en'
                      ? '0 checks'
                      : '내 검증 0회'
                  : uiLocale === 'ja'
                    ? `検証 ${summary.total}回${summary.mlWinRatePct !== null ? ` · ML優勢 ${summary.mlWinRatePct}%` : ''}`
                    : uiLocale === 'en'
                      ? `${summary.total} checks${summary.mlWinRatePct !== null ? ` · ML ${summary.mlWinRatePct}%` : ''}`
                      : `내 검증 ${summary.total}회${summary.mlWinRatePct !== null ? ` · ML 우세 ${summary.mlWinRatePct}%` : ''}`}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  {
                    vote: 'det' as const,
                    label:
                      uiLocale === 'ja' ? '従来が近い' : uiLocale === 'en' ? 'Det closer' : '기존에 가까움',
                  },
                  {
                    vote: 'ml' as const,
                    label:
                      uiLocale === 'ja' ? 'MLが近い' : uiLocale === 'en' ? 'ML closer' : 'ML에 가까움',
                  },
                  {
                    vote: 'unsure' as const,
                    label:
                      uiLocale === 'ja' ? '保留' : uiLocale === 'en' ? 'Unsure' : '보류',
                  },
                ]
              ).map(({ vote, label }) => {
                const active = lastVote === vote;
                return (
                  <button
                    key={vote}
                    type="button"
                    onClick={() => handleVote(vote)}
                    className={`flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1 text-[10px] font-semibold transition active:scale-95 ${
                      active
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-slate-900/80 text-slate-300 hover:border-indigo-400/60 hover:text-white'
                    }`}
                  >
                    {active && <CheckCircle2 size={11} className="shrink-0" />}
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
