import React from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  Square,
  Share2,
  RotateCcw,
  X,
} from 'lucide-react';

interface ChecklistItem {
  id: string;
  category: 'SAFETY' | 'TACKLE' | 'COMFORT';
  text: string;
  detail: string;
  essential?: boolean;
}

const DEFAULT_CHECKLIST: ChecklistItem[] = [
  {
    id: 'safe-1',
    category: 'SAFETY',
    text: '구명조끼 (라이프자켓)',
    detail: '팽창식 가스 실린더 및 호루라기/스트랩 체결 점검',
    essential: true,
  },
  {
    id: 'safe-2',
    category: 'SAFETY',
    text: '갯바위 펠트/스파이크 슈즈',
    detail: '테트라포드 및 미끄러운 갯바위 실족/낙상 원천 방지',
    essential: true,
  },
  {
    id: 'safe-3',
    category: 'SAFETY',
    text: '방수 헤드랜턴 & 보조 배터리',
    detail: '야간 출조 및 해창/일몰 전후 시야 확보, C타입 충전선',
    essential: true,
  },
  {
    id: 'safe-4',
    category: 'SAFETY',
    text: '핀온릴 라인커터 & 포셉(바늘빼기)',
    detail: '밑걸림 시 빠른 합사 커팅 및 고기 입술 바늘 안전 제거',
    essential: false,
  },
  {
    id: 'tackle-1',
    category: 'TACKLE',
    text: '낚싯대(로드) & 릴',
    detail: '가이드 크랙 점검, 드랙 노브 팽팽함 세팅 확인',
    essential: true,
  },
  {
    id: 'tackle-2',
    category: 'TACKLE',
    text: '쇼크리더 & 합사 원줄',
    detail: '여밭 쓸림 대비 카본 2.5~3.5호 여분 스풀 준비',
    essential: true,
  },
  {
    id: 'tackle-3',
    category: 'TACKLE',
    text: '루어/웜/에기 & 지그헤드·봉돌',
    detail: '조류 세기별 1/4, 3/8, 1/2oz 봉돌 및 대상어 맞춤 미끼',
    essential: true,
  },
  {
    id: 'tackle-4',
    category: 'TACKLE',
    text: '두레박 & 피시그립 & 삐꾸통',
    detail: '손 씻기 및 바닷물 취수, 안전한 물고기 제압',
    essential: false,
  },
  {
    id: 'comf-1',
    category: 'COMFORT',
    text: '아이스박스(쿨러) & 각얼음',
    detail: '잡은 고기 선도 유지 및 시원한 음료 보관',
    essential: true,
  },
  {
    id: 'comf-2',
    category: 'COMFORT',
    text: '종량제 쓰레기 봉투 (LNT 문화)',
    detail: '사용한 채비줄, 미끼 통 등 머문 자리 청소하기',
    essential: true,
  },
  {
    id: 'comf-3',
    category: 'COMFORT',
    text: '편광 선글라스 & 선크림',
    detail: '수면 반사광 차단(수중 여/베이트피시 관측) 및 자외선 보호',
    essential: false,
  },
  {
    id: 'comf-4',
    category: 'COMFORT',
    text: '모기·진드기 기피제 & 방수 장갑',
    detail: '갯바위 해충 방지 및 손 베임 보호',
    essential: false,
  },
];

interface ChecklistModalProps {
  isOpen: boolean;
  onClose: () => void;
  spotName?: string;
  mulText?: string;
}

