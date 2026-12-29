import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface TideGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type AstroMode = 'SPRING' | 'NEAP' | 'DECLINATION';
type FlowMode = 'FLOOD' | 'EBB';

const KOREA_TIDAL_RANGES = [
  { region: '인천 (서해 중부)', rangeM: 9.0, color: '#34d399' },
  { region: '아산만·평택', rangeM: 8.8, color: '#34d399' },
  { region: '군산 (서해 남부)', rangeM: 7.0, color: '#10b981' },
  { region: '목포 (서남해)', rangeM: 4.5, color: '#38bdf8' },
  { region: '여수 (남해 중부)', rangeM: 3.4, color: '#38bdf8' },
  { region: '제주 (제주 해협)', rangeM: 2.4, color: '#60a5fa' },
  { region: '부산 (남해 동부)', rangeM: 1.4, color: '#818cf8' },
  { region: '포항·속초 (동해)', rangeM: 0.3, color: '#f59e0b' },
] as const;

const SEA_RESONANCE_TABLE = [
  { sea: '서해 중부 (인천)', depth: '20~50m (얕은 바다)', topo: '좁고 긴 만입 지형', resonance: '조석파 공진 매우 강함', range: '약 9.0m' },
  { sea: '남해 중·서부 (여수)', depth: '30~80m', topo: '다도해·좁은 수로', resonance: '부분 증폭·급류 발달', range: '약 3.4m' },
  { sea: '남해 동부 (부산)', depth: '50~100m', topo: '대한해협 개방형', resonance: '증폭 약함', range: '약 1.4m' },
  { sea: '동해 (포항·속초)', depth: '100~200m+ (깊은 바다)', topo: '단조로운 개방 해안', resonance: '공진 거의 없음', range: '약 0.3m' },
] as const;

const MUL_MAPPING_TABLE = [
  { lunar: '음력 1·16일 (삭·망)', mul7: '7물', mul8: '8물', phase: '사리 진입 (달·태양 일직선)' },
  { lunar: '음력 2~3·17~18일', mul7: '8~9물', mul8: '9~10물', phase: '실제 최강 사리 (1~2일 지연)' },
  { lunar: '음력 4~6·19~21일', mul7: '10~12물', mul8: '11~13물', phase: '죽는 물 (조차·유속 감소)' },
  { lunar: '음력 7~8·22~23일', mul7: '13물·조금', mul8: '조금·무시', phase: '조금·무시 (물살 최저 구간)' },
  { lunar: '음력 9·24일', mul7: '무시 (15물)', mul8: '1물', phase: '무시 → 사는 물 전환' },
  { lunar: '음력 10~15·25~30일', mul7: '1~6물', mul8: '2~7물', phase: '사는 물 (조차·유속 증가)' },
] as const;

const CURRENT_SPEED_TABLE = [
  { stage: '조금 · 무시', speed: '0.1~0.4 m/s (0.2~0.8노트)', rangeRatio: '1.0x (기준)', note: '완류 · 바닥 정밀 공략 유리' },
  { stage: '사는 물 (3~5물) · 죽는 물 (10~12물)', speed: '0.4~0.8 m/s (0.8~1.6노트)', rangeRatio: '1.4~1.6x', note: '중류 · 대부분 연안 어종 활성대' },
  { stage: '사리 (6~9물)', speed: '0.8~1.5 m/s (1.6~2.9노트)', rangeRatio: '1.8~2.2x', note: '강류 · 봉돌·지그헤드 무게 증량' },
  { stage: '좁은 수로 (울돌목·맹골수도 등)', speed: '3.0~5.0 m/s (5.8~9.7노트)', rangeRatio: '지형 지배', note: '매우 빠른 급류 · 물돌이 전후 공략' },
] as const;

const PELAGIC_TIDE_TABLE = [
  {
    stage: '사리 전후 (6~10물)',
    flow: '유속 빠름 (0.8~1.5 m/s)',
    pattern: '최상 · 플랑크톤과 작은 먹이고기가 조류에 실려 연안으로 많이 들어오면서 방어·부시리·삼치 등이 갯바위·방파제 가까이 붙기 쉬움.',
  },
  {
    stage: '중물 (3~5물, 11~12물)',
    flow: '유속 적당 (0.4~0.8 m/s)',
    pattern: '상 · 물살이 너무 거세지 않아 수중여·곶부리 주변에 먹이고기가 머물기 좋고, 초보자도 채비·루어 조작이 수월함.',
  },
  {
    stage: '조금·무시 (13물~2물)',
    flow: '유속 약함 (0.1~0.4 m/s)',
    pattern: '하~중 · 물살이 약해 먹이고기가 흩어지기 쉬움. 연안 얕은 곳보다 수심이 깊은 외해 쪽이나 본류대 인접 포인트가 유리함.',
  },
] as const;

const DEMERSAL_TIDE_TABLE = [
  {
    stage: '조금·무시 ~ 초입 (13물~3물)',
    flow: '유속 완만, 물색 맑음 (0.1~0.5 m/s)',
    pattern: '최상 · 물살 저항이 적어 광어·우럭 등이 은신처를 벗어나 모래톱·여밭 등 얕은 연안까지 넓게 돌아다니며 사냥함.',
  },
  {
    stage: '중물 (4~5물, 11~12물)',
    flow: '적당한 유속 유지 (0.4~0.8 m/s)',
    pattern: '상 · 조류가 지형 뒤편으로 먹이를 꾸준히 데려다주므로 바위·수중여 입구에서 매복 사냥이 활발함.',
  },
  {
    stage: '사리 전후 (6~10물)',
    flow: '유속 강함, 서해 바닥 탁류 (0.8~1.5 m/s)',
    pattern: '하~중 (지형 편차 큼) · 물살이 거센 본류나 뻘밭에서는 입을 닫고 방파제 안통·내항·큰 여 뒤편(와류)으로 피신해 모임.',
  },
] as const;

const CEPHALOPOD_TIDE_TABLE = [
  {
    stage: '조금·무시 ~ 초입 (13물~3물)',
    flow: '유속 완만, 물색 맑음 (0.1~0.5 m/s)',
    pattern: '최상 (전 어종 공통) · 유영 부담이 적고 시야가 맑아 돌틈·해초대를 벗어나 넓게 배회하며 적극적으로 사냥함.',
  },
  {
    stage: '중물 (4~5물, 11~12물)',
    flow: '적당한 유속, 물 소통 원활 (0.4~0.8 m/s)',
    pattern: '상 · 본류가 과하게 세지 않아 물골 경계나 지형 뒤편에서 떠내려오는 새우·게·치어를 받아먹기 좋음.',
  },
  {
    stage: '사리 전후 (6~10물)',
    flow: '유속 과다, 서·남해 저층 탁류 (0.8~1.5 m/s)',
    pattern: '하~중 · 저서성(쭈꾸미·갑오징어)은 조개껍데기·펄에 숨고 내항·와류로 대피함. 단, 물이 맑은 동해·원도권 무늬오징어·한치는 먹이를 쫓아 접안하기도 함.',
  },
] as const;

