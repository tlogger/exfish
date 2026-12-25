import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { getCachedAppConfig } from '../core/config/appConfigStore';

interface BiteScoreHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * 낚시지수 기준 안내 모달
 * [중요 유지보수 규칙]
 * src/utils/biteScore.ts 또는 src/utils/fishingCondition.ts 의 가중치·점수 산출·감점·캡 로직이 변경되면
 * 반드시 이 문서(BiteScoreHelpModal.tsx)도 함께 업데이트해야 합니다.
 */
export const BiteScoreHelpModal: React.FC<BiteScoreHelpModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const uiLocale = getCachedAppConfig().uiLocale ?? 'ko';

  if (uiLocale !== 'ko') {
    const isJa = uiLocale === 'ja';
    return createPortal(
      <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
        <article className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl text-slate-200 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
          <header className="flex justify-between items-center gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 bg-[#0F172A]">
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-white truncate">
                {isJa ? '釣行指数・スコア基準' : 'Fishing Score Formula'}
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-400 mt-0.5 truncate">
                {isJa
                  ? '魚種別活性 → 総合釣果指数 → 環境スコア → 最終釣行指数 (ボトムアップ算出)'
                  : 'Species Bite → Composite Bite → Environment Score → Final Condition Score (Bottom-Up)'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 text-xs font-semibold transition cursor-pointer shrink-0 flex items-center gap-1"
              aria-label={isJa ? '閉じる' : 'Close'}
            >
              <X size={14} />
              <span>{isJa ? '閉じる' : 'Close'}</span>
            </button>
          </header>

          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 divide-y divide-slate-800/90 text-[15px] leading-[1.75]">
            <section className="pb-5 space-y-2">
              <h3 className="text-[15.5px] font-bold text-emerald-300">
                {isJa ? '1. 魚種別活性指数 (0~100点 · 魚の生態視点)' : 'Step 1 · Per-Species Bite Score (0–100, Fish Ecology)'}
              </h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-emerald-400">
                <li><strong className="text-slate-100">{isJa ? '適水温 (30% + 代謝ゲート)' : 'Water Temp (30% + Metabolic Gate)'}</strong>: {isJa ? '変温動物である魚の活性を最も左右します。適水温を外れると他項目にも活性係数が掛かり、生存限界外は25点以下に制限されます。' : 'Water temperature directly drives fish metabolism. Outside optimal range, a metabolic multiplier scales down other factors; outside survival bounds caps total at 25.'}</li>
                <li><strong className="text-slate-100">{isJa ? '時間帯・マズメ (25%)' : 'Time Window & Golden Hours (25%)'}</strong>: {isJa ? '朝夕マズメおよび昼行性・夜行性プロフィールを反映します。' : 'Captures dawn/dusk feeding spikes plus diurnal/nocturnal species profiles.'}</li>
                <li><strong className="text-slate-100">{isJa ? '潮流速度・潮位フェーズ (25%)' : 'Current Speed & Tide Phase (25%)'}</strong>: {isJa ? '対象魚が好む流速帯と上げ潮・下げ潮の一致度を評価します。' : 'Matches current velocity and incoming/outgoing tide phase to species preference.'}</li>
                <li><strong className="text-slate-100">{isJa ? '地形・旬シーズン (20%)' : 'Habitat & Peak Season (20%)'}</strong>: {isJa ? 'ポイント地形と生息底質・旬の一致度を採点します。' : 'Evaluates spot terrain, bottom habitat, and seasonal peak alignment.'}</li>
              </ul>
            </section>

            <section className="py-5 space-y-2">
              <h3 className="text-[15.5px] font-bold text-emerald-300">
                {isJa ? '2. 総合釣果指数 (0~100点)' : 'Step 2 · Composite Bite Score (0–100)'}
              </h3>
              <p className="text-slate-300">
                {isJa
                  ? '3種以上のポイントでは、非活性(30点未満)の魚種が活性魚種の評価を下げないよう、活性魚種の上位最大3種の平均を使用します。'
                  : 'At spots with 3+ species, we average the top 3 active species (score ≥ 30) so dormant/off-season fish do not drag down currently biting targets.'}
              </p>
            </section>

            <section className="py-5 space-y-2">
              <h3 className="text-[15.5px] font-bold text-sky-300">
                {isJa ? '3. 釣行環境スコア (0~100点 · アングラーの物理・安全視点)' : 'Step 3 · Environment Score (0–100, Angler Physics & Safety)'}
              </h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-sky-400">
                <li><strong className="text-slate-100">{isJa ? '風・キャスト適性 (45%)' : 'Wind & Castability (45%)'}</strong>: {isJa ? '向かい風・横風が強いほど飛距離とライン管理が悪化するため最大配点。' : 'Headwinds and crosswinds rapidly degrade casting distance and line control.'}</li>
                <li><strong className="text-slate-100">{isJa ? '波高・うねり (35%)' : 'Wave & Swell Energy (35%)'}</strong>: {isJa ? '足元の安全性と仕掛けの安定度を評価します。' : 'Measures shoreline safety and rig stability under swell.'}</li>
                <li><strong className="text-slate-100">{isJa ? '潮流安定度 (20%)' : 'Current Manageability (20%)'}</strong>: {isJa ? '0.35 m/s以下で底取り良好、急流になるほど減点。' : 'Optimal ≤ 0.35 m/s; faster flows penalize bottom-holding control.'}</li>
                <li><strong className="text-amber-300">{isJa ? '危険下限オーバーライド (上限35点)' : 'Hazard Floor Override (Cap ≤ 35)'}</strong>: {isJa ? '雷雨・高波(1.5m+)・強風(10m/s+)等の危険時は環境スコアを35点以下に制限します。' : 'Thunderstorms, 1.5m+ waves, or 10m/s+ winds cap the environment score at 35.'}</li>
              </ul>
            </section>

            <section className="pt-5 space-y-2">
              <h3 className="text-[15.5px] font-bold text-amber-300">
                {isJa ? '4. 最終釣行指数 & 二重評価の理由' : 'Step 4 · Final Condition Score & Why Factors Appear Twice'}
              </h3>
              <p className="text-slate-300">
                <span className="font-mono text-emerald-300">Condition = 0.5 × Env + 0.5 × Bite</span>{' '}
                {isJa
                  ? '(環境スコア50未満の悪天候時はSmoothstep上限キャップを適用)。強い潮流は青物には好条件(活性↑)でも仕掛けの底取りには難条件(環境↓)となるため、魚の生態と人間の物理条件を意図的に分離評価しています。'
                  : '(with a smoothstep safety cap when Env < 50). Strong current boosts pelagic feeding (Bite ↑) while making rig control harder (Env ↓), so separating fish ecology from angler physics prevents misleading scores.'}
              </p>
            </section>
          </div>
        </article>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <article className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl text-slate-200 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* 헤더 */}
        <header className="flex justify-between items-center gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 bg-[#0F172A]">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white truncate">낚시 지수 기준</h2>
            <p className="text-xs sm:text-[13px] text-slate-400 mt-0.5 truncate">
              어종별 입질 점수 → 종합 입질 점수 → 환경 점수 → 최종 낚시 여건 점수 (Bottom-Up 산출 체계)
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
          {/* 1단계: 어종별 입질 점수 */}
          <section className="pb-5 space-y-2">
            <h3 className="text-[15.5px] font-bold text-emerald-300">
              1단계 · 어종별 입질 점수 (0~100점, 물고기 생태 관점)
            </h3>
            <p className="text-slate-300">
              가장 먼저 포인트에 서식하는 <strong className="text-slate-100">개별 어종마다</strong> 지금 바다 환경이 먹이 활동에 얼마나 알맞은지 100점 만점으로 채점합니다.
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-emerald-400">
              <li>
                <strong className="text-slate-100">어종별 활성 수온 (최대 30점 · 비중 30% + 대사량 게이트)</strong>: 어류는 변온동물이라 수온이 대사량과 먹이 욕구를 가장 직접적으로 결정합니다. 저서 어종은 수심·계절별 저층 수온 보정을 적용하며, 최적 수온 구간을 벗어나면 선형 감점과 함께 비수온 항목(시간대·조류·지형·제철)에도 활성 비율을 곱해 수온 부적합 시 고득점이 나오지 않도록 제한합니다. 생존 한계 초과 시 총점을 25점 이하로 제한합니다.
              </li>
              <li>
                <strong className="text-slate-100">시간대 · 해창 골든타임 (최대 25점 · 비중 25%)</strong>: 일출·일몰 해창 피딩과 어종별 주행성·야행성(수심 15m 미만 비활성 시간대 제한 포함)을 반영합니다. 포식 성패는 조도 변화에 크게 좌우되므로 수온 다음으로 높은 가중치를 둡니다.
              </li>
              <li>
                <strong className="text-slate-100">조류 유속 · 물때 위상 (최대 25점 · 비중 25%)</strong>: 어종이 선호하는 유속(강조류/중류/완류)과 들물·날물·물돌이 위상 일치도를 채점합니다. 먹이 유입과 은신처 매복 효율을 결정하는 핵심 변수입니다.
              </li>
              <li>
                <strong className="text-slate-100">지형 · 제철 적합도 (최대 20점 · 비중 20%)</strong>: 포인트 지형(갯바위·방파제·해변·선착장)과 어종의 서식 바닥·제철 시즌 일치도를 반영합니다.
              </li>
              <li>
                <strong className="text-slate-100">사리/정조 탁도 보정 (-6 ~ +3점)</strong>: 서·남해 사리 강류로 인한 저층 탁류 또는 정조 정체 효과를 미세 보정합니다.
              </li>
            </ul>
          </section>

          {/* 2단계: 종합 입질 점수 */}
          <section className="py-5 space-y-2">
            <h3 className="text-[15.5px] font-bold text-emerald-300">
              2단계 · 종합 입질 점수 (0~100점, 포인트 전체 어종 요약)
            </h3>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-emerald-400">
              <li>
                <strong className="text-slate-100">1~2종 포인트</strong>: 대상 어종 전체의 평균으로 산출합니다.
              </li>
              <li>
                <strong className="text-slate-100">3종 이상 포인트</strong>: 낮에 자는 야행성 어종이나 비시즌 어종(30점 미만)이 지금 잘 나오는 활성 어종 점수를 끌어내리지 않도록, <strong className="text-emerald-300">활성 어종(30점 이상) 중 상위 최대 3종의 평균</strong>을 사용합니다.
              </li>
            </ul>
          </section>

          {/* 3단계: 환경 점수 */}
          <section className="py-5 space-y-2">
            <h3 className="text-[15.5px] font-bold text-sky-300">
              3단계 · 낚시 환경 점수 (0~100점, 낚시꾼의 물리·쾌적 관점)
            </h3>
            <p className="text-slate-300">
              물고기가 아무리 잘 물어도 낚시꾼이 캐스팅을 못 하거나 위험하면 출조가 어렵습니다. 환경 점수는 오직 <strong className="text-slate-100">현장에서 낚시가 물리적으로 가능하고 쾌적한가</strong>만 평가합니다.
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-sky-400">
              <li>
                <strong className="text-slate-100">바람 · 캐스팅 (가중치 45%)</strong>: 맞바람·옆바람이 4m/s를 넘으면 비거리와 라인 컨트롤이 급격히 무너지고, 6m/s 이상이면 사실상 캐스팅이 불가능해 가장 높은 가중치(45%)를 부여했습니다.
              </li>
              <li>
                <strong className="text-slate-100">파고 · 너울 (가중치 35%)</strong>: 파고와 파주기(너울 에너지)는 갯바위·방파제 안전과 채비 안정을 좌우하므로 35%를 차지합니다.
              </li>
              <li>
                <strong className="text-slate-100">조류 안정 (가중치 20%)</strong>: 유속이 0.35 m/s 이하이면 채비 안착이 수월해 100점, 그 이상 빨라지면 채비 흘림 부담으로 감점됩니다.
              </li>
              <li>
                <strong className="text-slate-100">기상 쾌적도 감점 (강수 · 체감기온)</strong>: 비/눈/소나기(최대 -45점)와 극한 저온(&lt;10°C)·폭염(&gt;26°C) 체감기온(최대 -45점)을 반영해 <span className="font-mono text-sky-300">weatherScore</span>를 만들고, <span className="font-mono text-sky-300">round((100 - weatherScore) × 0.45)</span>만큼 환경 점수에서 추가 감점합니다.
              </li>
              <li>
                <strong className="text-amber-300">단일 위험 하한 오버라이드 (최대 35점 제한)</strong>: 뇌우(WMO 95+), 위험 너울, 파고 1.5m+, 풍속 10m/s+, 돌풍 14m/s+, 맞바람 6m/s+ 등 한 가지라도 위험 기준을 넘으면 다른 항목이 좋아도 환경 점수를 35점 이하로 제한합니다.
              </li>
            </ul>
          </section>

          {/* 4단계: 최종 낚시 여건 점수 */}
          <section className="py-5 space-y-2">
            <h3 className="text-[15.5px] font-bold text-white">
              4단계 · 최종 낚시 여건 점수 (0~100점)
            </h3>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-slate-400">
              <li>
                <strong className="text-slate-100">50:50 결합</strong>: <span className="font-mono text-emerald-300">여건 점수 = 0.5 × 환경 점수 + 0.5 × 종합 입질 점수</span> (출조 추천 75+ · 무난 55+ · 주의 35+ · 비추천 35 미만).
              </li>
              <li>
                <strong className="text-amber-300">환경 제한(Smoothstep 상한 캡)</strong>: 환경 점수가 50점 미만인 악천후 구간에서는 입질 지수가 100점이라도 낚시 자체가 어렵기 때문에 여건 점수가 일정 상한을 넘지 못하도록 부드럽게 캡을 씌웁니다(환경 ≤35점일 때 최대 환경+10점).
              </li>
            </ul>
          </section>

          {/* 핵심 해설: 왜 일부 항목이 이중 계산되는가? */}
          <section className="pt-5 pb-1 space-y-2">
            <h3 className="text-[15.5px] font-bold text-amber-300">
              왜 바람·조류·기상 요소가 이중으로 계산되나요?
            </h3>
            <p className="text-slate-300">
              같은 자연 현상이라도 <strong className="text-sky-300">낚시꾼의 입장(물리·안전)</strong>과 <strong className="text-emerald-300">물고기의 입장(생태·먹이)</strong>에 미치는 영향이 정반대일 수 있기 때문입니다.
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-amber-400">
              <li>
                <strong className="text-slate-100">조류(물살)의 이중성</strong>: 사리 급류(1.0 m/s 이상)는 방어·농어 등 회유어에게는 <strong className="text-emerald-300">먹이가 쏟아지는 호재(입질 점수↑)</strong>지만, 낚시꾼에게는 <strong className="text-sky-300">채비가 떠밀리는 난관(환경 점수↓)</strong>입니다. 두 점수를 분리해야 "고기는 잘 나오는데 채비를 무겁게 써야 하는 날"을 정확히 구분할 수 있습니다.
              </li>
              <li>
                <strong className="text-slate-100">바람의 이중성</strong>: 적당한 바람은 수면 산소와 먹이 분산을 돕지만, 맞바람이 강하면 낚시꾼이 캐스팅을 할 수 없습니다. 따라서 물리적 캐스팅 방향(등·옆·맞바람)은 환경 점수에서 독립 평가합니다.
              </li>
              <li>
                <strong className="text-slate-100">기온·수온의 분리</strong>: 물고기는 바닷물 <strong className="text-emerald-300">수온</strong>에 반응하고, 낚시꾼은 공기 중 <strong className="text-sky-300">체감기온과 강수</strong>에 영향을 받습니다.
              </li>
            </ul>
          </section>
        </div>
      </article>
    </div>,
    document.body
  );
};