export const ChecklistModal: React.FC<ChecklistModalProps> = ({
  isOpen,
  onClose,
  spotName,
  mulText,
}) => {
  const [checkedIds, setCheckedIds] = React.useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('exfish_checklist_checked');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  React.useEffect(() => {
    try {
      localStorage.setItem('exfish_checklist_checked', JSON.stringify(checkedIds));
    } catch {}
  }, [checkedIds]);

  if (!isOpen) return null;

  const toggleItem = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const resetChecklist = () => {
    if (confirm('체크리스트 선택을 모두 초기화하시겠습니까?')) {
      setCheckedIds([]);
    }
  };

  const progress = Math.round((checkedIds.length / DEFAULT_CHECKLIST.length) * 100);

  const shareChecklist = () => {
    const title = `🎣 [ExFish 출조 준비 점검] ${spotName ? `(${spotName}${mulText ? ` / ${mulText}` : ''})` : ''}`;
    const listText = DEFAULT_CHECKLIST.map((item) => {
      const mark = checkedIds.includes(item.id) ? '✅' : '⬜';
      return `${mark} ${item.text}${item.essential ? ' [필수]' : ''}`;
    }).join('\n');

    const fullText = `${title}\n준비율: ${checkedIds.length}/${DEFAULT_CHECKLIST.length} (${progress}%)\n\n${listText}`;

    if (navigator.share) {
      navigator.share({ title: 'ExFish 출조 체크리스트', text: fullText }).catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(fullText);
      alert('출조 체크리스트가 클립보드에 복사되었습니다!');
    }
  };

  const categories = [
    { key: 'SAFETY', title: '1. 안전 & 방재 장비 (최우선)' },
    { key: 'TACKLE', title: '2. 로드 · 릴 & 채비 점검' },
    { key: 'COMFORT', title: '3. 편의 · 선도 유지 & 에티켓' },
  ] as const;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <div className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl text-slate-100 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        {/* 상단 헤더 */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#0F172A] border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white truncate">낚시 전 체크 리스트</h2>
            <p className="text-xs sm:text-[13px] text-slate-400 mt-0.5 truncate">
              {spotName ? `${spotName} 출조 준비 (${mulText || ''})` : '현장 출발 전 안전·채비 필수 점검'} · {checkedIds.length}/{DEFAULT_CHECKLIST.length} ({progress}%)
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={shareChecklist}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs flex items-center gap-1 transition cursor-pointer"
              title="체크리스트 공유/복사"
            >
              <Share2 size={13} /> 공유
            </button>
            <button
              type="button"
              onClick={resetChecklist}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition cursor-pointer"
              title="초기화"
            >
              <RotateCcw size={14} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 text-xs font-semibold transition cursor-pointer shrink-0 flex items-center gap-1"
              aria-label="닫기"
            >
              <X size={14} />
              <span>닫기</span>
            </button>
          </div>
        </div>

        {/* 진행률 바 */}
        <div className="w-full h-1 bg-slate-800 shrink-0">
          <div
            className="h-full bg-emerald-400 transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* 단일 문서형 불렛 리스트 본문 (카드 뷰 제거) */}
        <div className="px-4 sm:px-5 py-4 overflow-y-auto divide-y divide-slate-800/80 text-[14px] leading-relaxed">
          {categories.map((cat, idx) => {
            const items = DEFAULT_CHECKLIST.filter((i) => i.category === cat.key);
            return (
              <section key={cat.key} className={idx === 0 ? 'pb-4' : 'py-4'}>
                <h3 className="text-[15px] font-bold text-sky-300 mb-2.5">{cat.title}</h3>
                <ul className="space-y-2.5">
                  {items.map((item) => {
                    const isChecked = checkedIds.includes(item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => toggleItem(item.id)}
                          className="w-full text-left flex items-start gap-2.5 py-1 group cursor-pointer"
                        >
                          <span className="mt-0.5 shrink-0">
                            {isChecked ? (
                              <CheckSquare size={18} className="text-emerald-400" />
                            ) : (
                              <Square size={18} className="text-slate-500 group-hover:text-slate-300" />
                            )}
                          </span>
                          <span className="flex-1 min-w-0">
                            <span className="flex items-center gap-1.5 flex-wrap">
                              <span className={`font-semibold ${isChecked ? 'line-through text-slate-500' : 'text-slate-100'}`}>
                                {item.text}
                              </span>
                              {item.essential && (
                                <span className="text-[11px] font-bold text-rose-400">
                                  [필수]
                                </span>
                              )}
                            </span>
                            <span className={`block text-[13px] mt-0.5 ${isChecked ? 'text-slate-600' : 'text-slate-400'}`}>
                              • {item.detail}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>

        {/* 하단 확인 버튼 */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-800 bg-[#0F172A] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition cursor-pointer"
          >
            점검 완료 ({progress}%)
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