export const TideGuideModal: React.FC<TideGuideModalProps> = ({ isOpen, onClose }) => {
  const [astroMode, setAstroMode] = React.useState<AstroMode>('SPRING');
  const [flowMode, setFlowMode] = React.useState<FlowMode>('FLOOD');

  if (!isOpen) return null;

  return createPortal(
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <article className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl text-slate-200 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* 상단 고정 헤더 */}
        <header className="flex justify-between items-center gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 bg-[#0F172A]">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white truncate">조석의 이해</h2>
            <p className="text-xs sm:text-[13px] text-slate-400 mt-0.5 truncate">
              바다 물높이·물살의 원리부터 어종별 실전 물때 공략까지
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 text-xs font-semibold transition cursor-pointer shrink-0 flex items-center gap-1"
            aria-label="닫기"
          >
            <X size={14} />
            <span>닫기</span>
          </button>
        </header>

        {/* 단일 긴 문서 본문 */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 divide-y divide-slate-800/90 text-[15.5px] sm:text-[16px] leading-[1.75] tracking-[-0.01em]">
          {/* 0. 기본 개념 정의 */}
          <section className="pb-5 space-y-2.5">
            <h3 className="text-[16px] sm:text-[17px] font-bold text-white">
              0. 낚시 전에 딱 두 가지만 구분하세요: 조석(물높이) vs 조류(물살)
            </h3>
            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li><strong className="text-sky-300">조석(Tide)</strong>: 바닷물 <strong className="text-slate-100">높이가 오르내리는 현상</strong>입니다(만조 = 물이 가장 높을 때, 간조 = 가장 낮을 때). 욕조에 물이 차고 빠지는 높이라고 생각하면 쉽습니다.</li>
              <li><strong className="text-emerald-300">조류(Tidal Current)</strong>: 물높이가 바뀌면서 바닷물이 <strong className="text-slate-100">옆으로 흘러가는 물살</strong>입니다(들물 = 들어오는 물살, 날물 = 빠지는 물살). 단위는 <span className="font-mono text-emerald-300">m/s</span> 또는 <span className="font-mono text-emerald-300">노트(1노트 ≈ 0.514 m/s)</span>를 씁니다.</li>
              <li><strong className="text-slate-100">반일주조</strong>: 우리나라 바다는 대부분 약 <strong className="text-slate-100">12시간 25분</strong> 간격으로 하루에 만조 2번, 간조 2번이 찾아옵니다.</li>
            </ul>
          </section>

          {/* 1. 천문 원리: 지구 자전축 · 달 적위 · 기조력 */}
          <section className="py-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-[16px] sm:text-[17px] font-bold text-sky-300">
                1. 바닷물은 왜 오르내릴까? (달·태양과 일조부등)
              </h3>
              <div className="flex gap-1.5 text-xs">
                {(
                  [
                    { id: 'SPRING', label: '사리 (삭·망)' },
                    { id: 'NEAP', label: '조금 (상·하현)' },
                    { id: 'DECLINATION', label: '달 적위 최대' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setAstroMode(m.id)}
                    className={`px-2.5 py-1 rounded border font-semibold transition cursor-pointer ${
                      astroMode === m.id
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                        : 'bg-slate-900 text-slate-400 border-slate-700/60 hover:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <svg
              viewBox="0 0 420 194"
              className="w-full h-auto rounded-lg bg-slate-950/70 border border-slate-800"
              role="img"
              aria-label="지구 자전축 23.4도, 달 공전축 5.1도, 달 적위 최대 28.5도와 태양·달 기조력 방향 시각화"
            >
              <defs>
                <radialGradient id="earthGradDoc" cx="40%" cy="35%" r="65%">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="65%" stopColor="#0284c7" />
                  <stop offset="100%" stopColor="#0c4a6e" />
                </radialGradient>
                <radialGradient id="sunGradDoc" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#fef08a" />
                  <stop offset="70%" stopColor="#f59e0b" />
                  <stop offset="100%" stopColor="#d97706" stopOpacity="0.1" />
                </radialGradient>
                <marker id="arrowSkyDoc" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                  <path d="M0,0 L6,3 L0,6 Z" fill="#38bdf8" />
                </marker>
                <marker id="arrowAmberDoc" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                  <path d="M0,0 L6,3 L0,6 Z" fill="#fbbf24" />
                </marker>
              </defs>

              <line x1="20" y1="98" x2="400" y2="98" stroke="#334155" strokeWidth="1" strokeDasharray="4 4" />
              <text x="24" y="92" fill="#94a3b8" fontSize="9">황도면 (태양-지구 공전면)</text>

              <circle cx="382" cy="98" r="24" fill="url(#sunGradDoc)" />
              <circle cx="382" cy="98" r="14" fill="#fbbf24" />
              <text x="382" y="133" textAnchor="middle" fill="#fde68a" fontSize="10" fontWeight="bold">태양</text>
              <line x1="348" y1="98" x2="296" y2="98" stroke="#fbbf24" strokeWidth="1.5" strokeDasharray="3 2" markerEnd="url(#arrowAmberDoc)" />
              <text x="322" y="89" textAnchor="middle" fill="#fcd34d" fontSize="8.5">태양 당기는 힘</text>

              {astroMode === 'SPRING' && (
                <ellipse cx="175" cy="98" rx="72" ry="37" fill="rgba(56, 189, 248, 0.2)" stroke="#38bdf8" strokeWidth="1.8" />
              )}
              {astroMode === 'NEAP' && (
                <>
                  <ellipse cx="175" cy="98" rx="46" ry="54" fill="rgba(56, 189, 248, 0.18)" stroke="#38bdf8" strokeWidth="1.6" />
                  <ellipse cx="175" cy="98" rx="50" ry="38" fill="none" stroke="#fbbf24" strokeWidth="1.2" strokeDasharray="3 3" />
                </>
              )}
              {astroMode === 'DECLINATION' && (
                <ellipse cx="175" cy="98" rx="68" ry="38" transform="rotate(-24 175 98)" fill="rgba(52, 211, 153, 0.2)" stroke="#34d399" strokeWidth="1.8" />
              )}

              <circle cx="175" cy="98" r="28" fill="url(#earthGradDoc)" stroke="#7dd3fc" strokeWidth="1.2" />
              <line x1="158" y1="52" x2="192" y2="144" stroke="#f8fafc" strokeWidth="1.8" />
              <text x="148" y="46" textAnchor="middle" fill="#f8fafc" fontSize="9" fontWeight="bold">자전축 (23.4°)</text>
              <line x1="149" y1="108" x2="201" y2="88" stroke="#e2e8f0" strokeWidth="1" strokeDasharray="2 2" />
              <line x1="175" y1="48" x2="175" y2="150" stroke="#a78bfa" strokeWidth="1" strokeDasharray="3 3" />
              <text x="175" y="163" textAnchor="middle" fill="#c4b5fd" fontSize="8.5">달 공전축 (백도 5.1°)</text>

              <circle cx="171" cy="81" r="2.8" fill="#fbbf24" stroke="#0f172a" strokeWidth="0.8" />
              <text x="122" y="79" fill="#fde68a" fontSize="8.5">한반도 (37°N)</text>

              {astroMode === 'SPRING' && (
                <>
                  <circle cx="285" cy="98" r="10" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.5" />
                  <text x="285" y="121" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="bold">달 (삭/망)</text>
                  <line x1="252" y1="98" x2="271" y2="98" stroke="#38bdf8" strokeWidth="2" markerEnd="url(#arrowSkyDoc)" />
                  <line x1="98" y1="98" x2="78" y2="98" stroke="#38bdf8" strokeWidth="2" markerEnd="url(#arrowSkyDoc)" />
                  <text x="175" y="184" textAnchor="middle" fill="#7dd3fc" fontSize="10" fontWeight="bold">
                    태양·달 일직선 → 당기는 힘 합산 → 최대 조차(사리)
                  </text>
                </>
              )}
              {astroMode === 'NEAP' && (
                <>
                  <circle cx="175" cy="22" r="10" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.5" />
                  <text x="214" y="25" fill="#e2e8f0" fontSize="9.5" fontWeight="bold">달 (상·하현, 90°)</text>
                  <line x1="175" y1="43" x2="175" y2="34" stroke="#38bdf8" strokeWidth="2" markerEnd="url(#arrowSkyDoc)" />
                  <text x="175" y="184" textAnchor="middle" fill="#fcd34d" fontSize="10" fontWeight="bold">
                    태양·달 직각 → 힘이 서로 상쇄 → 최소 조차(조금)
                  </text>
                </>
              )}
              {astroMode === 'DECLINATION' && (
                <>
                  <circle cx="272" cy="54" r="10" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.5" />
                  <text x="272" y="38" textAnchor="middle" fill="#6ee7b7" fontSize="9.5" fontWeight="bold">달 적위 최대 (±28.5°)</text>
                  <line x1="238" y1="70" x2="258" y2="61" stroke="#34d399" strokeWidth="2" markerEnd="url(#arrowSkyDoc)" />
                  <text x="175" y="184" textAnchor="middle" fill="#6ee7b7" fontSize="10" fontWeight="bold">
                    기울어진 물 덩어리 → 낮/밤 만조 높이 차이(일조부등)
                  </text>
                </>
              )}
            </svg>

            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li><strong className="text-slate-100">달과 태양의 힘 비율</strong>: 달이 지구에 훨씬 가까워 바닷물을 당기는 힘(기조력)은 <span className="font-mono text-sky-300">달 : 태양 ≈ 2.2 : 1</span>입니다. 태양·지구·달이 일직선으로 서면 힘이 합쳐져 물높이 차가 가장 커지고(<strong className="text-sky-300">사리</strong>), 직각(90°)이 되면 힘이 분산되어 차이가 가장 작아집니다(<strong className="text-amber-300">조금</strong>).</li>
              <li><strong className="text-emerald-300">낮 만조와 밤 만조 높이가 다른 이유 (일조부등)</strong>: 지구 자전축(23.4°)과 달의 공전길(5.1°)이 기울어져 있어 바닷물이 부푼 타원도 비스듬히 기울어집니다. 지구가 하루 한 바퀴 돌 때 한반도가 이 타원의 두꺼운 쪽과 얇은 쪽을 번갈아 지나므로, 하루 2번 오는 만조의 높이가 서로 다르게 나타납니다.</li>
              <li><strong className="text-slate-100">지구가 돌아 생기는 힘 (전향력)</strong>: 지구 자전 때문에 북반구에서 움직이는 바닷물은 진행 방향의 오른쪽으로 살짝 휘어집니다. 탁 트인 먼 바다에서는 물이 빙글빙글 도는 흐름(회전성 조류)을 만들지만, <strong className="text-slate-100">서해의 9m 큰 물높이 차이는 이 힘 때문이 아니라 얕은 수심과 호리병 같은 지형이 물을 가둬 증폭</strong>시키기 때문입니다.</li>
            </ul>
          </section>

          {/* 2. 한반도 조류 방향 · 지역별 조차와 증폭 원인 */}
          <section className="py-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-[16px] sm:text-[17px] font-bold text-emerald-300">
                2. 우리나라 물살 방향과 서해·남해·동해 물높이 차이
              </h3>
              <div className="flex gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setFlowMode('FLOOD')}
                  className={`px-2.5 py-1 rounded border font-semibold transition cursor-pointer ${
                    flowMode === 'FLOOD'
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                      : 'bg-slate-900 text-slate-400 border-slate-700/60'
                  }`}
                >
                  밀물 (들물)
                </button>
                <button
                  type="button"
                  onClick={() => setFlowMode('EBB')}
                  className={`px-2.5 py-1 rounded border font-semibold transition cursor-pointer ${
                    flowMode === 'EBB'
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                      : 'bg-slate-900 text-slate-400 border-slate-700/60'
                  }`}
                >
                  썰물 (날물)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
              <svg
                viewBox="0 0 250 245"
                className="w-full h-auto rounded-lg bg-slate-950/80 border border-slate-800"
                role="img"
                aria-label="한반도 정밀 해안선과 밀물·썰물 조류 방향: 외해 회전성 우세, 서해 연안 왕복성 우세, 협수로 비대칭 왕복 급류"
              >
                <defs>
                  <linearGradient id="seaBgGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#081326" />
                    <stop offset="100%" stopColor="#0b1d36" />
                  </linearGradient>
                  <linearGradient id="landGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#26354d" />
                    <stop offset="100%" stopColor="#1b273b" />
                  </linearGradient>
                  <marker id="flowArrowDoc" markerWidth="6.5" markerHeight="6.5" refX="5" refY="3.2" orient="auto">
                    <path d="M0,0.5 L6,3.2 L0,6 Z" fill={flowMode === 'FLOOD' ? '#34d399' : '#fbbf24'} />
                  </marker>
                  <marker id="flowArrowRed" markerWidth="6" markerHeight="6" refX="4.8" refY="3" orient="auto">
                    <path d="M0,0.5 L5.5,3 L0,5.5 Z" fill="#fb7185" />
                  </marker>
                </defs>

                <rect x="0" y="0" width="250" height="245" fill="url(#seaBgGrad)" />
                <g stroke="#1e293b" strokeWidth="0.6" strokeDasharray="2 3">
                  <line x1="0" y1="62" x2="250" y2="62" />
                  <line x1="0" y1="122" x2="250" y2="122" />
                  <line x1="0" y1="182" x2="250" y2="182" />
                  <line x1="65" y1="0" x2="65" y2="245" />
                  <line x1="135" y1="0" x2="135" y2="245" />
                  <line x1="205" y1="0" x2="205" y2="245" />
                </g>

                <path
                  d="M 192 14
                     C 185 13, 177 16, 171 19
                     C 162 20, 152 17, 145 18
                     C 138 22, 134 30, 126 36
                     C 118 42, 108 47, 98 52
                     C 91 55, 84 60, 81 66
                     C 85 71, 93 74, 97 80
                     C 98 85, 95 90, 91 94
                     C 86 98, 84 103, 86 107
                     C 91 110, 97 109, 103 111
                     C 109 113, 114 115, 118 119
                     C 120 123, 121 127, 119 131
                     C 115 132, 110 132, 109 136
                     C 111 140, 115 142, 115 148
                     C 116 153, 117 158, 116 164
                     C 114 170, 114 176, 115 182
                     C 116 187, 118 190, 122 189
                     C 125 187, 127 185, 131 186
                     C 134 186, 136 182, 139 180
                     C 143 178, 148 179, 153 176
                     C 158 174, 162 172, 165 168
                     C 169 163, 171 157, 173 151
                     C 175 147, 173 144, 171 142
                     C 170 137, 170 130, 168 124
                     C 165 117, 162 111, 158 104
                     C 154 97, 148 90, 142 84
                     C 137 81, 134 78, 135 73
                     C 138 68, 144 65, 150 60
                     C 157 54, 163 46, 170 38
                     C 177 30, 185 22, 192 14 Z"
                  fill="url(#landGrad)"
                  stroke="#64748b"
                  strokeWidth="1.35"
                  strokeLinejoin="round"
                />

                <circle cx="115" cy="119" r="2.2" fill="#26354d" stroke="#64748b" strokeWidth="0.9" />
                <ellipse cx="111.5" cy="186" rx="3.2" ry="2.2" transform="rotate(-18 111.5 186)" fill="#26354d" stroke="#64748b" strokeWidth="0.9" />
                <circle cx="126.5" cy="190" r="1.9" fill="#26354d" stroke="#64748b" strokeWidth="0.8" />
                <ellipse cx="155.5" cy="179.5" rx="3.2" ry="2.6" transform="rotate(15 155.5 179.5)" fill="#26354d" stroke="#64748b" strokeWidth="0.9" />
                <ellipse cx="118" cy="213" rx="15" ry="6.8" transform="rotate(-10 118 213)" fill="url(#landGrad)" stroke="#64748b" strokeWidth="1.2" />
                <circle cx="201" cy="117" r="2.6" fill="#26354d" stroke="#64748b" strokeWidth="0.9" />
                <circle cx="218" cy="122" r="1.6" fill="#38bdf8" stroke="#94a3b8" strokeWidth="0.7" />

                <text x="142" y="128" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="bold" letterSpacing="1">한반도</text>
                <text x="118" y="229" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontWeight="600">제주도</text>
                <text x="201" y="110" textAnchor="middle" fill="#94a3b8" fontSize="7.2">울릉도</text>
                <text x="225" y="131" textAnchor="middle" fill="#7dd3fc" fontSize="7.2">독도</text>

                <ellipse cx="42" cy="134" rx="22" ry="34" fill="rgba(56, 189, 248, 0.09)" stroke="#38bdf8" strokeWidth="1.2" strokeDasharray="3 2" />
                <path
                  d={flowMode === 'FLOOD' ? 'M36,162 C20,143 22,114 38,102' : 'M48,102 C64,116 64,146 48,164'}
                  fill="none"
                  stroke={flowMode === 'FLOOD' ? '#34d399' : '#fbbf24'}
                  strokeWidth="2.1"
                  markerEnd="url(#flowArrowDoc)"
                />
                <text x="42" y="86" textAnchor="middle" fill="#7dd3fc" fontSize="8.5" fontWeight="bold">외해·중앙부</text>
                <text x="42" y="96" textAnchor="middle" fill="#94a3b8" fontSize="7.5">(회전성 우세)</text>

                <line
                  x1="92"
                  y1={flowMode === 'FLOOD' ? '164' : '116'}
                  x2="92"
                  y2={flowMode === 'FLOOD' ? '116' : '164'}
                  stroke={flowMode === 'FLOOD' ? '#34d399' : '#fbbf24'}
                  strokeWidth="2.4"
                  markerEnd="url(#flowArrowDoc)"
                />
                <text x="90" y="176" textAnchor="middle" fill="#6ee7b7" fontSize="8" fontWeight="bold">연안 왕복</text>

                <line
                  x1="103"
                  y1={flowMode === 'FLOOD' ? '196' : '182'}
                  x2="112"
                  y2={flowMode === 'FLOOD' ? '182' : '196'}
                  stroke="#fb7185"
                  strokeWidth="2.6"
                  markerEnd="url(#flowArrowRed)"
                />
                <text x="52" y="196" textAnchor="middle" fill="#fda4af" fontSize="8" fontWeight="bold">협수로 (울돌목 등)</text>
                <text x="52" y="206" textAnchor="middle" fill="#94a3b8" fontSize="7.4">(비대칭 왕복 급류)</text>

                <line
                  x1={flowMode === 'FLOOD' ? '182' : '132'}
                  y1="196"
                  x2={flowMode === 'FLOOD' ? '132' : '182'}
                  y2="196"
                  stroke={flowMode === 'FLOOD' ? '#34d399' : '#fbbf24'}
                  strokeWidth="2.4"
                  markerEnd="url(#flowArrowDoc)"
                />
                <text x="164" y="211" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="600">
                  남해 ({flowMode === 'FLOOD' ? '서진' : '동진'})
                </text>

                <line
                  x1="190"
                  y1={flowMode === 'FLOOD' ? '160' : '125'}
                  x2="190"
                  y2={flowMode === 'FLOOD' ? '125' : '160'}
                  stroke="#64748b"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                  markerEnd="url(#flowArrowDoc)"
                />
                <text x="210" y="150" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontWeight="600">동해</text>
                <text x="210" y="160" textAnchor="middle" fill="#64748b" fontSize="7.4">(조차 미약)</text>
              </svg>

              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 flex flex-col justify-between space-y-2">
                <div className="text-xs font-bold text-slate-200 flex justify-between items-baseline">
                  <span>지역별 평균 대조차 (사리)</span>
                  <span className="text-[11px] font-mono text-slate-400">KHOA 기준</span>
                </div>
                <div className="space-y-2 flex-1 flex flex-col justify-center">
                  {KOREA_TIDAL_RANGES.map((item) => (
                    <div key={item.region} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">{item.region}</span>
                        <span className="font-mono font-bold text-slate-100">{item.rangeM.toFixed(1)}m</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${Math.max(4, (item.rangeM / 9.2) * 100)}%`, backgroundColor: item.color }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 해역별 조차 원인 비교 (불렛 리스트로 풀어서 가독성 강화) */}
            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-emerald-400">
              {SEA_RESONANCE_TABLE.map((row) => (
                <li key={row.sea}>
                  <strong className="text-slate-100">{row.sea}</strong>{' '}
                  <span className="font-mono font-bold text-emerald-300">({row.range})</span>: {row.depth}, {row.topo} — {row.resonance}
                </li>
              ))}
            </ul>

            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li><strong className="text-slate-100">우리나라 물살 방향</strong>: 밀물(들물) 때는 <strong className="text-emerald-300">서해는 북쪽, 남해는 서쪽</strong>으로 흐르고, 썰물(날물) 때는 <strong className="text-amber-300">서해는 남쪽, 남해는 동쪽</strong>으로 빠져나갑니다.</li>
              <li><strong className="text-slate-100">바다마다 다른 물살 모양</strong>: 깊은 먼 바다(외해)는 물이 둥글게 도는 흐름이 많지만, <strong className="text-emerald-300">서해 연안</strong>은 앞뒤로 왕복하는 흐름이 우세합니다. 울돌목·맹골수도 같은 좁은 수로는 물이 한꺼번에 몰려 매우 거센 왕복 급류가 생깁니다.</li>
            </ul>
          </section>

          {/* 3. 조석 주기 · 물때 체계(매핑표) · 물때별 유속표 */}
          <section className="py-5 space-y-3">
            <h3 className="text-[16px] sm:text-[17px] font-bold text-emerald-300">
              3. 물때표 읽는 법: 30일 주기 · 매일 50분 지연 · 물때별 유속
            </h3>
            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li><strong className="text-slate-100">왜 약 30일 주기일까?</strong>: 달이 지구를 한 바퀴 도는 데 27.32일이 걸리지만, 그사이 지구도 태양 주위를 공전하기 때문에 태양-지구-달이 다시 일직선이 되려면 <strong className="text-emerald-300">29.53일(음력 한 달)</strong>이 걸립니다. 그래서 한 달에 사리와 조금이 각각 2번씩 찾아옵니다.</li>
              <li><strong className="text-slate-100">왜 매일 약 50분씩 늦어질까?</strong>: 지구가 24시간 자전하는 동안 달도 같은 방향으로 약 13.2° 이동합니다. 지구가 달을 따라잡기 위해 더 돌아야 하는 시간은 <span className="font-mono text-sky-300">(13.2° ÷ 360°) × 24시간 ≈ 52.8분</span>(평균 약 50분)입니다. 어제 10시 만조였다면 오늘은 약 10시 50분에 만조가 됩니다.</li>
              <li><strong className="text-slate-100">조석 지각 (하루이틀 늦게 오는 최강 물살)</strong>: 바닷물도 무게와 관성이 있어 달·태양이 일직선이 된 당일(음력 1·16일)보다 <strong className="text-amber-300">1~2일 뒤(음력 2~3일·17~18일)</strong>에 실제 물높이 차이와 물살이 가장 세집니다.</li>
              <li><strong className="text-slate-100">핵심 용어 4가지</strong>: <strong className="text-sky-300">사리</strong>(물살·조차 최대), <strong className="text-amber-300">조금</strong>(물살·조차 최소), <strong className="text-slate-100">무시</strong>(조금 전후 1~2일, 물이 거의 안 흐르는 구간), <strong className="text-slate-100">백중사리</strong>(음력 7월 15일 전후, 대체로 1년 중 가장 큰 사리급이며 지역에 따라 3·9월 춘추분 사리가 더 클 때도 있음).</li>
              <li><strong className="text-emerald-300">사는 물</strong>(조금·무시 → 사리로 갈수록 물살이 강해지는 시기) / <strong className="text-amber-300">죽는 물</strong>(사리 → 조금·무시로 갈수록 물살이 약해지는 시기).</li>
              <li><strong className="text-slate-100">7물때(서해) vs 8물때(남·제주·동해) 공식</strong>: <span className="font-mono text-slate-200">물때 = ((음력일 − 1) mod 15) + 기준(서해 7 / 남·동해 8)</span> (15가 넘으면 15를 뺌). 서해는 음력 1·16일을 7물, 남·동해는 8물로 부릅니다.</li>
            </ul>

            <div className="sm:hidden divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-950/60">
              {MUL_MAPPING_TABLE.map((row) => (
                <div key={row.lunar} className="p-2.5 space-y-1 text-xs">
                  <div className="font-mono font-bold text-slate-100">{row.lunar}</div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span><span className="text-slate-400">7물때(서해):</span> <strong className="text-sky-300">{row.mul7}</strong></span>
                    <span><span className="text-slate-400">8물때(남·제·동):</span> <strong className="text-emerald-300">{row.mul8}</strong></span>
                  </div>
                  <div className="text-slate-300 leading-relaxed">{row.phase}</div>
                </div>
              ))}
            </div>
            <div className="hidden sm:block overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-[13px] text-left border-collapse leading-relaxed">
                <thead>
                  <tr className="bg-slate-900 text-slate-400 border-b border-slate-800">
                    <th className="py-2 px-2.5">음력일</th>
                    <th className="py-2 px-2.5">7물때 (서해)</th>
                    <th className="py-2 px-2.5">8물때 (남·제주·동)</th>
                    <th className="py-2 px-2.5">조석 위상</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-slate-300">
                  {MUL_MAPPING_TABLE.map((row) => (
                    <tr key={row.lunar}>
                      <td className="py-2 px-2.5 font-mono text-slate-100 whitespace-nowrap">{row.lunar}</td>
                      <td className="py-2 px-2.5 font-semibold text-sky-300 whitespace-nowrap">{row.mul7}</td>
                      <td className="py-2 px-2.5 font-semibold text-emerald-300 whitespace-nowrap">{row.mul8}</td>
                      <td className="py-2 px-2.5">{row.phase}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="sm:hidden divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-950/60">
              {CURRENT_SPEED_TABLE.map((row) => (
                <div key={row.stage} className="p-2.5 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-100">{row.stage}</span>
                    <span className="font-mono text-sky-300 shrink-0">조차비 {row.rangeRatio}</span>
                  </div>
                  <div className="font-mono font-semibold text-emerald-300">{row.speed}</div>
                  <div className="text-slate-300 leading-relaxed">{row.note}</div>
                </div>
              ))}
            </div>
            <div className="hidden sm:block overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-[13px] text-left border-collapse leading-relaxed">
                <thead>
                  <tr className="bg-slate-900 text-slate-400 border-b border-slate-800">
                    <th className="py-2 px-2.5">물때 구간</th>
                    <th className="py-2 px-2.5">대표 유속 (일반 연안)</th>
                    <th className="py-2 px-2.5">조차비</th>
                    <th className="py-2 px-2.5">현장 체감</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-slate-300">
                  {CURRENT_SPEED_TABLE.map((row) => (
                    <tr key={row.stage}>
                      <td className="py-2 px-2.5 font-semibold text-slate-100">{row.stage}</td>
                      <td className="py-2 px-2.5 font-mono text-emerald-300 whitespace-nowrap">{row.speed}</td>
                      <td className="py-2 px-2.5 font-mono text-sky-300 whitespace-nowrap">{row.rangeRatio}</td>
                      <td className="py-2 px-2.5">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              * 물높이 차이(조차비)는 사리가 조금의 약 2배지만, 실제 물살 속도(유속)는 지형에 따라 3~5배까지도 빨라집니다. 채비 무게는 물때 숫자보다 앱의 <strong className="text-slate-200">현재 유속(m/s)</strong>을 보고 맞추는 것이 가장 정확합니다.
            </p>
          </section>

          {/* 4. 유속 시계열 · 만조≠전류 위상 시차 · 기상조 · 해역 전략 */}
          <section className="py-5 space-y-3">
            <h3 className="text-[16px] sm:text-[17px] font-bold text-emerald-300">
              4. 하루 중 물살이 가장 빠른 시간과 안전 주의사항
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <svg
                viewBox="0 0 260 110"
                className="w-full h-auto rounded-lg bg-slate-950/70 border border-slate-800"
                role="img"
                aria-label="정상파 기준 조위와 유속의 1/12 법칙: 간조·만조에 유속 0, 중들물·중날물에 유속 최대"
              >
                <text x="130" y="14" textAnchor="middle" fill="#cbd5e1" fontSize="9" fontWeight="bold">
                  하루 물살 변화 (1/12 법칙 · 정상파 기준)
                </text>
                <line x1="16" y1="82" x2="244" y2="82" stroke="#334155" strokeWidth="1" />
                <path d="M20,78 C68,78 84,28 130,28 C176,28 192,78 240,78" fill="none" stroke="#38bdf8" strokeWidth="1.9" />
                <path d="M20,82 Q75,22 130,82 Q185,22 240,82" fill="rgba(16, 185, 129, 0.14)" stroke="#34d399" strokeWidth="1.7" strokeDasharray="3 2" />
                <text x="20" y="95" textAnchor="middle" fill="#94a3b8" fontSize="8">간조</text>
                <text x="75" y="95" textAnchor="middle" fill="#34d399" fontSize="8.2" fontWeight="bold">중들물(최대)</text>
                <text x="130" y="95" textAnchor="middle" fill="#fbbf24" fontSize="8">만조</text>
                <text x="185" y="95" textAnchor="middle" fill="#34d399" fontSize="8.2" fontWeight="bold">중날물(최대)</text>
                <text x="240" y="95" textAnchor="middle" fill="#94a3b8" fontSize="8">간조</text>
                <text x="130" y="106" textAnchor="middle" fill="#94a3b8" fontSize="7.5">실선: 물높이 h(t) / 점선: 물살 속도 |dh/dt|</text>
              </svg>

              <svg
                viewBox="0 0 260 110"
                className="w-full h-auto rounded-lg bg-slate-950/70 border border-slate-800"
                role="img"
                aria-label="연안 혼합파에서 만조 시각과 전류(유속 0) 시각 사이에 수십 분에서 1~2시간 시차가 생기는 위상 비교"
              >
                <text x="130" y="14" textAnchor="middle" fill="#fde68a" fontSize="9" fontWeight="bold">
                  연안 혼합파: 만조 시각 ≠ 물돌이(유속 0) 시각
                </text>
                <line x1="16" y1="56" x2="244" y2="56" stroke="#334155" strokeWidth="1" />
                <path d="M20,80 C58,80 78,26 118,26 C158,26 178,80 240,80" fill="none" stroke="#38bdf8" strokeWidth="1.9" />
                <path d="M20,56 C46,22 106,22 146,56 C180,86 216,86 240,56" fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeDasharray="3 2" />
                <line x1="118" y1="24" x2="118" y2="84" stroke="#38bdf8" strokeWidth="1" strokeDasharray="2 2" />
                <line x1="146" y1="24" x2="146" y2="84" stroke="#f59e0b" strokeWidth="1" strokeDasharray="2 2" />
                <rect x="118" y="65" width="28" height="13" rx="2" fill="rgba(245, 158, 11, 0.25)" />
                <text x="132" y="74" textAnchor="middle" fill="#fde68a" fontSize="7.8" fontWeight="bold">시차</text>
                <text x="112" y="95" textAnchor="end" fill="#7dd3fc" fontSize="8">만조(수위 최고)</text>
                <text x="150" y="95" textAnchor="start" fill="#fbbf24" fontSize="8">전류(유속 0)</text>
                <text x="130" y="106" textAnchor="middle" fill="#94a3b8" fontSize="7.5">진행파 성분으로 만조 후 30~120분 뒤 전류</text>
              </svg>
            </div>

            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li><strong className="text-slate-100">중들물·중날물이 가장 빠른 이유 (1/12 법칙)</strong>: 물높이는 사인 곡선처럼 완만히 오르다 가운데에서 가파르게 변합니다. 간조~만조 6시간 중 첫 1시간·마지막 1시간은 물높이가 조금만 변해 물살이 느리지만, <strong className="text-emerald-300">가운데 2시간(중들물·중날물)에는 변화율(<span className="font-mono">|dh/dt|</span>)이 최대가 되어 전체 물높이 변화의 절반(6/12)</strong>이 한꺼번에 움직입니다.</li>
              <li><strong className="text-amber-300">만조 시간 ≠ 물이 멈추는 시간(전류)</strong>: 갇힌 만 안에서는 만조 때 물살도 멈추지만, 트인 해안·수로에서는 물이 더 안쪽으로 밀려가는 흐름이 남아 있어 <strong className="text-slate-100">만조(최고 수위) 후 30분~2시간 뒤에야 물살이 멈추는(전류)</strong> 시차가 자주 생깁니다.</li>
              <li><strong className="text-sky-300">물때표와 조류표 함께 보기</strong>: 물때표는 '물높이', 조류표는 '물살' 기준입니다. 물때표로 사리·조금을 먼저 본 뒤, 조류표나 앱의 유속(m/s)으로 실제 물이 멈추는 시각과 속도를 확인하세요.</li>
              <li><strong className="text-rose-300">날씨로 높아지는 물높이 (기상조 안전)</strong>: 태풍·저기압이 오면 기압이 낮아진 만큼 바닷물이 더 부풀어 오릅니다(<span className="font-mono text-rose-300">기압 1 hPa 하강 ≈ 물높이 약 +1 cm 상승</span>). 육지로 부는 강한 바람까지 겹치면 갯바위·석축 퇴로가 물때표 예상보다 훨씬 빨리 잠길 수 있습니다.</li>
              <li><strong className="text-slate-100">동해 vs 남해 낚시 팁</strong>: 동해는 물높이 차(~0.3m)가 작아 평소 내항 물 교체가 약하므로 <strong className="text-emerald-300">상대적으로 사리 무렵</strong>이 유리합니다. 반대로 남해 중·서부(여수·완도·진도 등)는 평소 물살이 세서 <strong className="text-sky-300">무시·조금</strong> 때 채비 안착이 쉬워 낚시가 더 잘 풀리기도 합니다.</li>
            </ul>
          </section>

          {/* 5. 물 흐름과 먹이사슬 · 박명 · 수온 */}
          <section className="py-5 space-y-2.5">
            <h3 className="text-[16px] sm:text-[17px] font-bold text-emerald-300">
              5. 왜 물이 흘러야 물고기가 낚일까? (먹이사슬 · 해창 · 수온)
            </h3>
            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li><strong className="text-slate-100">물살이 차려주는 바다 밥상</strong>: 밀물이 들어오면 플랑크톤과 작은 먹이가 연안으로 밀려오고, 이를 먹으러 멸치·전갱이 같은 <strong className="text-sky-300">작은 먹이고기(베이트피시)</strong>가 따라 들어옵니다. 썰물 때는 반대로 먹이고기가 먼 바다로 빠져나가며 큰 포식어들이 길목에서 기다립니다. 그래서 물이 완전히 멈춘 때보다 <strong className="text-emerald-300">적당히 물살이 살아 있을 때(중들물·중날물)</strong> 입질이 훨씬 잘 들어옵니다.</li>
              <li><strong className="text-slate-100">아침·저녁 해창 (시민박명 피딩)</strong>: 해가 뜨기 직전이나 진 직후(태양 고도 −6°~0°, 일출 전·일몰 후 약 <strong className="text-amber-300">30~60분</strong>)는 물속이 어스름해져 작은 물고기의 경계심이 풀리고 포식어종의 사냥이 가장 활발해지는 황금 시간대입니다.</li>
              <li><strong className="text-slate-100">수온에 따른 먹이사슬 이동</strong>: 계절이 바뀌어 바닷물 온도가 변하면 플랑크톤 → 작은 먹이고기 → 큰 포식어가 함께 움직입니다. 이제 어종별로 물때와 물살을 어떻게 다르게 타는지 6장부터 자세히 살펴봅니다.</li>
            </ul>
          </section>

          {/* 6. 어종별 조석·조류 공략 ① 회유어종 (5장 회유어종 통합) */}
          <section className="py-5 space-y-3">
            <h3 className="text-[16px] sm:text-[17px] font-bold text-sky-300">
              6. 어종별 물때·조류 공략 ① 회유어종 (방어·부시리·삼치·고등어·갈치·전어·농어)
            </h3>
            <p className="text-slate-300">
              회유어종은 물살을 타며 먹이고기를 직접 추격하는 어종입니다. 이들의 움직임은 <strong className="text-slate-100">① 계절에 따른 큰 이동(거시 회유)</strong>과 <strong className="text-sky-300">② 하루 물때·조류에 따른 연안 접근(미시 회유)</strong> 두 가지로 나뉩니다.
            </p>

            {/* 인포그래픽 1: 시점 분리 (① 위에서 본 평면도 + ② 옆에서 자른 수중 단면도) */}
            <div className="grid grid-cols-1 gap-3">
              {/* 시점 ① 위에서 내려다본 평면도 (수면 조류 · 조목 · 와류) */}
              <div className="rounded-xl bg-slate-950/85 border border-slate-800 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-sky-300">① 위에서 내려다본 시점 (평면도 · 수면 물살)</span>
                  <span className="text-[11px] text-slate-400">드론으로 바다 위를 본 모습</span>
                </div>
                <svg
                  viewBox="0 0 560 190"
                  className="w-full h-auto rounded-lg bg-[#081326] border border-slate-800/80"
                  role="img"
                  aria-label="위에서 내려다본 평면도: 육지와 방파제 끝을 스치는 빠른 본류, 조목 거품띠의 회유어종, 방파제 뒤편 와류 대피처"
                >
                  <defs>
                    <marker id="currBlueTop" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                      <path d="M0,0 L7,3.5 L0,7 Z" fill="#38bdf8" />
                    </marker>
                    <marker id="eddyGreen" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                      <path d="M0,0 L6,3 L0,6 Z" fill="#34d399" />
                    </marker>
                  </defs>

                  {/* 육지 & 돌출 방파제/곶부리 (상단) */}
                  <path
                    d="M0,0 L560,0 L560,26 L280,26 L245,30 L205,74 L170,74 L140,34 L0,34 Z"
                    fill="#1e293b"
                    stroke="#64748b"
                    strokeWidth="1.5"
                  />
                  <text x="68" y="21" textAnchor="middle" fill="#cbd5e1" fontSize="11" fontWeight="bold">육지 (해안선)</text>
                  <text x="188" y="57" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="bold">방파제·곶부리</text>
                  <text x="435" y="18" textAnchor="middle" fill="#94a3b8" fontSize="10">내항 / 만 안쪽</text>

                  {/* 빠른 본류 (좌 → 우) */}
                  <line x1="20" y1="118" x2="530" y2="118" stroke="#38bdf8" strokeWidth="2.8" markerEnd="url(#currBlueTop)" />
                  <line x1="35" y1="146" x2="515" y2="146" stroke="#38bdf8" strokeWidth="1.8" strokeDasharray="6 4" markerEnd="url(#currBlueTop)" />
                  <text x="290" y="110" textAnchor="middle" fill="#7dd3fc" fontSize="12" fontWeight="bold">
                    빠른 본류 (외해 조류 방향 →)
                  </text>
                  <text x="290" y="166" textAnchor="middle" fill="#bae6fd" fontSize="11">
                    회유어종(방어·삼치·농어) 순찰 · 먹이고기 이동 통로
                  </text>

                  {/* 조목 (거품띠 · 본류와 느린 물의 경계) */}
                  <path d="M205,74 C275,86 385,84 535,92" fill="none" stroke="#f8fafc" strokeWidth="1.8" strokeDasharray="3 5" />
                  <rect x="372" y="64" width="162" height="22" rx="4" fill="#0f172a" fillOpacity="0.88" stroke="#38bdf8" strokeOpacity="0.5" />
                  <text x="453" y="79" textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontWeight="bold">
                    조목 (거품띠 · 물살 경계)
                  </text>

                  {/* 방파제 뒤편 와류 (반전류) */}
                  <ellipse cx="288" cy="56" rx="58" ry="22" fill="rgba(52, 211, 153, 0.14)" stroke="#34d399" strokeWidth="1.4" strokeDasharray="4 3" />
                  <path
                    d="M258,58 C264,42 312,42 316,56 C314,68 272,68 265,61"
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="1.8"
                    markerEnd="url(#eddyGreen)"
                  />
                  <text x="288" y="54" textAnchor="middle" fill="#6ee7b7" fontSize="11" fontWeight="bold">와류 (느린 반전류)</text>
                  <text x="288" y="68" textAnchor="middle" fill="#cbd5e1" fontSize="9.5">무늬오징어·사리 때 저서어 대피</text>
                </svg>
              </div>

              {/* 시점 ② 옆에서 자른 수중 단면도 (수심 · 바닥 지형 · 어종 층위) */}
              <div className="rounded-xl bg-slate-950/85 border border-slate-800 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-300">② 옆에서 자른 시점 (수중 단면도 · 바닥 지형)</span>
                  <span className="text-[11px] text-slate-400">수족관 유리창처럼 옆에서 본 모습</span>
                </div>
                <svg
                  viewBox="0 0 560 195"
                  className="w-full h-auto rounded-lg bg-[#081326] border border-slate-800/80"
                  role="img"
                  aria-label="옆에서 자른 수중 단면도: 해수면 아래 중상층 회유어종, 바닥 모래펄 경계의 광어·갑오징어, 수중여 뒤편 와류의 우럭·볼락, 깊은 물골 후퇴 길목"
                >
                  <defs>
                    <marker id="currBlueSide" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                      <path d="M0,0 L7,3.5 L0,7 Z" fill="#38bdf8" />
                    </marker>
                  </defs>

                  {/* 해수면 (0m) */}
                  <path d="M0,26 Q70,20 140,26 T280,26 T420,26 T560,26" fill="none" stroke="#38bdf8" strokeWidth="2" />
                  <text x="14" y="18" fill="#7dd3fc" fontSize="10.5" fontWeight="bold">해수면 (0m)</text>

                  {/* 중·상층 조류 & 회유어 */}
                  <line x1="50" y1="54" x2="500" y2="54" stroke="#38bdf8" strokeWidth="2.2" markerEnd="url(#currBlueSide)" />
                  <text x="275" y="46" textAnchor="middle" fill="#bae6fd" fontSize="11.5" fontWeight="bold">
                    중·상층 빠른 물살 → 회유어종 (방어·삼치·고등어·무늬오징어)
                  </text>

                  {/* 수심 깊이 표시 화살표 */}
                  <line x1="22" y1="32" x2="22" y2="145" stroke="#64748b" strokeWidth="1.2" strokeDasharray="3 3" />
                  <text x="28" y="92" fill="#94a3b8" fontSize="9.5">수심 ↓</text>

                  {/* 해저 바닥 지형 (좌: 모래·펄 / 중: 수중여 암반 / 우: 수심 급변 물골) */}
                  <path
                    d="M0,148 L195,148 Q225,146 245,112 Q268,96 292,114 Q310,144 335,148 L395,148 Q425,152 445,176 L560,178 L560,195 L0,195 Z"
                    fill="#1e293b"
                    stroke="#64748b"
                    strokeWidth="1.5"
                  />

                  {/* 모래·펄 평지 라벨 */}
                  <text x="112" y="138" textAnchor="middle" fill="#fcd34d" fontSize="11" fontWeight="bold">
                    광어·양태·갑오징어
                  </text>
                  <text x="112" y="172" textAnchor="middle" fill="#cbd5e1" fontSize="10.5">
                    모래·펄 평지 (몸 숨기고 매복)
                  </text>

                  {/* 수중여 (암반) */}
                  <text x="268" y="134" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="bold">
                    수중여 (암반)
                  </text>

                  {/* 수중여 뒤편 와류 (조류가 막혀 느린 곳) */}
                  <ellipse cx="352" cy="122" rx="46" ry="19" fill="rgba(52, 211, 153, 0.16)" stroke="#34d399" strokeWidth="1.3" strokeDasharray="3 3" />
                  <text x="352" y="119" textAnchor="middle" fill="#6ee7b7" fontSize="10.5" fontWeight="bold">여 뒤편 매복</text>
                  <text x="352" y="133" textAnchor="middle" fill="#d1fae5" fontSize="9.5">우럭·볼락·쭈꾸미</text>

                  {/* 수심 급변 물골 */}
                  <text x="488" y="160" textAnchor="middle" fill="#7dd3fc" fontSize="11" fontWeight="bold">
                    깊은 물골 (브레이크)
                  </text>
                  <text x="488" y="189" textAnchor="middle" fill="#94a3b8" fontSize="10">
                    날물 후퇴 길목
                  </text>
                </svg>
              </div>
            </div>

            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li><strong className="text-slate-100">거시적 회유 (계절·수온선 이동)</strong>: 봄~초여름 수온이 오르면 쿠로시오·쓰시마 난류를 따라 <strong className="text-emerald-300">어군이 산란과 먹이를 찾아 북상</strong>하고, 가을~초겨울 표층 수온이 내려가면 <strong className="text-amber-300">월동을 위해 남쪽이나 깊은 외해로 남하</strong>합니다(특히 가을은 월동 전 먹성이 극대화되는 시즌). 이 이동 경로에서 조차가 커져 외해 물이 연안 깊숙이 밀려드는 <strong className="text-sky-300">사리 전후</strong>에 연안 접근 빈도가 높아집니다.</li>
              <li><strong className="text-slate-100">조목(조류 경계면)과 와류(반전류)</strong>: 회유어는 넓은 바다를 무작정 돌지 않고, 빠른 본류와 느린 물이 부딪히는 <strong className="text-sky-300">조목(거품띠·물결 경계)</strong>을 따라 순찰하며 먹이를 가두고 사냥합니다. 또한 곶부리·방파제 끝·수중여 뒤편의 느린 <strong className="text-emerald-300">와류 지대</strong>에 숨어 힘을 아끼다가 본류를 타고 떠내려오는 먹이를 덮칩니다.</li>
              <li><strong className="text-slate-100">하루 물때 공략 (들물·날물·물돌이)</strong>:
                <ul className="list-[circle] pl-5 mt-1.5 space-y-1.5 text-[14px] text-slate-300">
                  <li><strong className="text-emerald-300">초들물 ~ 중들물 (가장 유리)</strong>: 맑고 산소가 풍부한 외해 물과 먹이고기가 함께 밀려들고 수위가 높아져 얕은 여밭·방파제 석축 근처까지 과감히 들어옵니다.</li>
                  <li><strong className="text-amber-300">초날물 ~ 중날물</strong>: 만·내항에 있던 먹이고기가 빠지는 물살을 타고 외해로 나가는 길목(곶부리, 방파제 끝단, 수중여 뒤편)에서 매복·추격 사냥이 활발합니다.</li>
                  <li><strong className="text-slate-100">물돌이 전후</strong>: 물살이 멈추면 먹이고기 움직임이 둔해져 활성도 함께 떨어지지만, <strong className="text-sky-300">물돌이가 끝나고 새 조류가 트이기 시작하는 초반 30분</strong>은 먹이 활동이 다시 살아나는 핵심 타이밍입니다. 해뜰녘·해질녘(시민박명)과 겹치면 연안 초근접 입질이 잦아집니다.</li>
                </ul>
              </li>
            </ul>

            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              {PELAGIC_TIDE_TABLE.map((row) => (
                <li key={row.stage}>
                  <strong className="text-sky-300">{row.stage}</strong>{' '}
                  <span className="font-mono text-emerald-300 text-[13px]">({row.flow})</span>: {row.pattern}
                </li>
              ))}
            </ul>
          </section>

          {/* 7. 어종별 조석·조류 공략 ② 저서어 */}
          <section className="py-5 space-y-3">
            <h3 className="text-[16px] sm:text-[17px] font-bold text-emerald-300">
              7. 어종별 물때·조류 공략 ② 저서어 (광어·우럭·볼락·양태·노래미·붕장어)
            </h3>
            <p className="text-slate-300">
              바닥에 붙어 사는 저서어는 회유어와 정반대로, 물살을 오래 거슬러 헤엄치기보다 <strong className="text-slate-100">지형 뒤에 숨어 조류가 먹이를 데려다주기를 기다리거나 물살이 적당한 날에 이동</strong>합니다.
            </p>

            {/* 인포그래픽 2: 어종군별 적정 유속 활성 곡선 */}
            <svg
              viewBox="0 0 380 125"
              className="w-full h-auto rounded-lg bg-slate-950/75 border border-slate-800"
              role="img"
              aria-label="어종군별 적정 유속 활성 곡선: 저서어와 저서성 두족류는 0.2~0.7m/s 완류~중류에서 최상, 회유어는 0.5~1.5m/s 중류~강류에서 최상"
            >
              <text x="190" y="15" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="bold">
                어종군별 유속에 따른 입질 활성도 (왜 물때 선호가 다를까?)
              </text>
              <line x1="34" y1="95" x2="356" y2="95" stroke="#475569" strokeWidth="1" />
              <line x1="34" y1="24" x2="34" y2="95" stroke="#475569" strokeWidth="1" />
              <text x="20" y="60" textAnchor="middle" fill="#94a3b8" fontSize="8" transform="rotate(-90 20 60)">활성도</text>

              {/* 저서성 두족류 (쭈꾸미·갑오징어): 약한 유속 피크 */}
              <path d="M36,93 C58,28 112,26 165,68 C210,92 260,94 345,94" fill="none" stroke="#fbbf24" strokeWidth="2" />
              {/* 저서어 (광어·우럭): 완~중류 종 모양 피크 */}
              <path d="M36,93 C76,42 135,24 195,46 C248,66 290,88 345,93" fill="none" stroke="#34d399" strokeWidth="2.1" />
              {/* 회유어종 (방어·삼치·농어): 중~강류 우상향 */}
              <path d="M36,93 C105,88 175,54 245,30 C285,22 320,28 348,42" fill="none" stroke="#38bdf8" strokeWidth="2.2" />

              {/* x축 눈금 */}
              <text x="56" y="107" textAnchor="middle" fill="#94a3b8" fontSize="8">0.1~0.3 m/s</text>
              <text x="56" y="117" textAnchor="middle" fill="#fcd34d" fontSize="7.5">(조금·무시)</text>
              <text x="180" y="107" textAnchor="middle" fill="#94a3b8" fontSize="8">0.4~0.8 m/s</text>
              <text x="180" y="117" textAnchor="middle" fill="#6ee7b7" fontSize="7.5">(중물 · 적정)</text>
              <text x="308" y="107" textAnchor="middle" fill="#94a3b8" fontSize="8">0.9~1.5 m/s</text>
              <text x="308" y="117" textAnchor="middle" fill="#7dd3fc" fontSize="7.5">(사리 강류)</text>

              {/* 범례 */}
              <line x1="215" y1="29" x2="230" y2="29" stroke="#fbbf24" strokeWidth="2" />
              <text x="234" y="32" fill="#fde68a" fontSize="7.8">저서 두족류</text>
              <line x1="215" y1="41" x2="230" y2="41" stroke="#34d399" strokeWidth="2" />
              <text x="234" y="44" fill="#6ee7b7" fontSize="7.8">저서어 (광어·우럭)</text>
              <line x1="215" y1="53" x2="230" y2="53" stroke="#38bdf8" strokeWidth="2" />
              <text x="234" y="56" fill="#7dd3fc" fontSize="7.8">회유어종 (방어·삼치)</text>
            </svg>

            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li><strong className="text-slate-100">신체 조건과 적정 유속 곡선</strong>: 광어·양태는 부레가 없거나 퇴화했고, 우럭·볼락은 바위·해초 틈에 자리 잡는 습성이 강합니다. 물살이 너무 빠르면 바닥 모래·펄이 뒤집혀 시야가 흐려지고 체력 소모가 커져 바위 뒤에 웅크립니다. 반대로 물살이 완전히 멈추면 산소와 먹이(새우·게·망둥어) 공급이 끊깁니다. 따라서 <strong className="text-emerald-300">너무 약하지도, 너무 빠르지도 않은 적당한 유속</strong>일 때 가장 활발합니다.</li>
              <li><strong className="text-slate-100">하루 물때 이동 경로 (들물 전진 → 물돌이 매복 → 날물 후퇴)</strong>:
                <ul className="list-[circle] pl-5 mt-1.5 space-y-1.5 text-[14px] text-slate-300">
                  <li><strong className="text-emerald-300">초들물 ~ 중들물 (연안 전진)</strong>: 조차가 큰 서해·모래톱에서는 깊은 물골에 있던 광어·양태·망둥어가 새로 물이 차오르는 얕은 석축 하단·모래-자갈 경계까지 먹이를 찾아 올라옵니다.</li>
                  <li><strong className="text-sky-300">만조 후 물돌이 전후 (정점 매복)</strong>: 물이 가득 차고 조류가 잦아드는 시점에는 이동을 멈추고 잠긴 지형 주변에 안착합니다. 바닥에 채비를 붙이기 쉬워 바닥권 입질이 잦아지는 구간입니다.</li>
                  <li><strong className="text-amber-300">초날물 ~ 중날물 (물골 후퇴·길목 매복)</strong>: 물이 빠지면 얕은 곳에 있던 저서어들이 깊은 곳으로 이어지는 <strong className="text-slate-100">물골(수심 급변 지대)이나 수중여 턱</strong>으로 내려가, 연안에서 빠져나가는 갑각류·치어를 하류 쪽에서 받아먹습니다.</li>
                  <li><strong className="text-slate-100">간조 전후 (은신)</strong>: 수심이 낮아지고 물이 멈추면 깊은 웅덩이나 바위 틈에 숨어 휴식합니다.</li>
                </ul>
              </li>
              <li><strong className="text-slate-100">노려야 할 지형 경계와 밤낚시</strong>: 우럭·볼락은 암반이 끝나고 모래가 시작되는 경계선까지 나와 사냥하고, 광어·양태는 모래에 몸을 숨긴 채 암반에서 떨어지는 먹이를 노립니다. 사리처럼 물살이 셀 때는 방파제 꺾이는 끝단·교각 뒤·수중여 뒤 <strong className="text-emerald-300">와류 지대</strong>에 몰리며, 야행성인 <strong className="text-amber-300">우럭·볼락·붕장어</strong>는 해가 진 뒤 밤 들물에 바닥을 벗어나 중층까지 떠오르기도 합니다.</li>
            </ul>

            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-emerald-400">
              {DEMERSAL_TIDE_TABLE.map((row) => (
                <li key={row.stage}>
                  <strong className="text-emerald-300">{row.stage}</strong>{' '}
                  <span className="font-mono text-sky-300 text-[13px]">({row.flow})</span>: {row.pattern}
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-400 leading-relaxed">
              * 단, 동해안이나 남해 외해(원도권)처럼 조차가 작고 물이 맑은 곳에서는 사리 물때의 조류 유입이 오히려 저서어의 입질을 깨우는 계기가 됩니다.
            </p>
          </section>

          {/* 8. 어종별 조석·조류 공략 ③ 두족류 */}
          <section className="pt-5 pb-1 space-y-3">
            <h3 className="text-[16px] sm:text-[17px] font-bold text-amber-300">
              8. 어종별 물때·조류 공략 ③ 두족류 (쭈꾸미·갑오징어·문어 / 무늬오징어·한치)
            </h3>
            <p className="text-slate-300">
              오징어·문어류는 물고기처럼 꼬리지느러미로 헤엄치지 않고, 몸통에 물을 빨아들였다가 깔때기(수관)로 뿜어내는 <strong className="text-slate-100">제트 추진</strong>으로 움직입니다. 순간 속도는 빠르지만 강한 물살을 오래 버티면 금방 지치고, <strong className="text-amber-300">눈(시각)으로 보고 사냥</strong>하는 비중이 커 물색에 매우 민감합니다.
            </p>

            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li><strong className="text-slate-100">물색(탁도) 우선 원칙</strong>: 두족류는 달력상 물때 숫자(예: 1물, 8물)보다 <strong className="text-amber-300">물색이 맑은가</strong>가 더 중요합니다. 조금 물때라도 전날 강풍·너울로 바닥 흙탕물이 일면 입질이 뚝 끊기고, 반대로 사리라도 조류가 막힌 방파제 내항이나 만(Bay) 안쪽처럼 물이 맑고 잔잔하면 활발히 물어줍니다.</li>
              <li><strong className="text-emerald-300">저서성 두족류 (쭈꾸미 · 갑오징어 · 돌문어)</strong>: 바닥에 딱 붙어 살기 때문에 저층 물살과 탁도의 영향을 바로 받습니다.
                <ul className="list-[circle] pl-5 mt-1.5 space-y-1.5 text-[14px] text-slate-300">
                  <li><strong className="text-slate-100">선호 물때</strong>: 물살이 약하고 바닥이 안정적인 <strong className="text-amber-300">조금·무시 ~ 3물, 11~12물</strong>이 가장 유리합니다.</li>
                  <li><strong className="text-slate-100">사리 때의 대처</strong>: 물살이 세지면 쭈꾸미는 빈 소라·조개껍데기나 돌틈으로 숨고, 갑오징어는 모래·펄에 몸을 파묻어 눈만 내놓은 채 <strong className="text-sky-300">유속이 잦아드는 물돌이 전후 1시간</strong>에만 짧게 사냥합니다.</li>
                  <li><strong className="text-slate-100">들물 전략</strong>: 간조 때 드러났던 자갈·바위 지대가 초들물~중들물에 잠기면 숨어 있던 게·새우·갯지렁이가 드러나 좋은 사냥터가 됩니다.</li>
                </ul>
              </li>
              <li><strong className="text-sky-300">유영성 두족류 (무늬오징어 · 한치 · 화살촉오징어)</strong>: 바닥에 엎드리지 않고 중·하층에 떠서 먹이고기를 사냥합니다. 정면 물살을 맞기보다 곶부리·방파제에 조류가 부딪혀 꺾이는 <strong className="text-emerald-300">와류 지대</strong>나 본류·지류가 만나는 <strong className="text-sky-300">조목</strong>에 정지 비행(호버링)하며 떠밀려오는 멸치·전갱이를 덮칩니다. 특히 <strong className="text-amber-300">해질녘(시민박명)과 초들물·중들물</strong>이 겹치면 해조류 군락이나 테트라포드 앞 얕은 곳까지 대담하게 떠오릅니다.</li>
            </ul>

            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-amber-400">
              {CEPHALOPOD_TIDE_TABLE.map((row) => (
                <li key={row.stage}>
                  <strong className="text-amber-300">{row.stage}</strong>{' '}
                  <span className="font-mono text-sky-300 text-[13px]">({row.flow})</span>: {row.pattern}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </article>
    </div>,
    document.body
  );
};
