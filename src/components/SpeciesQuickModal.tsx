import React from 'react';
import { X, ShieldAlert, Award, Compass, Utensils, Waves, Moon, Sun, Sunrise } from 'lucide-react';
import { SPECIES_ENCYCLOPEDIA, SpeciesEcology } from '../utils/speciesDatabase';
import { JP_SPECIES_DATABASE } from '../data/jpSpeciesDatabase';
import { getCachedAppConfig } from '../core/config/appConfigStore';
import { formatTempSi } from '../core/units/siBoundary';

interface SpeciesQuickModalProps {
  speciesName: string | null;
  onClose: () => void;
}

function getCurrentMonth(): number {
  return new Date().getMonth() + 1;
}

export const SpeciesQuickModal: React.FC<SpeciesQuickModalProps> = ({ speciesName, onClose }) => {
  if (!speciesName) return null;

  const locale = getCachedAppConfig().uiLocale ?? 'ko';
  const lower = speciesName.trim().toLowerCase();

  // 1. 일본 어종 팩 매칭 우선 확인 (일본어/영문/별칭/학명 지원)
  const jpMatch = JP_SPECIES_DATABASE.find(
    (sp) =>
      sp.canonicalId === lower ||
      sp.names.ja === speciesName ||
      sp.names.en.toLowerCase() === lower ||
      sp.aliases.some((a) => a.toLowerCase() === lower) ||
      sp.names.ja.includes(speciesName)
  );

  // 2. 한국 어종 백과 매칭
  const krMatch: SpeciesEcology | undefined =
    SPECIES_ENCYCLOPEDIA[speciesName] ||
    Object.values(SPECIES_ENCYCLOPEDIA).find(
      (sp) => sp.name.includes(speciesName) || speciesName.includes(sp.name)
    );

  const ecology: SpeciesEcology | undefined =
    (locale !== 'ko' && jpMatch) || (!krMatch && jpMatch)
      ? {
          name: jpMatch!.names[locale] || jpMatch!.names.ja,
          scientificName: jpMatch!.scientificName,
          category: jpMatch!.category,
          categoryName: jpMatch!.category,
          bottomType: jpMatch!.bottomType,
          bottomName: jpMatch!.bottomType,
          activityPeriod: jpMatch!.activityPeriod,
          activityName: jpMatch!.activityPeriod,
          waterLayer: jpMatch!.waterLayer,
          waterLayerName: jpMatch!.waterLayer,
          tempRange: jpMatch!.tempRange,
          peakMonths: jpMatch!.peakMonths,
          currentPref: jpMatch!.currentPref,
          currentPrefName: jpMatch!.currentPref,
          description: jpMatch!.recommendedRig,
          recommendedBait: jpMatch!.recommendedRig,
        }
      : krMatch;

  if (!ecology) return null;

  const L =
    locale === 'ja'
      ? {
          tastiest: '旬・食べ頃',
          peak: '好シーズン',
          close: '閉じる',
          confirm: '確認',
          layerTitle: '活動水深・生息地形',
          timeTitle: '活動時間帯・時合パターン',
          tempTitle: '適水温・好みの潮流',
          optTemp: '最適',
          survTemp: '生息',
          rigTitle: 'おすすめ仕掛け・エサ',
          tasteTitle: '旬の味・料理ヒント',
          monthsSuffix: '月 旬',
          regionTitle: '📍 主なエリア:',
          minLen: (cm: number) => `リリース基準: 全長 ${cm}cm以下は放流`,
          minW: (g: number) => `リリース基準: ${g}g以下は採捕禁止`,
          ban: (p: string) => ` · 禁漁期: ${p}`,
          banFallback: '地域の漁業調整規則を遵守してください',
        }
      : locale === 'en'
        ? {
            tastiest: 'Best Eating Season',
            peak: 'Peak Season',
            close: 'Close',
            confirm: 'OK',
            layerTitle: 'Water Column & Habitat',
            timeTitle: 'Active Window & Feeding Pattern',
            tempTitle: 'Optimal Temp & Current Preference',
            optTemp: 'Optimal',
            survTemp: 'Range',
            rigTitle: 'Recommended Rig & Bait',
            tasteTitle: 'Peak Season & Culinary Tip',
            monthsSuffix: ' (peak)',
            regionTitle: '📍 Main Regions:',
            minLen: (cm: number) => `Minimum Size: Release under ${cm}cm`,
            minW: (g: number) => `Minimum Weight: Release under ${g}g`,
            ban: (p: string) => ` · Closed Season: ${p}`,
            banFallback: 'Follow local fisheries size and season regulations.',
          }
        : {
            tastiest: '지금 제철 꿀맛',
            peak: '출조 시즌',
            close: '닫기',
            confirm: '확인',
            layerTitle: '활동 수층 & 서식 지형',
            timeTitle: '활동 시간대 & 입질 패턴',
            tempTitle: '활성 수온 & 선호 조류',
            optTemp: '최적',
            survTemp: '생존',
            rigTitle: '추천 채비 & 미끼 요약',
            tasteTitle: '제철 맛 & 요리 팁',
            monthsSuffix: '월 제철',
            regionTitle: '📍 주요 산지:',
            minLen: (cm: number) => `방생 기준: 전장 ${cm}cm 이하 방류 필수`,
            minW: (g: number) => `방생 기준: 체중 ${g}g 이하 포획 금지`,
            ban: (p: string) => ` · 금어기: ${p}`,
            banFallback: '수산자원관리법 시행령 준수 (위반 시 과태료 최대 80만 원)',
          };

  const currentMonth = getCurrentMonth();
  const isTastiestSeason = ecology.tastiestMonths?.includes(currentMonth);
  const isPeakSeason = ecology.peakMonths.includes(currentMonth);

  return (
    <div
      role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-700/80 rounded-t-2xl sm:rounded-2xl w-full max-w-md max-h-[85vh] overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 모달 헤더 */}
        <div className="p-4 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-950 border border-cyan-500/40 flex items-center justify-center text-lg shadow-inner">
              🐟
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-white text-base tracking-tight">{ecology.name}</h3>
                {ecology.scientificName && (
                  <span className="text-[11px] text-slate-400 font-mono italic hidden xs:inline">
                    {ecology.scientificName}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 font-medium">
                  {ecology.categoryName}
                </span>
                {isTastiestSeason && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-950/80 border border-amber-500/40 text-amber-300 font-bold flex items-center gap-0.5">
                    <Utensils size={10} />
                    <span>{L.tastiest}</span>
                  </span>
                )}
                {isPeakSeason && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-bold flex items-center gap-0.5">
                    <Award size={10} />
                    <span>{L.peak}</span>
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            aria-label={L.close}
          >
            <X size={18} />
          </button>
        </div>

        {/* 법정 금지체장 / 금어기 경보 배너 (해당 규정 있을 시 최우선 노출) */}
        {(ecology.minLengthCm != null || ecology.minWeightG != null || ecology.prohibitedPeriod) && (
          <div className="bg-amber-950/40 border-b border-amber-500/30 px-4 py-2.5 flex items-start gap-2 text-xs">
            <ShieldAlert size={16} className="text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-tight">
              <div className="font-bold text-amber-200">
                {ecology.minLengthCm != null && L.minLen(ecology.minLengthCm)}
                {ecology.minWeightG != null && L.minW(ecology.minWeightG)}
                {ecology.prohibitedPeriod && L.ban(ecology.prohibitedPeriod)}
              </div>
              <p className="text-[11px] text-amber-300/80">
                {ecology.prohibitedNote || L.banFallback}
              </p>
            </div>
          </div>
        )}

        {/* 5대 실전 핵심 생태 요약 (3초 훑어보기) */}
        <div className="p-4 overflow-y-auto space-y-2.5 text-xs">
          {/* 1. 수층 및 서식 지형 */}
          <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-start gap-2.5">
            <div className="w-6 h-6 rounded-lg bg-blue-950 text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
              <Waves size={14} />
            </div>
            <div className="flex-1">
              <span className="text-slate-400 font-medium text-[11px]">{L.layerTitle}</span>
              <p className="text-white font-bold mt-0.5">
                {ecology.waterLayerName || ecology.bottomName}
              </p>
            </div>
          </div>

          {/* 2. 활동 시간대 및 피딩 */}
          <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-start gap-2.5">
            <div className="w-6 h-6 rounded-lg bg-indigo-950 text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
              {ecology.activityPeriod === 'NOCTURNAL' ? (
                <Moon size={14} />
              ) : ecology.activityPeriod === 'DIURNAL' ? (
                <Sun size={14} />
              ) : (
                <Sunrise size={14} />
              )}
            </div>
            <div className="flex-1">
              <span className="text-slate-400 font-medium text-[11px]">{L.timeTitle}</span>
              <p className="text-white font-bold mt-0.5">{ecology.activityName}</p>
            </div>
          </div>

          {/* 3. 활성 수온 및 적정 물때 */}
          <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-start gap-2.5">
            <div className="w-6 h-6 rounded-lg bg-emerald-950 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
              <Compass size={14} />
            </div>
            <div className="flex-1">
              <span className="text-slate-400 font-medium text-[11px]">{L.tempTitle}</span>
              <p className="text-white font-bold mt-0.5">
                {L.optTemp} {formatTempSi(ecology.tempRange.optMin)}~{formatTempSi(ecology.tempRange.optMax)} ({L.survTemp} {formatTempSi(ecology.tempRange.min)}~{formatTempSi(ecology.tempRange.max)}) · {ecology.currentPrefName}
              </p>
            </div>
          </div>

          {/* 4. 추천 채비 & 미끼 */}
          {ecology.recommendedBait && (
            <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-start gap-2.5">
              <div className="w-6 h-6 rounded-lg bg-cyan-950 text-cyan-400 flex items-center justify-center shrink-0 mt-0.5 font-bold text-xs">
                🎣
              </div>
              <div className="flex-1">
                <span className="text-slate-400 font-medium text-[11px]">{L.rigTitle}</span>
                <p className="text-cyan-200 font-medium mt-0.5 leading-relaxed">
                  {ecology.recommendedBait}
                </p>
              </div>
            </div>
          )}

          {/* 5. 가장 맛있는 제철 미식 설명 */}
          {ecology.tastiestDesc && (
            <div className="p-2.5 rounded-xl bg-amber-950/30 border border-amber-500/20 flex items-start gap-2.5">
              <div className="w-6 h-6 rounded-lg bg-amber-950 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                <Utensils size={14} />
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <span className="text-amber-300 font-medium text-[11px]">{L.tasteTitle}</span>
                  {ecology.tastiestMonths && (
                    <span className="text-[10px] text-amber-400 font-bold">
                      {ecology.tastiestMonths.join(', ')}{L.monthsSuffix}
                    </span>
                  )}
                </div>
                <p className="text-slate-200 mt-0.5 leading-relaxed">
                  {ecology.tastiestDesc}
                </p>
              </div>
            </div>
          )}

          {/* 대표 서식 권역 */}
          {ecology.regionNames && (
            <div className="pt-1 text-[11px] text-slate-400 flex items-center gap-1.5">
              <span className="font-semibold text-slate-300 shrink-0">{L.regionTitle}</span>
              <span className="truncate">{ecology.regionNames}</span>
            </div>
          )}
        </div>

        {/* 하단 닫기 버튼 */}
        <div className="p-3 bg-slate-950/80 border-t border-slate-800 shrink-0">
          <button
            onClick={onClose}
            className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl transition text-xs"
          >
            {L.confirm}
          </button>
        </div>
      </div>
    </div>
  );
};
