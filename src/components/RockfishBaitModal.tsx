import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface RockfishBaitModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type RigScenario = 'OPEN' | 'SNAG' | 'STRONG_SHORT' | 'HOLE';

const SCENARIO_DATA: Record<
  RigScenario,
  {
    badge: string;
    badgeColor: string;
    title: string;
    terrain: string;
    rig: string;
    bait: string;
    action: string;
    tip: string;
  }
> = {
  OPEN: {
    badge: '기본 · 80% 상황',
    badgeColor: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    title: '① 바닥이 열린 구간 (그럽 웜 + 지그헤드)',
    terrain: '선착장, 제방, 바닥이 열린 석축 라인, 간출여 조경지대',
    rig: '1/4oz (7g) 지그헤드 기본 (조류 강할 때 3/8oz 10g, 20g는 M 로드 별도)',
    bait: '3인치 그럽 웜 기본 (저활성 2인치 다운, 씨알 선별 4인치)',
    action: '텐션 폴링 착저 → 리프트 앤 폴 (30cm 띄우고 2초 폴링) / 정지(Stay)',
    tip: '10분간 입질이 없으면 ① 컬러 교체 → ② 2인치 다운 → ③ 채비 전환 → ④ 오징어 살 순서로 바꿉니다.',
  },
  SNAG: {
    badge: '밑걸림 대응',
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    title: '② 걸림이 심한 여밭·석축 (그럽 웜 변형)',
    terrain: '바닥 여밭, 시화방조제 2단 석축 턱, 암초 틈새, 테트라포드 주변',
    rig: '① 텍사스리그(오프셋훅 바늘 숨김) · ② 전자구멍찌 전유동 · ③ 1/8~3/16oz(3.5~5g) 저그램 카운팅',
    bait: '3인치 그럽 웜 (야간은 야광 컬러 우선)',
    action: '장애물 위 20~30cm를 카운팅으로 띄워 슬로우 리트리브 (바닥을 긁지 않는 것이 핵심)',
    tip: '정답을 하나로 고정하지 말고 그날 밑걸림 정도에 따라 3가지 변형 채비 중 하나를 선택하세요.',
  },
  STRONG_SHORT: {
    badge: '비상 전환 · 백업',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    title: '③ 강조류 · 탁수 · 숏바이트 (오징어 단일)',
    terrain: '사리 물때처럼 조류가 빠르고 물이 탁할 때, 수온 급락으로 웜을 뱉을 때',
    rig: '지그헤드 바늘에서 웜을 빼고 오징어 살만 단일 체결 (웜+오징어 콤비 금지)',
    bait: '폭 3~5mm로 얇고 길게 썬 오징어 살 띠 (물기 제거 후 끝부분만 1회 꿰기)',
    action: '45도 사각 캐스팅 후 느린 리프트 앤 폴 + 긴 정지(Stay)로 냄새·백색 실루엣 어필',
    tip: '두껍게 썰면 중소형 우럭이 한 번에 못 삼켜 헛챔질이 납니다. 콤비 체결은 액션을 망치므로 피하세요.',
  },
  HOLE: {
    badge: '수직 정지 공략',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    title: '④ 발밑 직벽 · 테트라포드 (오징어 구멍치기)',
    terrain: '테트라포드 틈새, 방파제 직벽 발밑 (캐스팅 탐색 불가 구간)',
    rig: '지그헤드 또는 바닥 고정 소형 우럭바늘',
    bait: '폭 3~5mm 얇고 긴 오징어 살 (질겨서 바늘 이탈이 적음)',
    action: '캐스팅 없이 수직 투입 후 바닥 밀착 정지 탐색 (후각 + 흰색 실루엣)',
    tip: '정지 상태에서도 냄새와 백색 실루엣이 유지되어 발밑 매복 우럭에게 가장 유리합니다.',
  },
};

