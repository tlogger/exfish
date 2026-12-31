import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { getCachedAppConfig } from '../core/config/appConfigStore';

interface BiteScoreHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * 낚시지수 기준 안내 모달 (ko / ja / en 완전 번역본)
 * [중요 유지보수 규칙]
 * src/utils/biteScore.ts 또는 src/utils/fishingCondition.ts 의 가중치·점수 산출·감점·캡 로직이 변경되면
 * 반드시 이 문서(BiteScoreHelpModal.tsx)도 함께 업데이트해야 합니다.
 */
export const BiteScoreHelpModal: React.FC<BiteScoreHelpModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const uiLocale = getCachedAppConfig().uiLocale ?? 'ko';
  const isJa = uiLocale === 'ja';
  const isEn = uiLocale === 'en';

  const T = isJa
    ? {
        title: '釣行指数・スコア基準',
        subtitle: '魚種別活性スコア → 総合活性スコア → 環境スコア → 最終釣行指数 (ボトムアップ算出体系)',
        close: '閉じる',
        s1Title: 'ステップ1 · 魚種別活性スコア (0~100点、魚の生態視点)',
        s1IntroA: 'まずポイントに生息する',
        s1IntroB: '個別の魚種ごと',
        s1IntroC: 'に、現在の海況が捕食活動にどれだけ適しているかを100点満点で採点します。',
        s1b1Title: '魚種別 適水温 (最大30点 · 比重30% + 代謝ゲート)',
        s1b1Body: '魚類は変温動物であるため、水温が代謝量と捕食意欲を最も直接的に左右します。底生魚には水深・季節別の底層水温補正を適用し、適水温帯を外れると線形比率(0〜1)が水温点および非水温項目(時間帯・潮流・地形・旬)に掛かり、限界付近は25点以下、生存限界到達・超過時は0点・合計10点以下に制限します。',
        s1b2Title: '時間帯 · マズメ ゴールデンタイム (最大25点 · 比重25%)',
        s1b2Body: '日の出・日没のマズメ捕食と、魚種別の昼行性・夜行性(水深15m未満の非活性時間帯制限を含む)を反映します。捕食の成否は照度変化に大きく左右されるため、水温に次いで高い重みを置いています。',
        s1b3Title: '潮流速度 · 潮汐フェーズ (最大25点 · 比重25%)',
        s1b3Body: '魚種が好む流速帯(急流/中流/緩流)と、上げ潮・下げ潮・潮止まりフェーズの一致度を採点します。ベイトの流入と障害物での待ち伏せ効率を決める中核変数です。',
        s1b4Title: '地形 · 旬シーズン適合度 (最大20点 · 比重20%)',
        s1b4Body: 'ポイントの地形(磯・堤防・サーフ・漁港)と魚種の生息底質・旬シーズンの一致度を反映します。',
        s1b5Title: '大潮/潮止まり 濁り補正 (-6 ~ +3点)',
        s1b5Body: '大潮の強流による底層のにごり、または潮止まり時の停滞効果を微調整します。',
        s2Title: 'ステップ2 · 総合活性スコア (0~100点、ポイント全魚種の要約)',
        s2b1Title: '1~2魚種のポイント',
        s2b1Body: '対象魚種すべての平均で算出します。',
        s2b2Title: '3魚種以上のポイント',
        s2b2BodyA: '日中に休む夜行性魚種やシーズン外の魚種(30点未満)が、今まさに釣れる活性魚種の評価を下げないよう、',
        s2b2BodyB: '活性魚種(30点以上)の上位最大3種の平均',
        s2b2BodyC: 'を使用します。',
        s3Title: 'ステップ3 · 釣行環境スコア (0~100点、アングラーの物理・快適性視点)',
        s3IntroA: '魚がどれだけ高活性でも、アングラーがキャストできなかったり危険であれば釣行は困難です。環境スコアは純粋に',
        s3IntroB: '現場で物理的に釣りが可能で快適か',
        s3IntroC: 'だけを評価します。',
        s3b1Title: '風 · キャスティング (重み45%)',
        s3b1Body: '向かい風・横風が4m/sを超えると飛距離とラインコントロールが急激に崩れ、6m/s以上では事実上キャストが困難になるため、最大の重み(45%)を配分しています。',
        s3b2Title: '波高 · うねり (重み35%)',
        s3b2Body: '波高と波周期(うねりエネルギー)は磯・堤防での安全性と仕掛けの安定度を左右するため35%を占めます。',
        s3b3Title: '潮流の安定度 (重み20%)',
        s3b3Body: '流速が0.35 m/s以下なら底取りが容易なため100点とし、それ以上速くなると仕掛けが流される負担に応じて減点します。',
        s3b4Title: '気象快適度の減点 (降水 · 体感気温)',
        s3b4BodyA: '雨/雪/にわか雨(最大-45点)と極端な低温(<10°C)・猛暑(>26°C)の体感気温(最大-45点)を反映して',
        s3b4BodyB: 'を算出し、',
        s3b4BodyC: '分だけ環境スコアから追加減点します。',
        s3b5Title: '単一危険下限オーバーライド (上限35点制限)',
        s3b5Body: '雷雨(WMO 95+)、危険うねり、波高1.5m+、風速10m/s+、突風14m/s+、向かい風6m/s+など、1項目でも危険基準を超えると他項目が良好でも環境スコアを35点以下に制限します。',
        s4Title: 'ステップ4 · 最終釣行指数 (0~100点)',
        s4b1Title: '50:50 結合',
        s4b1Eq: '釣行指数 = 0.5 × 環境スコア + 0.5 × 総合活性スコア',
        s4b1Note: ' (釣行推奨 75+ · 良好 55+ · 注意 35+ · 非推奨 35未満 / Easy厳格基準: GO 70+ · CAUTION 45~69 · NO-GO 45未満)。',
        s4b2Title: '環境制限 (Smoothstep 上限キャップ)',
        s4b2Body: '環境スコアが50点未満の悪天候域では、活性スコアが100点でも釣り自体が困難なため、釣行指数が一定の上限を超えないよう滑らかにキャップを掛けます(環境 ≤35点のとき最大 環境+10点)。',
        s5Title: 'なぜ風・潮流・気象要素が二重に評価されるのですか？',
        s5IntroA: '同じ自然現象であっても、',
        s5IntroB: 'アングラー側の視点(物理・安全)',
        s5IntroC: 'と',
        s5IntroD: '魚側の視点(生態・捕食)',
        s5IntroE: 'に与える影響が正反対になる場合があるためです。',
        s5b1Title: '潮流(流れ)の二面性',
        s5b1BodyA: '大潮の急流(1.0 m/s以上)はブリ・シーバス等の回遊魚にとっては',
        s5b1BodyB: 'ベイトが大量に流れてくる好機(活性スコア↑)',
        s5b1BodyC: 'ですが、アングラーにとっては',
        s5b1BodyD: '仕掛けが流される難条件(環境スコア↓)',
        s5b1BodyE: 'です。両者を分離してこそ「魚は釣れるが重いオモリが必要な日」を正確に判別できます。',
        s5b2Title: '風の二面性',
        s5b2Body: '適度な風は海面の溶存酸素とベイト分散を促しますが、強い向かい風ではキャスト自体が成立しません。そのため物理的なキャスト風向(追い風・横風・向かい風)は環境スコアで独立評価します。',
        s5b3Title: '気温と水温の分離',
        s5b3BodyA: '魚は海水の',
        s5b3BodyB: '水温',
        s5b3BodyC: 'に反応し、アングラーは空気中の',
        s5b3BodyD: '体感気温と降水',
        s5b3BodyE: 'に影響を受けます。',
      }
    : isEn
      ? {
          title: 'Fishing Score Formula & Criteria',
          subtitle: 'Species Bite Score → Composite Bite → Environment Score → Final Condition Score (Bottom-Up)',
          close: 'Close',
          s1Title: 'Step 1 · Per-Species Bite Score (0–100, Fish Ecology Perspective)',
          s1IntroA: 'First, for each ',
          s1IntroB: 'individual species',
          s1IntroC: ' inhabiting the spot, we score from 0 to 100 how favorable current ocean conditions are for feeding activity.',
          s1b1Title: 'Species Optimal Water Temp (Max 30 pts · 30% + Metabolic Gate)',
          s1b1Body: 'Because fish are ectothermic (cold-blooded), water temperature most directly controls metabolism and feeding drive. Demersal species apply depth/season bottom-water correction. Outside the optimal thermal band, the linear activity ratio (0–1) scales down both temperature and non-temperature factors; near-limit temperatures cap total at 25, and reaching or exceeding survival limits yields 0 temp pts and caps total at 10.',
          s1b2Title: 'Time of Day · Dawn/Dusk Golden Hours (Max 25 pts · 25%)',
          s1b2Body: 'Models sunrise/sunset feeding spikes along with diurnal vs. nocturnal behavior (including shallow <15m inactive-window caps). Because ambush predation strongly depends on light shifts, this carries the second-highest weight.',
          s1b3Title: 'Current Velocity · Tide Phase (Max 25 pts · 25%)',
          s1b3Body: 'Scores alignment with each species’ preferred flow regime (strong / moderate / slack) and incoming/outgoing/slack tide phase—key drivers of bait delivery and ambush positioning.',
          s1b4Title: 'Habitat Terrain · Peak Season Match (Max 20 pts · 20%)',
          s1b4Body: 'Evaluates how well spot terrain (rock, breakwater, beach, pier) matches the species’ bottom habitat and seasonal peak months.',
          s1b5Title: 'Spring-Tide / Slack-Water Turbidity Adjustment (-6 to +3 pts)',
          s1b5Body: 'Fine-tunes for bottom siltation during heavy spring-tide currents or stagnation during slack water.',
          s2Title: 'Step 2 · Composite Bite Score (0–100, Spot-Wide Species Summary)',
          s2b1Title: 'Spots with 1–2 species',
          s2b1Body: 'Calculated as the simple average across all target species.',
          s2b2Title: 'Spots with 3+ species',
          s2b2BodyA: 'So daytime-sleeping nocturnal fish or off-season species (<30 pts) do not drag down actively feeding targets, we use the ',
          s2b2BodyB: 'average of the top 3 active species (score ≥ 30)',
          s2b2BodyC: '.',
          s3Title: 'Step 3 · Fishing Environment Score (0–100, Angler Physics & Comfort)',
          s3IntroA: 'Even if fish are biting aggressively, you cannot fish if casting is impossible or unsafe. The Environment Score evaluates solely ',
          s3IntroB: 'whether fishing is physically feasible and comfortable on-site',
          s3IntroC: '.',
          s3b1Title: 'Wind & Castability (Weight 45%)',
          s3b1Body: 'Once headwinds or crosswinds exceed 4 m/s, casting distance and line control degrade sharply; above 6 m/s casting becomes nearly impossible, so wind carries the largest weight (45%).',
          s3b2Title: 'Wave Height & Swell Energy (Weight 35%)',
          s3b2Body: 'Wave height and period (swell energy) govern rock/breakwater footing safety and terminal rig stability, accounting for 35%.',
          s3b3Title: 'Current Manageability (Weight 20%)',
          s3b3Body: 'At ≤ 0.35 m/s bottom contact is easy (100 pts); faster currents incur progressive deductions as rig drift increases.',
          s3b4Title: 'Weather Comfort Deduction (Precipitation · Feels-Like Temp)',
          s3b4BodyA: 'Rain/snow/showers (up to -45 pts) and extreme cold (<10°C) or heat (>26°C) feels-like temperature (up to -45 pts) produce ',
          s3b4BodyB: ', and ',
          s3b4BodyC: ' is deducted from the Environment Score.',
          s3b5Title: 'Single-Hazard Floor Override (Cap ≤ 35 pts)',
          s3b5Body: 'If any single hazard threshold is breached—thunderstorm (WMO 95+), dangerous swell, waves ≥ 1.5 m, wind ≥ 10 m/s, gusts ≥ 14 m/s, or headwind ≥ 6 m/s—the Environment Score is capped at 35 regardless of other factors.',
          s4Title: 'Step 4 · Final Fishing Condition Score (0–100)',
          s4b1Title: '50:50 Blend',
          s4b1Eq: 'Condition Score = 0.5 × Environment + 0.5 × Composite Bite',
          s4b1Note: ' (Expert: Recommended 75+ · Fair 55+ · Caution 35+ · Poor <35 / Easy strict thresholds: GO 70+ · CAUTION 45–69 · NO-GO <45).',
          s4b2Title: 'Environment Safety Cap (Smoothstep Ceiling)',
          s4b2Body: 'In harsh weather where Environment < 50, even a 100 Bite Score cannot make a spot fishable. A smoothstep ceiling caps the final Condition Score (when Env ≤ 35, final score is capped at Env + 10).',
          s5Title: 'Why Do Wind, Current, and Weather Appear in Both Scores?',
          s5IntroA: 'Because the exact same natural phenomenon can have opposite effects on ',
          s5IntroB: 'angler physics & safety',
          s5IntroC: ' versus ',
          s5IntroD: 'fish ecology & feeding',
          s5IntroE: '.',
          s5b1Title: 'Duality of Current',
          s5b1BodyA: 'Strong spring-tide current (≥ 1.0 m/s) is a ',
          s5b1BodyB: 'feeding bonanza for pelagics like yellowtail and sea bass (Bite ↑)',
          s5b1BodyC: ', yet for the angler it is a ',
          s5b1BodyD: 'rig-drift challenge (Environment ↓)',
          s5b1BodyE: '. Separating the two lets you spot “great bite, bring heavier sinkers” days accurately.',
          s5b2Title: 'Duality of Wind',
          s5b2Body: 'Moderate wind oxygenates surface water and scatters baitfish, but a strong headwind blocks casting entirely. Therefore, relative casting wind direction (tail / cross / head) is evaluated independently in the Environment Score.',
          s5b3Title: 'Air Temperature vs. Water Temperature',
          s5b3BodyA: 'Fish respond to seawater ',
          s5b3BodyB: 'water temperature',
          s5b3BodyC: ', while anglers are affected by ',
          s5b3BodyD: 'feels-like air temperature and precipitation',
          s5b3BodyE: '.',
        }
      : {
          title: '낚시 지수 기준',
          subtitle: '어종별 입질 점수 → 종합 입질 점수 → 환경 점수 → 최종 낚시 여건 점수 (Bottom-Up 산출 체계)',
          close: '닫기',
          s1Title: '1단계 · 어종별 입질 점수 (0~100점, 물고기 생태 관점)',
          s1IntroA: '가장 먼저 포인트에 서식하는 ',
          s1IntroB: '개별 어종마다',
          s1IntroC: ' 지금 바다 환경이 먹이 활동에 얼마나 알맞은지 100점 만점으로 채점합니다.',
          s1b1Title: '어종별 활성 수온 (최대 30점 · 비중 30% + 대사량 게이트)',
          s1b1Body: '어류는 변온동물이라 수온이 대사량과 먹이 욕구를 가장 직접적으로 결정합니다. 저서 어종은 수심·계절별 저층 수온 보정을 적용하며, 최적 수온 구간을 벗어나면 활성 비율(0~1)을 수온 점수와 비수온 항목(시간대·조류·지형·제철) 모두에 곱해 감쇠합니다. 생존 한계 근접 시 25점 이하, 생존 한계 도달·초과 시 수온 0점·총점 10점 이하로 제한합니다.',
          s1b2Title: '시간대 · 해창 골든타임 (최대 25점 · 비중 25%)',
          s1b2Body: '일출·일몰 해창 피딩과 어종별 주행성·야행성(수심 15m 미만 비활성 시간대 제한 포함)을 반영합니다. 포식 성패는 조도 변화에 크게 좌우되므로 수온 다음으로 높은 가중치를 둡니다.',
          s1b3Title: '조류 유속 · 물때 위상 (최대 25점 · 비중 25%)',
          s1b3Body: '어종이 선호하는 유속(강조류/중류/완류)과 들물·날물·물돌이 위상 일치도를 채점합니다. 먹이 유입과 은신처 매복 효율을 결정하는 핵심 변수입니다.',
          s1b4Title: '지형 · 제철 적합도 (최대 20점 · 비중 20%)',
          s1b4Body: '포인트 지형(갯바위·방파제·해변·선착장)과 어종의 서식 바닥·제철 시즌 일치도를 반영합니다.',
          s1b5Title: '사리/정조 탁도 보정 (-6 ~ +3점)',
          s1b5Body: '서·남해 사리 강류로 인한 저층 탁류 또는 정조 정체 효과를 미세 보정합니다.',
          s2Title: '2단계 · 종합 입질 점수 (0~100점, 포인트 전체 어종 요약)',
          s2b1Title: '1~2종 포인트',
          s2b1Body: '대상 어종 전체의 평균으로 산출합니다.',
          s2b2Title: '3종 이상 포인트',
          s2b2BodyA: '낮에 자는 야행성 어종이나 비시즌 어종(30점 미만)이 지금 잘 나오는 활성 어종 점수를 끌어내리지 않도록, ',
          s2b2BodyB: '활성 어종(30점 이상) 중 상위 최대 3종의 평균',
          s2b2BodyC: '을 사용합니다.',
          s3Title: '3단계 · 낚시 환경 점수 (0~100점, 낚시꾼의 물리·쾌적 관점)',
          s3IntroA: '물고기가 아무리 잘 물어도 낚시꾼이 캐스팅을 못 하거나 위험하면 출조가 어렵습니다. 환경 점수는 오직 ',
          s3IntroB: '현장에서 낚시가 물리적으로 가능하고 쾌적한가',
          s3IntroC: '만 평가합니다.',
          s3b1Title: '바람 · 캐스팅 (가중치 45%)',
          s3b1Body: '맞바람·옆바람이 4m/s를 넘으면 비거리와 라인 컨트롤이 급격히 무너지고, 6m/s 이상이면 사실상 캐스팅이 불가능해 가장 높은 가중치(45%)를 부여했습니다.',
          s3b2Title: '파고 · 너울 (가중치 35%)',
          s3b2Body: '파고와 파주기(너울 에너지)는 갯바위·방파제 안전과 채비 안정을 좌우하므로 35%를 차지합니다.',
          s3b3Title: '조류 안정 (가중치 20%)',
          s3b3Body: '유속이 0.35 m/s 이하이면 채비 안착이 수월해 100점, 그 이상 빨라지면 채비 흘림 부담으로 감점됩니다.',
          s3b4Title: '기상 쾌적도 감점 (강수 · 체감기온)',
          s3b4BodyA: '비/눈/소나기(최대 -45점)와 극한 저온(<10°C)·폭염(>26°C) 체감기온(최대 -45점)을 반영해 ',
          s3b4BodyB: '를 만들고, ',
          s3b4BodyC: '만큼 환경 점수에서 추가 감점합니다.',
          s3b5Title: '단일 위험 하한 오버라이드 (최대 35점 제한)',
          s3b5Body: '뇌우(WMO 95+), 위험 너울, 파고 1.5m+, 풍속 10m/s+, 돌풍 14m/s+, 맞바람 6m/s+ 등 한 가지라도 위험 기준을 넘으면 다른 항목이 좋아도 환경 점수를 35점 이하로 제한합니다.',
          s4Title: '4단계 · 최종 낚시 여건 점수 (0~100점)',
          s4b1Title: '50:50 결합',
          s4b1Eq: '여건 점수 = 0.5 × 환경 점수 + 0.5 × 종합 입질 점수',
          s4b1Note: ' (Expert: 출조 추천 75+ · 무난 55+ · 주의 35+ · 비추천 35 미만 / Easy 엄격 기준: GO 70+ · CAUTION 45~69 · NO-GO 45 미만).',
          s4b2Title: '환경 제한(Smoothstep 상한 캡)',
          s4b2Body: '환경 점수가 50점 미만인 악천후 구간에서는 입질 지수가 100점이라도 낚시 자체가 어렵기 때문에 여건 점수가 일정 상한을 넘지 못하도록 부드럽게 캡을 씌웁니다(환경 ≤35점일 때 최대 환경+10점).',
          s5Title: '왜 바람·조류·기상 요소가 이중으로 계산되나요?',
          s5IntroA: '같은 자연 현상이라도 ',
          s5IntroB: '낚시꾼의 입장(물리·안전)',
          s5IntroC: '과 ',
          s5IntroD: '물고기의 입장(생태·먹이)',
          s5IntroE: '에 미치는 영향이 정반대일 수 있기 때문입니다.',
          s5b1Title: '조류(물살)의 이중성',
          s5b1BodyA: '사리 급류(1.0 m/s 이상)는 방어·농어 등 회유어에게는 ',
          s5b1BodyB: '먹이가 쏟아지는 호재(입질 점수↑)',
          s5b1BodyC: '지만, 낚시꾼에게는 ',
          s5b1BodyD: '채비가 떠밀리는 난관(환경 점수↓)',
          s5b1BodyE: '입니다. 두 점수를 분리해야 "고기는 잘 나오는데 채비를 무겁게 써야 하는 날"을 정확히 구분할 수 있습니다.',
          s5b2Title: '바람의 이중성',
          s5b2Body: '적당한 바람은 수면 산소와 먹이 분산을 돕지만, 맞바람이 강하면 낚시꾼이 캐스팅을 할 수 없습니다. 따라서 물리적 캐스팅 방향(등·옆·맞바람)은 환경 점수에서 독립 평가합니다.',
          s5b3Title: '기온·수온의 분리',
          s5b3BodyA: '물고기는 바닷물 ',
          s5b3BodyB: '수온',
          s5b3BodyC: '에 반응하고, 낚시꾼은 공기 중 ',
          s5b3BodyD: '체감기온과 강수',
          s5b3BodyE: '에 영향을 받습니다.',
        };

  return createPortal(
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <article className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl text-slate-200 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <header className="flex justify-between items-center gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 bg-[#0F172A]">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white truncate">{T.title}</h2>
            <p className="text-xs sm:text-[13px] text-slate-400 mt-0.5 truncate">{T.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 text-xs font-semibold transition cursor-pointer shrink-0 flex items-center gap-1"
            aria-label={T.close}
          >
            <X size={14} />
            <span>{T.close}</span>
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 divide-y divide-slate-800/90 text-[15.5px] sm:text-[16px] leading-[1.75] tracking-[-0.01em]">
          <section className="pb-5 space-y-2">
            <h3 className="text-[15.5px] font-bold text-emerald-300">{T.s1Title}</h3>
            <p className="text-slate-300">
              {T.s1IntroA}
              <strong className="text-slate-100">{T.s1IntroB}</strong>
              {T.s1IntroC}
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-emerald-400">
              <li><strong className="text-slate-100">{T.s1b1Title}</strong>: {T.s1b1Body}</li>
              <li><strong className="text-slate-100">{T.s1b2Title}</strong>: {T.s1b2Body}</li>
              <li><strong className="text-slate-100">{T.s1b3Title}</strong>: {T.s1b3Body}</li>
              <li><strong className="text-slate-100">{T.s1b4Title}</strong>: {T.s1b4Body}</li>
              <li><strong className="text-slate-100">{T.s1b5Title}</strong>: {T.s1b5Body}</li>
            </ul>
          </section>

          <section className="py-5 space-y-2">
            <h3 className="text-[15.5px] font-bold text-emerald-300">{T.s2Title}</h3>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-emerald-400">
              <li><strong className="text-slate-100">{T.s2b1Title}</strong>: {T.s2b1Body}</li>
              <li>
                <strong className="text-slate-100">{T.s2b2Title}</strong>: {T.s2b2BodyA}
                <strong className="text-emerald-300">{T.s2b2BodyB}</strong>
                {T.s2b2BodyC}
              </li>
            </ul>
          </section>

          <section className="py-5 space-y-2">
            <h3 className="text-[15.5px] font-bold text-sky-300">{T.s3Title}</h3>
            <p className="text-slate-300">
              {T.s3IntroA}
              <strong className="text-slate-100">{T.s3IntroB}</strong>
              {T.s3IntroC}
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-sky-400">
              <li><strong className="text-slate-100">{T.s3b1Title}</strong>: {T.s3b1Body}</li>
              <li><strong className="text-slate-100">{T.s3b2Title}</strong>: {T.s3b2Body}</li>
              <li><strong className="text-slate-100">{T.s3b3Title}</strong>: {T.s3b3Body}</li>
              <li>
                <strong className="text-slate-100">{T.s3b4Title}</strong>: {T.s3b4BodyA}
                <span className="font-mono text-sky-300">weatherScore</span>
                {T.s3b4BodyB}
                <span className="font-mono text-sky-300">round((100 - weatherScore) × 0.45)</span>
                {T.s3b4BodyC}
              </li>
              <li><strong className="text-amber-300">{T.s3b5Title}</strong>: {T.s3b5Body}</li>
            </ul>
          </section>

          <section className="py-5 space-y-2">
            <h3 className="text-[15.5px] font-bold text-white">{T.s4Title}</h3>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-slate-400">
              <li>
                <strong className="text-slate-100">{T.s4b1Title}</strong>:{' '}
                <span className="font-mono text-emerald-300">{T.s4b1Eq}</span>
                {T.s4b1Note}
              </li>
              <li><strong className="text-amber-300">{T.s4b2Title}</strong>: {T.s4b2Body}</li>
            </ul>
          </section>

          <section className="pt-5 pb-1 space-y-2">
            <h3 className="text-[15.5px] font-bold text-amber-300">{T.s5Title}</h3>
            <p className="text-slate-300">
              {T.s5IntroA}
              <strong className="text-sky-300">{T.s5IntroB}</strong>
              {T.s5IntroC}
              <strong className="text-emerald-300">{T.s5IntroD}</strong>
              {T.s5IntroE}
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-amber-400">
              <li>
                <strong className="text-slate-100">{T.s5b1Title}</strong>: {T.s5b1BodyA}
                <strong className="text-emerald-300">{T.s5b1BodyB}</strong>
                {T.s5b1BodyC}
                <strong className="text-sky-300">{T.s5b1BodyD}</strong>
                {T.s5b1BodyE}
              </li>
              <li><strong className="text-slate-100">{T.s5b2Title}</strong>: {T.s5b2Body}</li>
              <li>
                <strong className="text-slate-100">{T.s5b3Title}</strong>: {T.s5b3BodyA}
                <strong className="text-emerald-300">{T.s5b3BodyB}</strong>
                {T.s5b3BodyC}
                <strong className="text-sky-300">{T.s5b3BodyD}</strong>
                {T.s5b3BodyE}
              </li>
            </ul>
          </section>

          <section className="pt-5 pb-1 space-y-2">
            <h3 className="text-[15.5px] font-bold text-indigo-300">
              {isJa
                ? 'ステップ5 · ハイブリッドML残差補正 (Shadow検証) & 沿岸ヒートマップ'
                : isEn
                  ? 'Step 5 · Hybrid ML Residual Correction (Shadow Mode) & Coastal Heatmap'
                  : '단계 5 · 하이브리드 ML 잔차 보정 (Shadow 비교) & 해안선 히트맵'}
            </h3>
            <p className="text-slate-300">
              {isJa
                ? '従来の決定論スコアを物理・生態プリオールとして保持しつつ、45特徴量の軽量LightGBM残差モデル(約41KB gzip)が「港内停滞・東海岸冷水帯・河口濁り・台風・高水温貧酸素・冬期寒波・気圧低下とマズメの相乗効果」などの非線形相互作用を補正します。'
                : isEn
                  ? 'Deterministic physics/ecology scores are preserved as the prior, while a compact 45-feature LightGBM residual bundle (~41 KB gzip) corrects multivariate nonlinear interactions (inner-harbor stagnation, East Sea upwelling cold shock, estuary plumes, storm core, heatwave hypoxia, winter cold snaps, and pre-frontal golden-hour synergy).'
                  : '기존 결정론 점수를 물리·생태 Prior로 보존한 채, 45피처 경량 LightGBM 잔차 모델(약 41KB gzip)이 내항 정체·동해 냉수대 열충격·하구 탁수/홍수 방류·태풍 중심·고수온 빈산소·겨울 한파·기압하강+해창 시너지 등 비선형 교호작용을 보정합니다.'}
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-indigo-400">
              <li>
                <strong className="text-slate-100">
                  {isJa ? '上位4~6魚種への圧縮' : isEn ? 'Top 4–6 Active Species Compression' : '상위 4~6개 활성 어종 압축'}
                </strong>:{' '}
                {isJa
                  ? '非対象・休眠・シーズン外魚種によるスコア希釈を防ぎ、その海域と月に最も活性の高い上位4~6種のみを集計します。'
                  : isEn
                    ? 'Prevents off-season or inactive species from diluting the score by scoring only the top 4–6 active species for the region and month.'
                    : '비대상·비시즌·휴면 어종이 점수를 희석하지 않도록 해당 해역·월의 상위 4~6개 활성 어종만 추론·집계합니다.'}
              </li>
              <li>
                <strong className="text-slate-100">
                  {isJa ? '安全・生態不変ガード' : isEn ? 'Ecological & Safety Invariant Guards' : '생태·냉수대·안전 불변식 가드'}
                </strong>:{' '}
                {isJa
                  ? '生存限界水温(≤10点)・非活性時間帯(≤15点)・東海岸冷水帯急低下・悪天候安全キャップをML出力にも強制適用します。'
                  : isEn
                    ? 'Thermal survival limits (≤10), strict inactive windows (≤15), East Sea cold-water damping, and the hazard safety cap are strictly enforced on ML outputs.'
                    : '생존 한계 수온(≤10점)·엄격 비활성 시간대(≤15점)·동해 냉수대 급락 감쇠·위험 기상 안전 캡은 ML 보정 이후에도 항상 강제됩니다.'}
              </li>
              <li>
                <strong className="text-slate-100">
                  {isJa ? '沿岸密着連続ヒートマップ (50~300m)' : isEn ? 'Nearshore Coastal Heatmap (50–300m)' : '해안선 밀착 연속 히트맵 (기본 200m 가변)'}
                </strong>:{' '}
                {isJa
                  ? '仕掛けの届かない沖合を省き、海岸線から50~300m(または飛距離連動)の海域のみを時間スライダー(+0h~+24h)連動で高速描画します。'
                  : isEn
                    ? 'Computes only the reachable 50–300m nearshore band (or cast-distance linked) synchronized with the +0h~+24h time slider.'
                    : '채비가 닿지 않는 먼바다를 제외하고 해안선 50~300m(또는 채비 비거리 연동) 수역만 +0h~+24h 시간 슬라이더에 연동해 고속 렌더링합니다.'}
              </li>
            </ul>
          </section>
        </div>
      </article>
    </div>,
    document.body
  );
};
