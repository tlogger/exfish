import React from 'react';
import { Activity, AlertTriangle, TrendingDown, TrendingUp } from 'lucide-react';
import type { MlDisplayMode, UiLocale } from '../core/config/countryManifest';
import type { MlPointInferenceResult } from '../core/ml/types';
import { localizeMlFactorLabel } from './coastalHeatmapModel';

interface MlShadowComparisonCardProps {
  result: MlPointInferenceResult | null;
  isLoading: boolean;
  mlDisplayMode: MlDisplayMode;
  uiLocale: UiLocale;
}

export const MlShadowComparisonCard: React.FC<MlShadowComparisonCardProps> = ({
  result,
  isLoading,
  mlDisplayMode,
  uiLocale,
}) => {
  if (mlDisplayMode === 'off') return null;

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

  const deltaCond = result.mlConditionScore - result.detConditionScore;
  const deltaBite = result.mlBiteScore - result.detBiteScore;
  const modeLabel =
    mlDisplayMode === 'ml_primary'
      ? uiLocale === 'ja' ? 'ML優先' : uiLocale === 'en' ? 'ML Primary' : 'ML 우선'
      : 'Shadow';

  return (
    <div className="rounded-xl border border-indigo-500/40 bg-indigo-950/25 p-2.5 space-y-2 text-slate-100">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-300">
          <Activity size={13} />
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
          {result.isFallback && (
            <span className="rounded bg-slate-700 px-1.5 py-0.5 text-[9px] text-slate-300">
              {uiLocale === 'ja' ? '決定論フォールバック' : uiLocale === 'en' ? 'Det Fallback' : '결정론 폴백'}
            </span>
          )}
        </div>

        <span className="text-[11px] font-mono font-bold text-emerald-300 tabular-nums">
          {uiLocale === 'ja' ? '2hヒット率' : uiLocale === 'en' ? '2h Hit' : '성공률'} {result.hitProbPct}%
        </span>
      </div>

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
              {deltaCond > 0 ? `+${deltaCond}` : deltaCond}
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
              {deltaBite > 0 ? `+${deltaBite}` : deltaBite}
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

      {/* Top 4~6 Active Species Pills */}
      <div className="flex flex-wrap gap-1">
        {result.speciesResults.map((sp) => (
          <span
            key={sp.speciesName}
            className="rounded-md border border-slate-700/70 bg-slate-900/70 px-1.5 py-0.5 text-[10px] text-slate-200"
          >
            {sp.speciesName}{' '}
            <strong className="font-mono text-emerald-300">{sp.mlScore}</strong>
            <span className="ml-0.5 text-[9px] text-slate-400">({sp.hitProbPct}%)</span>
          </span>
        ))}
      </div>

      {/* Top 3 ML Correction Factors */}
      {result.topFactors.length > 0 && (
        <ul className="space-y-0.5 pt-0.5 text-[10px]">
          {result.topFactors.map((f) => (
            <li
              key={f.code}
              className={`flex items-center gap-1 ${
                f.direction === 'up' ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {f.direction === 'up' ? (
                <TrendingUp size={11} className="shrink-0" />
              ) : (
                <TrendingDown size={11} className="shrink-0" />
              )}
              <span className="truncate">{localizeMlFactorLabel(f, uiLocale)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