export const RockfishBaitModal: React.FC<RockfishBaitModalProps> = ({ isOpen, onClose }) => {
  const [scenario, setScenario] = useState<RigScenario>('OPEN');

  if (!isOpen) return null;

  const activeScenario = SCENARIO_DATA[scenario];

  return createPortal(
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <article className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl text-slate-200 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* 상단 고정 헤더 */}
        <header className="flex justify-between items-center gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 bg-[#0F172A]">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white truncate">우럭 낚시와 미끼</h2>
            <p className="text-xs sm:text-[13px] text-slate-400 mt-0.5 truncate">
              늦가을·초겨울 연안 워킹 루어: 3인치 그럽 웜 vs 오징어 살 선택 기준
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

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 divide-y divide-slate-800/90 text-[15.5px] sm:text-[16px] leading-[1.75] tracking-[-0.01em]">
          {/* 0. 3줄 요약 & 핵심 결론 */}
          <section className="pb-6 space-y-3.5">
            <div className="p-4 border-l-[3.5px] border-sky-400 bg-[#1E293B] space-y-2">
              <div className="text-[13.5px] font-bold text-sky-300 tracking-wide">
                초보자용 3줄 요약
              </div>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-200 text-[15px] sm:text-[15.5px] marker:text-sky-400">
                <li>
                  <strong>미끼:</strong> 주력은 <strong className="text-sky-300">3인치 그럽 웜</strong>, 오징어 살은 <strong className="text-amber-300">비상 백업용</strong>입니다.
                </li>
                <li>
                  <strong>채비:</strong> 열린 바닥은 <strong className="text-sky-300">1/4oz(7g) 지그헤드</strong>, 걸림 구간은 <strong className="text-emerald-300">텍사스·전유동·저그램 카운팅</strong> 중 고릅니다.
                </li>
                <li>
                  <strong>시간·안전:</strong> 조금~3물 · 간조 전후 1시간 · 야간 공략 / 갯바위화·구명조끼·철수 알람 2개 필수(테트라포드 보행 금지).
                </li>
              </ul>
            </div>

            <p className="text-slate-300">
              선상 낚시는 무거운 봉돌을 수직으로 내려 조류에 맡기지만, <strong className="text-white">연안 워킹 루어</strong>는 내가 직접 던지고 바닥을 읽어야 하므로 <strong className="text-sky-300">기동성·밑걸림 대응·야간 추위 내구성</strong>이 뛰어난 그럽 웜이 기본 주력입니다.
            </p>
          </section>

          {/* 1. 늦가을 연안 우럭 생태와 워킹 루어 현실 + 교정된 수온/수심 차트 */}
          <section className="py-6 space-y-3.5">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              1. 늦가을·초겨울 연안 우럭 생태와 현실
            </h3>
            <p className="text-slate-300">
              수온이 내려가는 11월 말~12월 초에는 우럭 주력 어군이 깊은 어초·침선(30~80m)으로 빠집니다. 따라서 연안 워킹은 얕은 평지가 아니라 <strong className="text-white">수중 구조물에 붙은 잔류·접안 개체</strong>를 노려야 합니다.
            </p>
            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li>
                <strong className="text-slate-100">포인트 조건:</strong> 석축 브레이크 라인(예: 시화방조제 2단 석축 턱), 간출여 턱, 선착장, 제방, 방파제 직벽·테트라포드 틈새
              </li>
              <li>
                <strong className="text-slate-100">시간대 조건:</strong> 낮에는 은신처에 숨어 있다가 밤에 벽면·턱으로 사냥 나오는 <strong className="text-sky-300">야간(나이트게임) 및 일출·일몰 피딩 타임</strong> 집중
              </li>
              <li>
                <strong className="text-slate-100">현장 제약:</strong> 야간 바닷가의 강추위와 여밭·석축 지형의 밑걸림 스트레스가 조과를 좌우
              </li>
            </ul>

            {/* 교정된 시각화 1: 우럭 활성 수온 구간 & 계절별 공략 수심 SVG/HTML 차트 */}
            <div className="p-3.5 rounded-xl bg-[#1E293B] border border-slate-700/60 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-700/60 pb-2">
                <span className="text-xs font-bold text-slate-100">
                  우럭(조피볼락) 활성 수온 &amp; 계절별 공략 수심
                </span>
                <span className="text-[11px] text-sky-300 font-mono">10~18℃ 하강기</span>
              </div>

              {/* 수온 바 차트 */}
              <div className="space-y-2">
                <div className="text-[11.5px] font-semibold text-slate-300 flex justify-between">
                  <span>① 활성 수온 구간 (0~30℃)</span>
                  <span className="text-sky-400">← 늦가을·초겨울 수온 하강 (10~18℃)</span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                    <span className="text-slate-400 truncate">섭이 중단 (&lt;10℃)</span>
                    <div className="h-5 bg-slate-900/80 rounded relative overflow-hidden border border-slate-700/40">
                      <div className="h-full bg-slate-500/70 flex items-center px-2 text-[10px] font-bold text-white" style={{ width: '33.3%' }}>
                        10℃ 미만
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                    <span className="text-slate-300 truncate">기본 활성 (10~22℃)</span>
                    <div className="h-5 bg-slate-900/80 rounded relative overflow-hidden border border-slate-700/40">
                      <div
                        className="h-full bg-cyan-500/35 border border-cyan-400/70 rounded flex items-center justify-center text-[10px] font-bold text-cyan-200 absolute"
                        style={{ left: '33.3%', width: '40%' }}
                      >
                        10~22℃
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                    <span className="text-sky-300 font-semibold truncate">성장·섭이 최적</span>
                    <div className="h-5 bg-slate-900/80 rounded relative overflow-hidden border border-slate-700/40">
                      <div
                        className="h-full bg-sky-500 rounded flex items-center justify-center text-[10px] font-bold text-slate-950 absolute"
                        style={{ left: '50%', width: '16.7%' }}
                      >
                        15~20℃
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                    <span className="text-rose-300 truncate">고수온 스트레스</span>
                    <div className="h-5 bg-slate-900/80 rounded relative overflow-hidden border border-slate-700/40">
                      <div
                        className="h-full bg-rose-500/80 rounded flex items-center justify-center text-[10px] font-bold text-white absolute"
                        style={{ left: '76.7%', width: '23.3%' }}
                      >
                        23~30℃
                      </div>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-[110px_1fr] gap-2 text-[10px] text-slate-500 font-mono">
                  <span />
                  <div className="flex justify-between px-0.5">
                    <span>0℃</span><span>10℃</span><span>15℃</span><span>20℃</span><span>25℃</span><span>30℃</span>
                  </div>
                </div>
              </div>

              {/* 수심 바 차트 */}
              <div className="space-y-2 pt-2 border-t border-slate-700/50">
                <div className="text-[11.5px] font-semibold text-slate-300">
                  ② 계절별 주력 서식 수심 (0~90m)
                </div>
                <div className="space-y-1.5 text-[11px]">
                  <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                    <span className="text-slate-400 truncate">봄~여름 연안 암초</span>
                    <div className="h-5 bg-slate-900/80 rounded relative overflow-hidden border border-slate-700/40">
                      <div
                        className="h-full bg-slate-400/70 rounded flex items-center justify-center text-[10px] font-bold text-slate-950 absolute"
                        style={{ left: '5.5%', width: '11.1%' }}
                      >
                        5~15m
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                    <span className="text-sky-300 font-semibold truncate">가을~겨울 어초·침선</span>
                    <div className="h-5 bg-slate-900/80 rounded relative overflow-hidden border border-slate-700/40">
                      <div
                        className="h-full bg-sky-500 rounded flex items-center justify-center text-[10px] font-bold text-slate-950 absolute"
                        style={{ left: '33.3%', width: '55.5%' }}
                      >
                        30~80m (12월 제부·입파도 35m / 11월 외연도 70m)
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 2. 야간 유인 원리 및 미끼 물리적 차이 + 교정된 일러스트 */}
          <section className="py-6 space-y-3.5">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              2. 우럭 유인 원리와 두 미끼의 물리적 차이
            </h3>
            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li>
                <strong className="text-sky-300">그럽 웜 (측선 파동 + 야광 시각):</strong> 몸통 잔주름과 꼬리(컬 테일)의 물파장으로 우럭 옆줄(측선)을 직접 자극하고, 밤에는 야광(축광) 컬러에 UV 라이트를 비춰 잔여 시각까지 끌어당깁니다.
              </li>
              <li>
                <strong className="text-amber-300">오징어 살 (후각 + 백색 시인성):</strong> 아미노산·베타인 등 수용성 냄새로 후각을 자극하고, 물속에서 선명한 하얀 실루엣을 만듭니다.
              </li>
              <li>
                <strong className="text-slate-100">추위 속 상태 유지:</strong> 생·해동 오징어는 물러져 잡어에 약하고 교체가 잦으며, 염장·건조 오징어는 뻣뻣해 꼬리 액션이 죽고 바늘에 끼울 때 갈라지기 쉽습니다. 반면 <strong className="text-sky-300">그럽 웜은 얼지 않아</strong> 방한장갑을 낀 채로도 집중 탐색이 가능합니다.
              </li>
              <li>
                <strong className="text-slate-100">이물감과 숏바이트:</strong> 입질의 90% 이상은 웜이 가라앉는 폴링 중 <strong className="text-white">‘툭’</strong> 하고 들어옵니다. 즉각 채지 말고 한 박자 기다려 들어 올려야 하며, 웜을 물고 바로 뱉는 숏바이트가 반복될 때만 질긴 오징어 살이 유리합니다.
              </li>
            </ul>

            {/* 교정된 일러스트 2: 오징어 살(얇은 띠 단일 체결) vs 그럽 웜(지그헤드 일직선 체결) */}
            <div className="p-3 rounded-xl bg-[#1E293B] border border-slate-700/60 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-100">
                  바른 채비 체결 &amp; 우럭 감각 자극 비교 (오류 교정 일러스트)
                </span>
                <span className="text-[11px] text-emerald-300">지그헤드 일직선 · 오징어 끝부분 1회</span>
              </div>

              <svg
                viewBox="0 0 640 310"
                className="w-full h-auto rounded-lg bg-[#0B1120] border border-slate-800"
                role="img"
                aria-label="오징어 미끼와 지그헤드 그럽 웜의 정확한 체결과 우럭의 후각·시각·측선 자극 비교도"
              >
                {/* 중앙 구분선 */}
                <line x1="320" y1="10" x2="320" y2="198" stroke="#334155" strokeWidth="1.5" strokeDasharray="4 4" />

                {/* 수면 물결 */}
                <path d="M 10 28 Q 85 20 160 28 T 310 28" fill="none" stroke="#38BDF8" strokeOpacity="0.3" strokeWidth="1.5" />
                <path d="M 330 28 Q 405 20 480 28 T 630 28" fill="none" stroke="#38BDF8" strokeOpacity="0.3" strokeWidth="1.5" />

                {/* 왼쪽: 오징어 미끼 */}
                <text x="160" y="20" textAnchor="middle" fill="#FCD34D" fontSize="13" fontWeight="700">
                  오징어 살 (비상 백업 · 단일 체결)
                </text>

                {/* 냄새 확산 구름 */}
                <ellipse cx="170" cy="108" rx="74" ry="34" fill="#F59E0B" fillOpacity="0.14" />
                <ellipse cx="195" cy="122" rx="46" ry="22" fill="#F59E0B" fillOpacity="0.18" />

                {/* 원줄 + 지그헤드 */}
                <line x1="65" y1="30" x2="108" y2="76" stroke="#94A3B8" strokeWidth="1.4" />
                <circle cx="114" cy="82" r="8" fill="#94A3B8" stroke="#E2E8F0" strokeWidth="1.2" />
                {/* 지그헤드 바늘 */}
                <path d="M 121 84 L 154 96 Q 168 101 164 86 L 158 78" fill="none" stroke="#CBD5E1" strokeWidth="2.2" strokeLinecap="round" />
                {/* 폭 3~5mm 얇고 긴 오징어 띠 (끝부분만 1회 살짝 꿴 형태) */}
                <path
                  d="M 125 89 L 238 122 L 234 134 L 122 100 Z"
                  fill="#F8FAFC"
                  stroke="#CBD5E1"
                  strokeWidth="1.2"
                />
                <text x="200" y="68" fill="#FCD34D" fontSize="11" fontWeight="600">후각·미각 자극</text>
                <text x="200" y="82" fill="#CBD5E1" fontSize="10">(아미노산·베타인 확산)</text>
                <text x="48" y="138" fill="#E2E8F0" fontSize="10.5" fontWeight="600">폭 3~5mm 얇은 띠</text>
                <text x="48" y="151" fill="#94A3B8" fontSize="9.5">끝부분만 1회 꿰기</text>

                {/* 왼쪽 하단 인셋: 염장·건조 vs 해동 주의 */}
                <rect x="14" y="162" width="136" height="42" rx="6" fill="#1E293B" stroke="#475569" strokeWidth="1" />
                <text x="82" y="178" textAnchor="middle" fill="#FDA4AF" fontSize="10" fontWeight="700">
                  염장·건조 시 뻣뻣해짐
                </text>
                <text x="82" y="194" textAnchor="middle" fill="#94A3B8" fontSize="9.5">
                  바늘 꿸 때 갈라짐 주의
                </text>

                {/* 오른쪽: 3인치 그럽 웜 + 지그헤드 (정확한 일직선 체결) */}
                <text x="480" y="20" textAnchor="middle" fill="#7DD3FC" fontSize="13" fontWeight="700">
                  3인치 그럽 웜 + 지그헤드 (주력)
                </text>

                {/* 원줄 + 1/4oz 지그헤드 납 머리 */}
                <line x1="352" y1="30" x2="392" y2="76" stroke="#94A3B8" strokeWidth="1.4" />
                <circle cx="398" cy="82" r="9.5" fill="#94A3B8" stroke="#F8FAFC" strokeWidth="1.3" />
                <text x="372" y="68" textAnchor="end" fill="#CBD5E1" fontSize="10">1/4oz</text>
                <text x="372" y="80" textAnchor="end" fill="#94A3B8" fontSize="9.5">지그헤드</text>

                {/* 지그헤드 내부 바늘축 + 등 위로 나온 바늘끝 */}
                <path d="M 407 82 L 456 82 Q 470 82 470 67 L 465 62" fill="none" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />

                {/* 그럽 웜 몸통 (지그헤드 뒤로 일직선!) */}
                <rect x="408" y="74" width="92" height="17" rx="8" fill="#38BDF8" fillOpacity="0.82" stroke="#BAE6FD" strokeWidth="1.2" />
                {/* 웜 몸통 잔주름 (Ribs) */}
                <path d="M 422 74 V 91 M 432 74 V 91 M 442 74 V 91 M 452 74 V 91 M 462 74 V 91 M 472 74 V 91 M 482 74 V 91" stroke="#0284C7" strokeWidth="1.3" />
                {/* 컬 테일 (Curly Tail) */}
                <path
                  d="M 500 82 C 522 82, 538 64, 554 74 C 568 82, 562 104, 542 100 C 528 97, 534 84, 544 88"
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="6"
                  strokeLinecap="round"
                />

                {/* 꼬리 파동 링 */}
                <circle cx="552" cy="86" r="24" fill="none" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="3 3" />
                <circle cx="552" cy="86" r="36" fill="none" stroke="#38BDF8" strokeOpacity="0.28" strokeWidth="1.2" strokeDasharray="4 4" />
                <circle cx="552" cy="86" r="48" fill="none" stroke="#38BDF8" strokeOpacity="0.15" strokeWidth="1" />

                <text x="456" y="114" textAnchor="middle" fill="#6EE7B7" fontSize="10.5" fontWeight="600">
                  몸통 일직선 체결 (라인 꼬임 방지)
                </text>
                <text x="552" y="146" textAnchor="middle" fill="#7DD3FC" fontSize="10.5" fontWeight="600">
                  측선 자극 (잔주름·꼬리 파동)
                </text>
                <text x="552" y="160" textAnchor="middle" fill="#94A3B8" fontSize="9.5">
                  + 야간 UV 축광 시각 어필
                </text>

                {/* 하단 중앙: 우럭 (매복형 포식자) */}
                <ellipse cx="320" cy="248" rx="140" ry="52" fill="#0F172A" stroke="#334155" strokeWidth="1.2" />
                {/* 우럭 실루엣 */}
                <path
                  d="M 245 250 C 260 228, 305 218, 345 224 L 385 216 L 378 232 L 408 236 L 395 252 L 408 266 L 374 264 L 340 274 C 295 278, 258 268, 245 250 Z"
                  fill="#475569"
                  stroke="#94A3B8"
                  strokeWidth="1.4"
                />
                {/* 우럭 눈 & 측선 */}
                <circle cx="268" cy="243" r="5.5" fill="#F8FAFC" />
                <circle cx="267" cy="243" r="2.8" fill="#0F172A" />
                <path d="M 282 246 Q 325 236 375 248" fill="none" stroke="#38BDF8" strokeWidth="2.2" strokeDasharray="3 2" />

                {/* 감각 화살표 연결 */}
                <line x1="215" y1="138" x2="248" y2="234" stroke="#F59E0B" strokeWidth="1.6" strokeDasharray="3 2" />
                <text x="208" y="216" fill="#FCD34D" fontSize="10.5" fontWeight="700">후각</text>

                <line x1="425" y1="100" x2="275" y2="236" stroke="#CBD5E1" strokeWidth="1.2" strokeDasharray="3 2" />
                <text x="292" y="206" fill="#E2E8F0" fontSize="10.5" fontWeight="700">시각</text>

                <line x1="515" y1="138" x2="345" y2="238" stroke="#38BDF8" strokeWidth="1.6" strokeDasharray="3 2" />
                <text x="415" y="212" fill="#7DD3FC" fontSize="10.5" fontWeight="700">측선(옆줄)</text>

                <text x="320" y="293" textAnchor="middle" fill="#F8FAFC" fontSize="11.5" fontWeight="700">
                  우럭 (구조물 틈새 매복형 포식자)
                </text>
              </svg>
            </div>
          </section>

          {/* 3. 선상 vs 연안 역전 & 오징어 살 투입 3대 조건 + 컬러 공식 */}
          <section className="py-6 space-y-3.5">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              3. 선상과 정반대인 연안 기준 &amp; 오징어 살 투입 3가지 조건
            </h3>
            <ul className="list-disc pl-5 space-y-2 text-slate-300 marker:text-sky-400">
              <li>
                <strong className="text-slate-100">조류 유불리 역전:</strong> 선상은 조류가 약하면 웜 파동이 죽지만, 연안 워킹은 7g(1/4oz) 지그헤드로 직접 액션을 주므로 <strong className="text-sky-300">조류가 완만한 조금~3물 · 간조 전후 1시간</strong>이 그럽 웜의 절대 골든타임입니다.
              </li>
              <li>
                <strong className="text-slate-100">잡어 성화 &amp; 웜 사이즈:</strong> 야간 연안의 망상어·복어·게·노래미가 오징어를 먼저 뜯어먹습니다. 웜은 선상용 5인치 대신 <strong className="text-white">3인치 기본</strong>(큰 씨알 선별 시 4인치)을 쓰세요.
              </li>
              <li>
                <strong className="text-slate-100">연안 워킹 전용 컬러 공식:</strong>
                <ul className="list-circle pl-5 mt-1.5 space-y-1 text-[14.5px] sm:text-[15px] text-slate-300">
                  <li><strong>야간 1순위:</strong> 야광(글로우, UV 라이트 주기적 축광) → 반응 없으면 펄 화이트·워터멜론</li>
                  <li><strong>전천후 만능:</strong> 화이트·핑크 (맑은 물·탁한 물 공통 기본 해결사)</li>
                  <li><strong>주간·물색 대응:</strong> 맑은 물은 투명·내추럴(은색·갈색), 탁한 물은 차트레즈(형광 노랑)·다크(검정·짙은 워터멜론), 일출·일몰 피딩은 골드·레드골드</li>
                </ul>
              </li>
            </ul>

            {/* 교정된 시각화 3: 오징어 살은 이 3가지에서만 (선명한 3단 카드) */}
            <div className="p-3.5 rounded-xl bg-[#1E293B] border border-amber-500/30 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-300">
                  오징어 살은 딱 이 3가지 예외 상황에서만 투입!
                </span>
                <span className="text-[11px] text-slate-400">
                  나머지는 3인치 그럽 웜 + 바닥에 맞는 채비
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="p-2.5 rounded-lg bg-[#0F172A] border border-slate-700/70 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 text-[11px] font-bold flex items-center justify-center shrink-0">1</span>
                    <span className="text-xs font-bold text-white">강조류 · 탁수</span>
                  </div>
                  <p className="text-[11.5px] text-slate-300 leading-snug">
                    지그헤드가 떠서 바닥 착지와 액션이 흐트러질 때
                  </p>
                  <span className="inline-block px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                    사리 물때 · 탁한 물색
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0F172A] border border-slate-700/70 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 text-[11px] font-bold flex items-center justify-center shrink-0">2</span>
                    <span className="text-xs font-bold text-white">숏바이트 반복</span>
                  </div>
                  <p className="text-[11.5px] text-slate-300 leading-snug">
                    웜을 건드리기만 하고 바로 뱉어 후킹이 안 될 때
                  </p>
                  <span className="inline-block px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                    수온 급락 · 극저활성
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0F172A] border border-slate-700/70 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 text-[11px] font-bold flex items-center justify-center shrink-0">3</span>
                    <span className="text-xs font-bold text-white">발밑 구멍치기</span>
                  </div>
                  <p className="text-[11.5px] text-slate-300 leading-snug">
                    직벽·테트라포드 틈새를 수직 정지 액션으로 노릴 때
                  </p>
                  <span className="inline-block px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                    캐스팅 없이 수직 투입
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 4. 실전 채비·액션·전환 공식 (인터랙티브 선택기 + 액션 SVG) */}
          <section className="py-6 space-y-3.5">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              4. 한국 연안 워킹 실전 채비 · 액션 선택기
            </h3>
            <p className="text-[14px] sm:text-[14.5px] text-slate-400">
              공용 태클(8.0~8.6ft ML 로드, 3000번 릴, PE 0.8호 8합사, 카본 쇼크리더 3.0~3.5호 40~60cm 직결 필수) 기준 — 현장 상황을 눌러보세요.
            </p>

            {/* 인터랙티브 상황 버튼 */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'OPEN', label: '① 열린 바닥' },
                  { id: 'SNAG', label: '② 걸림 구간' },
                  { id: 'STRONG_SHORT', label: '③ 강조류·숏바이트' },
                  { id: 'HOLE', label: '④ 발밑 구멍치기' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScenario(item.id)}
                  className={`px-2.5 py-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
                    scenario === item.id
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400'
                      : 'bg-slate-800/70 text-slate-400 border-slate-700/60 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* 선택된 상황 상세 카드 */}
            <div className="p-4 rounded-xl bg-[#1E293B] border border-slate-700/60 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-[15.5px] font-bold text-white">{activeScenario.title}</h4>
                <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${activeScenario.badgeColor}`}>
                  {activeScenario.badge}
                </span>
              </div>
              <ul className="list-disc pl-5 space-y-1.5 text-[14.5px] sm:text-[15px] text-slate-300 marker:text-sky-400">
                <li><strong className="text-white">주 공략 지형:</strong> {activeScenario.terrain}</li>
                <li><strong className="text-white">채비 구성:</strong> {activeScenario.rig}</li>
                <li><strong className="text-white">권장 미끼:</strong> {activeScenario.bait}</li>
                <li><strong className="text-white">핵심 액션:</strong> {activeScenario.action}</li>
              </ul>
              <div className="px-3.5 py-2.5 border-l-[3.5px] border-sky-400 bg-slate-900/70 text-[13.5px] sm:text-[14px] text-sky-200">
                💡 {activeScenario.tip}
              </div>
            </div>

            {/* 텐션 폴링 & 리프트 앤 폴 미니 SVG */}
            <div className="p-3 rounded-xl bg-[#1E293B] border border-slate-700/60 space-y-1.5">
              <div className="text-xs font-bold text-slate-100">
                밑걸림 줄이는 핵심 액션: 텐션 폴링 + 리프트 앤 폴
              </div>
              <svg viewBox="0 0 600 130" className="w-full h-auto rounded bg-[#0B1120] border border-slate-800">
                {/* 석축 바닥 */}
                <path d="M 0 112 L 80 105 L 140 115 L 220 96 L 270 112 L 350 94 L 410 112 L 500 102 L 600 114 L 600 130 L 0 130 Z" fill="#334155" />
                {/* 낚시인 & 로드 */}
                <line x1="35" y1="45" x2="95" y2="20" stroke="#E2E8F0" strokeWidth="2.5" strokeLinecap="round" />
                <text x="30" y="65" fill="#94A3B8" fontSize="10">석축/제방</text>

                {/* 프리 폴링 (X) */}
                <path d="M 480 28 Q 490 75 486 108" fill="none" stroke="#FB7185" strokeWidth="1.5" strokeDasharray="3 3" />
                <circle cx="486" cy="108" r="4" fill="#FB7185" />
                <text x="496" y="62" fill="#FDA4AF" fontSize="10" fontWeight="700">✕ 프리 폴링</text>
                <text x="496" y="75" fill="#94A3B8" fontSize="9.5">줄 풀면 틈새 박힘</text>

                {/* 텐션 폴링 + 리프트 앤 폴 (O) */}
                <path
                  d="M 95 20 Q 260 40 385 95"
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="1.5"
                />
                <path
                  d="M 385 95 L 340 62 L 295 92 L 245 58 L 200 88"
                  fill="none"
                  stroke="#34D399"
                  strokeWidth="2"
                />
                <circle cx="385" cy="95" r="3.5" fill="#38BDF8" />
                <circle cx="295" cy="92" r="3.5" fill="#34D399" />
                <text x="260" y="34" fill="#7DD3FC" fontSize="10" fontWeight="700">○ 텐션 폴링 (줄 팽팽히 착저 ‘톡’)</text>
                <text x="235" y="52" fill="#6EE7B7" fontSize="10" fontWeight="700">30cm 들고 2초 정지 (입질 90% 구간)</text>
              </svg>
            </div>

            <ul className="list-disc pl-5 space-y-2 text-[15px] sm:text-[15.5px] text-slate-300 marker:text-sky-400">
              <li>
                <strong className="text-slate-100">석축·간출여 각도:</strong> 정면 원투보다 <strong className="text-white">45도 사각 캐스팅</strong>으로 수중 2단 턱 경계(15~20m 앞)를 비스듬히 긁고, 간출여는 물살이 죽는 <strong className="text-sky-300">조경지대 뒤편</strong>을 노리세요.
              </li>
              <li>
                <strong className="text-slate-100">일직선 체결:</strong> 웜을 중심선 따라 일직선으로 꿰어야 회전·라인 꼬임을 막습니다.
              </li>
            </ul>
          </section>

          {/* 5. 비용·편의성 & 현장 의사결정 3단계 & 안전 수칙 */}
          <section className="pt-6 space-y-3.5">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              5. 비용 비교 · 현장 의사결정 3단계 · 필수 안전 수칙
            </h3>

            {/* 비용·편의성 비교 테이블 (초보 루어낚시 가이드 오픈 헤어라인 스타일) */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[14px] border-collapse">
                <thead className="bg-[#1E293B] text-slate-300 border-t-2 border-slate-200 border-b border-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold text-[13px] text-slate-400">비교 항목</th>
                    <th className="px-3 py-2.5 font-semibold text-[13px] text-sky-300">그럽 웜 (주력)</th>
                    <th className="px-3 py-2.5 font-semibold text-[13px] text-amber-300">오징어 살 (백업)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700/70 text-slate-300">
                  <tr>
                    <td className="px-3 py-2.5 font-semibold text-white">구매 비용</td>
                    <td className="px-3 py-2.5">일반 웜 1봉 3,000~4,000원 (1봉+여분 1봉 6~8천원)</td>
                    <td className="px-3 py-2.5">낚시점 1팩 약 5,000원 (생물 염장 시 절감)</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 font-semibold text-white">휴대·보관</td>
                    <td className="px-3 py-2.5">냉장·염장 불필요, 남은 웜 재활용</td>
                    <td className="px-3 py-2.5">소금 염장·물기 제거·밀폐 용기 필요</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 font-semibold text-white">야간 추위</td>
                    <td className="px-3 py-2.5">얼지 않음, 방한장갑 착용 운용 편리</td>
                    <td className="px-3 py-2.5">잡어 공격·질감 변화로 잦은 교체 번거로움</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* 현장 의사결정 3단계 */}
            <div className="p-4 border-l-[3.5px] border-emerald-400 bg-[#1E293B] space-y-2">
              <div className="text-[14px] font-bold text-emerald-300">
                현장 의사결정 3단계 (지형 → 채비·무게 → 미끼)
              </div>
              <ol className="list-decimal pl-5 space-y-1.5 text-[14.5px] sm:text-[15px] text-slate-300 marker:text-emerald-400 marker:font-bold">
                <li>
                  <strong className="text-white">지형·물때 판별:</strong> 조금~3물(유속 0.5~1노트 이하), 간조 전후 1시간 우선. ‘열린 바닥’ vs ‘걸림 구간’ 구분.
                </li>
                <li>
                  <strong className="text-white">채비·무게 선택:</strong> 열린 바닥은 1/4oz 지그헤드, 걸림 구간은 텍사스리그 · 전자구멍찌 전유동 · 저그램 카운팅(바닥 위 20~30cm).
                </li>
                <li>
                  <strong className="text-white">미끼 전환:</strong> ① 강조류·탁수 ② 숏바이트 ③ 발밑 구멍치기 3가지에서만 얇게 썬(3~5mm) 오징어 살로 단일 교체.
                </li>
              </ol>
            </div>

            {/* 안전 & 자원 보호 수칙 */}
            <div className="p-4 border-l-[3.5px] border-rose-400 bg-rose-500/10 space-y-2">
              <div className="text-[14px] font-bold text-rose-300">
                야간 연안 안전 &amp; 수산자원 보호 수칙
              </div>
              <ul className="list-disc pl-5 space-y-1.5 text-[14.5px] sm:text-[15px] text-slate-300 marker:text-rose-400">
                <li>
                  <strong className="text-white">출입·안전:</strong> 낚시금지구역 확인, <strong className="text-rose-300">테트라포드 위 보행 금지</strong>, 끊어진 채비 회수.
                </li>
                <li>
                  <strong className="text-white">필수 장비:</strong> 스파이크 펠트화(갯바위화), 구명조끼, 캡라이트 2개(예비 포함), 노컷 5핑거 방한장갑, 간출여 들물 퇴로 <strong className="text-rose-300">철수 알람 2개</strong>.
                </li>
                <li>
                  <strong className="text-white">자원 보호:</strong> 포획 금지체장 <strong className="text-rose-300">전장 23cm 이하 즉시 방생</strong> (이 시기 큰 암컷은 교미 후 봄 출산을 앞두고 있어 25cm 이상 암컷도 방생 권장).
                </li>
              </ul>
            </div>
          </section>
        </div>
      </article>
    </div>,
    document.body
  );
};
