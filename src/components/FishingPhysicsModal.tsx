import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  resolveRigPhysicsParams,
  resolveRodPhysicsSpec,
  simulateCast3D,
  simulateSink3D,
} from '../utils/physicsEngine';
import { getBaitSpecs, type BaitConfig, type RodPower } from '../utils/tackleCalibration';
import { getCachedAppConfig } from '../core/config/appConfigStore';
import type { UiLocale } from '../core/config/countryManifest';

interface FishingPhysicsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface SimPreset {
  id: string;
  labels: Record<UiLocale, string>;
  subs: Record<UiLocale, string>;
  weightG: number;
  peSize: number;
  rodPower: RodPower;
  rodLengthM: number;
  bait: BaitConfig;
}

const SIM_PRESETS: SimPreset[] = [
  {
    id: 'metal30',
    labels: { ko: '30g 납 메탈지그', ja: '30g 鉛メタルジグ', en: '30g Lead Metal Jig' },
    subs: { ko: 'PE 1.0 · MH 2.9m', ja: 'PE 1.0号 · MH 2.9m', en: 'PE #1.0 · MH 2.9m' },
    weightG: 30,
    peSize: 1.0,
    rodPower: 'MH',
    rodLengthM: 2.9,
    bait: getBaitSpecs('METAL', 2, 'GRUB', 6, 1, 1, 30),
  },
  {
    id: 'egi35',
    labels: { ko: '에기 3.5호 (22g)', ja: 'エギ 3.5号 (22g)', en: 'Egi #3.5 (22g)' },
    subs: { ko: 'PE 0.6 · M 2.59m', ja: 'PE 0.6号 · M 2.59m', en: 'PE #0.6 · M 2.59m' },
    weightG: 22,
    peSize: 0.6,
    rodPower: 'M',
    rodLengthM: 2.59,
    bait: getBaitSpecs('LURE', 2, 'GRUB', 6, 1, 1, 20, 'JUKKUMI', 'REAL_BALL', undefined, 22, 0),
  },
  {
    id: 'jh2',
    labels: { ko: '지그헤드 2g + 그럽 2"', ja: 'ジグヘッド 2g + 2"グラブ', en: '2g Jighead + 2" Grub' },
    subs: { ko: 'PE 0.8 · UL 2.29m', ja: 'PE 0.8号 · UL 2.29m', en: 'PE #0.8 · UL 2.29m' },
    weightG: 3.2,
    peSize: 0.8,
    rodPower: 'UL',
    rodLengthM: 2.29,
    bait: getBaitSpecs('LURE', 2, 'GRUB'),
  },
  {
    id: 'iso05',
    labels: { ko: '구멍찌 0.5호 + 1.2g', ja: '円錐ウキ 0.5号 + 1.2g', en: 'Slip Float #0.5 + 1.2g' },
    subs: { ko: 'PE 0.8 · 5.3m 릴찌대', ja: 'PE 0.8号 · 5.3m 磯竿', en: 'PE #0.8 · 5.3m Iso Rod' },
    weightG: 16.2,
    peSize: 0.8,
    rodPower: 'M',
    rodLengthM: 5.3,
    bait: getBaitSpecs('CASTING_BALL', 2, 'GRUB', 6, 0.5, 1.2, 15, 'OZ', 'VARIANT_FLOAT', 15),
  },
  {
    id: 'bombarda',
    labels: { ko: '던질찌 16.6g + 0.4g', ja: 'フロート 16.6g + 0.4g', en: '16.6g Bombarda + 0.4g' },
    subs: { ko: 'PE 0.6 · L 2.51m', ja: 'PE 0.6号 · L 2.51m', en: 'PE #0.6 · L 2.51m' },
    weightG: 17.0,
    peSize: 0.6,
    rodPower: 'L',
    rodLengthM: 2.51,
    bait: getBaitSpecs('CASTING_BALL', 2, 'GRUB', 6, 0.5, 0.4, 16.6, 'OZ', 'REAL_BALL', 16.6),
  },
];

export const FishingPhysicsModal: React.FC<FishingPhysicsModalProps> = ({ isOpen, onClose }) => {
  const [presetId, setPresetId] = useState<string>('metal30');
  const [windSpeed, setWindSpeed] = useState<number>(5);
  const [windType, setWindType] = useState<'HEAD' | 'CROSS'>('HEAD');
  const [depthM, setDepthM] = useState<number>(10);
  const [currentSpeed, setCurrentSpeed] = useState<number>(0.4);

  const simResult = useMemo(() => {
    const preset = SIM_PRESETS.find((p) => p.id === presetId) ?? SIM_PRESETS[0];
    const rod = resolveRodPhysicsSpec(preset.rodPower, preset.rodLengthM, preset.bait);
    const rig = resolveRigPhysicsParams(preset.weightG, preset.bait);

    const calmCast = simulateCast3D({
      rig,
      rod,
      peSize: preset.peSize,
      windSpeed10m: 0,
      relativeWindDirDeg: 0,
    });
    const windCast = simulateCast3D({
      rig,
      rod,
      peSize: preset.peSize,
      windSpeed10m: windSpeed,
      relativeWindDirDeg: windType === 'HEAD' ? 180 : 90,
    });
    const sink = simulateSink3D({
      rig,
      peSize: preset.peSize,
      depthM,
      currentSurfMps: currentSpeed,
      relativeCurrDirDeg: 90,
    });

    return { preset, calmCast, windCast, sink };
  }, [presetId, windSpeed, windType, depthM, currentSpeed]);

  if (!isOpen) return null;

  const uiLocale: UiLocale = getCachedAppConfig().uiLocale ?? 'ko';
  const isJa = uiLocale === 'ja';
  const isEn = uiLocale === 'en';
  const secUnit = isJa ? '秒' : isEn ? 's' : '초';

  const L = isJa
    ? {
        title: '釣りの物理学',
        subtitle: 'ロッド・仕掛け・風・潮流が生み出す飛距離、着水時間、着底時間の原理',
        close: '閉じる',
        introTitle: 'はじめに：なぜ重い仕掛けが必ずしも遠くへ飛び、速く沈むわけではないのか？',
        introP1: '現場で釣りをしていると、同じ ',
        introP1B: '20g前後の仕掛け',
        introP1C: ' でも、ある日は50m以上気持ちよく伸びるのに、別の日や別の仕掛けでは向かい風に押し戻されたり潮流に流されて底が取れなくなります。これは釣りが単なる重量勝負ではなく ',
        introP1D: '空気力学と流体力学',
        introP1E: ' の領域だからです。',
        introB1T: '体積と空気抵抗の違い',
        introB1B: '同じ22〜30gでも鉛メタルジグは体積が小さく滑らかなため空気の壁を突き抜けて75m以上飛びますが、体積の大きいエギ3.5号(22g)は羽根とカンナの抵抗により約49m前後にとどまります。',
        introB2T: '円錐ウキ・磯竿の実際の現場感覚',
        introB2B: '5.3mの磯竿はルアーロッドのように手首のスナップで強く弾くと付けエサ(オキアミ)が外れるため、柔らかく押し出すようにキャストします。一方、流線型のどんぐりウキ自体は空気抵抗が過度に大きくないため、向かい風でも飛距離が極端に崩れません。',
        introB3T: 'ベールを開くスラックフリーフォールの力',
        introB3B: '0.4m/sの潮流が流れる場面で2gジグヘッドを糸を張ったまま(テンションフォール)沈めると、水流でラインがたわみ中層に浮き上がってしまいます。しかしベールを開いて糸を送り出す ',
        introB3B2: 'スラックフリーフォール',
        introB3B3: ' を使えば、水深10mの底まで約30秒で到達できます。',
        ch1Title: '1. ExFishが飛距離を計算する3要素 (仕掛け · 環境 · 人間)',
        d1Gear: '① 仕掛け (Gear)',
        d1Gear1: '• ロッド弾性 · 長さ (レバーアーム)',
        d1Gear2: '• PEライン径 (空気・水中抵抗)',
        d1Gear3: '• 鉛比重 · エギ/ウキ断面積',
        d1GearFoot: '計算に直接反映',
        d1Env: '② 環境 (Environment)',
        d1Env1: '• 湿潤空気密度 (気温・気圧)',
        d1Env2: '• 高度別対数風速勾配 W(z)',
        d1Env3: '• 海水密度 · 水深別潮流',
        d1EnvFoot: 'リアルタイム気象・海洋API連動',
        d1Human: '③ 人間 (Human)',
        d1Human1: '• キャストフォーム · 手首スナップ',
        d1Human2: '• 発射角 · ロッド整列誤差',
        d1Human3: '• 体格 · 熟練度の個人差',
        d1HumanFoot: '個人差は仮定せず (標準整列固定)',
        d1Bottom: 'ExFish 物理エンジン = 仕掛け + 環境データを 3D RK4 方程式で積分 (人的誤差を除外)',
        humanNoteTitle: '重要な前提 — ヒューマンファクター(個人差)は仮定しません：',
        humanNoteBodyA: 'ロッドの構え角度、スイング軌道、リーリングやサミングのタイミングといった人的要素は、人や1投ごとに極めて大きなばらつきがあります。これを複雑に仮定すると初心者が仕掛け本来の性能を理解しにくくなるため、ExFishでは ',
        humanNoteBodyB: 'ロッドを目標方向へ正確に整列させた理想的な標準キャスト (Δθ = 0)',
        humanNoteBodyC: ' を基準に飛距離を算出します。',
        ch2Title: '2. 空中弾道とExFish計算数式 (飛距離 · 着水時間 · 着底時間)',
        eq1Title: '① 目標値：飛距離 (distX) — 空中3D弾道 (前方 +x、上方 +z)',
        eq1L1: '発射初速:',
        eq1L2: '水平減速:',
        eq1L3: '鉛直加速:',
        eq1L4: '高度風速:',
        eq1Dir: '方向の直感：',
        eq1DirBody: '発射後に仕掛けとラインを阻む力(空気抵抗・ライン抵抗・ガイド摩擦)と下向きに引く重力はすべてマイナス(−)として速度を減らします。(追い風が仕掛けより速い場合のみ空気抵抗が背中を押す + の力になります。)',
        eq1V1: 'ロッドのスイング角速度 (大きいほど v₀ ↑)',
        eq1V2: 'ロッド長・垂らし長 (長いほど回転半径 ↑)',
        eq1V3: 'exp(−0.18·(ln(m/W_opt))²) — 適正ウェイトで最大',
        eq1V4: '1 + 0.005·(T − 30) — カーボン弾性補正',
        eq1V5: '仕掛け質量(kg)・PE線密度(kg/m)・放出糸長(m)',
        eq1V6: '½·ρ_a·CdA·|v_rel|·v_rel (体積・向かい風 ↑ → 減速 ↑)',
        eq1V7: 'スプール・ガイド放出摩擦張力 (Euler–Eytelwein)',
        eq1V8: '高度10m基準風速(m/s) · 海面粗度(0.0002m)',
        eq2Title: '② 目標値：着水時間 (t_flight) および横風ドリフト (Δy)',
        eq2Tag: 'RK4 Δt = 0.01秒',
        eq2L1: '初期条件:',
        eq2L2: '水面到達:',
        eq2L3: '横風ドリフト:',
        eq2DirBody: '38°の角度で打ち出された仕掛けが重力(−g)で落下し水面(z = 0)に着くまでの時間です。初速(v₀)やリリース高さ(h_rel)が大きいほど滞空時間(t_flight)が伸び、ラインが横風に長くさらされるため横ズレ(Δy)も増えます。',
        eq2V1: '水面(z = 0)到達時刻 (最終ステップ線形補間)',
        eq2V2: 'リリース高さ (ティップの水面からの高さ, m)',
        eq2V3: '鉛直速度 (上昇時 +, 下降時 −)',
        eq2V4: '横風による横移動速度(m/s)および距離(m)',
        eq3Title: '③ 目標値：着底時間 (t_bottom) および水中ドリフト (下向き水深 +z)',
        eq3Tag: 'simulateSink3D · Δt = 0.025秒',
        eq3L1: '有効重量:',
        eq3L2: '沈降加速:',
        eq3L3: '潮流減衰:',
        eq3L3End: 'z(t_bottom) = D 到達で終了',
        eq3L4: '水中流され:',
        eq3DirBody: '下へ沈める純重量(+ m_eff·g)から水中の抵抗(− 抗力 − 揚力 − ライン抵抗)を引いた値が沈降加速度です。体積(V_tot)が大きい、または潮流が強いほど抵抗が増えて着底時間(t_bottom)と流され距離(driftDist)が伸びます。(円錐ウキ・フロートは水面に残る本体を除き水中仕掛けのみ分離計算します。)',
        eq3V1: '水中沈降仕掛けの質量(kg) · 体積(m³)',
        eq3V2: '水温・塩分・水深別の海水密度 (UNESCO EOS-80)',
        eq3V3: '仕掛け質量から浮力(ρ_w·V_tot)を引いた有効重量',
        eq3V4: '仕掛けが水を押し退けて引き連れる付加質量',
        eq3V5: '沈降を妨げる流体抗力 · エギ等の上向き揚力',
        eq3V6: 'スラックフリーフォール(α=0.15)のライン抗力・たわみ・浮力',
        eq3V7: '表層潮流速度(m/s) · 着水点の海底水深(m)',
        eq3V8: '海底摩擦で深くなるほど流速減衰 (下限 0.05)',
        d2Sea: '海面 (z = 0m)',
        d2W1: '上空の風が強い W(10m)',
        d2W2: '中高度の風',
        d2W3: '海面摩擦で弱い',
        d2Calm: '無風着水点',
        d2Head: '向かい風着水点',
        d2Hoerner1: '空中露出 PEライン抵抗 (Hoerner)',
        d2Hoerner2: '糸が太いほど風に流され飛距離・ドリフト損失が増大',
        ch2B1T: 'ロッドの適正重量と弾性',
        ch2B1B: 'ロッドごとに最もよくしなる適正重量(Wopt)があります。ULロッドに30gを付けたりMHロッドに2gを付けるとエネルギー伝達効率が急落します。',
        ch2B2T: 'PEラインの横風・ガイド摩擦',
        ch2B2B: '仕掛けだけでなくスプールから放出される数十mのライン全体が風を受けます。PE 0.6号から1.0号へ太くなると飛距離が減り横風ドリフトが増えます。',
        ch2B3T: '着水時点(滞空時間)',
        ch2B3B: '仕掛けがロッドを離れ水面に届くまでの時間(約1.5〜4.5秒)です。横風時は滞空時間が長いほどラインが風にさらされ着水点が横へ流れます。',
        ch3Title: '3. 体験型 仕掛け物理ラボ (リアルタイム RK4 シミュレーター)',
        ch3IntroA: '仕掛けや風・潮流の条件を変えてみてください。以下の数値は説明用の例ではなく、実際のExFishアプリが使用する ',
        ch3IntroB: '単一 3D RK4 物理エンジン',
        ch3IntroC: ' が即座に計算した結果です。',
        windLbl: '風',
        headLbl: '向かい風',
        crossLbl: '横風',
        depthLbl: '着水点水深',
        currLbl: '潮流速度',
        svgSurface: '水面 (0m)',
        svgBottom: '海底',
        svgSplash: '着水',
        svgBottomHit: '着底',
        svgDrift: '流され',
        card1: '飛距離 (無風 → 現在)',
        card2: '着水時間 · 横風ドリフト',
        card3: 'スラックフリーフォール着底',
        card4: '潮流ドリフト · 有効重量',
        ch4Title: '4. 水中沈降の原理とExFish実戦運用への活用',
        ch4B1T: 'アルキメデスの浮力と有効重量',
        ch4B1B: 'エギ3.5号(22g)は空中では重いものの、水中では大きな体積(約18.5cm³)分の浮力を受けるため実際に沈める力(有効重量)は約 ',
        ch4B1B2: '3g',
        ch4B1B3: ' に過ぎません。さらに水平揚力が働きゆっくり滑空します。',
        ch4B2T: '鉛メタルジグ単一基準',
        ch4B2B: 'メタルジグは現場で最も普及している ',
        ch4B2B2: '鉛(密度 11.34 g/cm³)',
        ch4B2B3: ' を標準として計算し、素材別の煩雑さを省いています。',
        ch4B3T: '水深別潮流減衰 (1/7乗則)',
        ch4B3B: '海水は海底摩擦により深いほど流速が落ちます。ExFishは表層流速を底まで一律に掛けず水深に応じて減衰させ、現実的な流され距離を算出します。',
        ch4B4T: '実アプリ運用との連携',
        ch4B4B: 'ポイント選択時の飛距離連動 ',
        ch4B4B2: 'スマートズームイン＆キャスト弧',
        ch4B4B3: ' 表示 → 着水点の ',
        ch4B4B4: '水深＋リアルタイム潮位',
        ch4B4B5: ' 照会 → ',
        ch4B4B6: '着水・着底・沈下・ドリフト',
        ch4B4B7: ' および先行照準(Lead-Cast)まで一気通貫で連動します。',
        ch5Title: '5. なぜ現実のすべての変数を計算式に入れなかったのか？',
        ch5Intro: '実際の海は実験室よりはるかに複雑です。それでもExFishが全変数を詰め込まず中核物理法則だけを残したのには明確な理由があります。',
        ch5B1T: '計測不能な現場変数',
        ch5B1B: '1秒単位で変動する突風乱流、波の衝撃、水中の二枚潮や渦、海底の岩や海藻の微細な摩擦は、いかなる気象APIでもリアルタイム計測できません。',
        ch5B2T: '人的要素と入力疲労',
        ch5B2B: 'アングラーの手首スナップ角速度、リールの糸巻き量、キャスト直後のロッド角度まで毎回入力させては、現場でアプリを使うのが煩雑になりすぎます。',
        ch5B3T: '過学習(オーバーフィッティング)の防止',
        ch5B3B: '不確かな推定変数を無理に増やすと特定状況で数値が非現実的に跳ねる逆効果が生じます。支配的な3D RK4物理量だけを単一エンジンに収め、初心者でも一目で仕掛け差を比較できる ',
        ch5B3B2: '一貫した基準値',
        ch5B3B3: ' を提供することが最も実用的です。',
        ch6Title: '参考文献およびデータ出典',
        refs: [
          '大気密度・飽和水蒸気圧: Magnus–Tetens (1930) 公式 / ICAO 標準大気',
          '海上高度別風速分布: Monin–Obukhov / Charnock 海面粗度モデル (z₀ = 0.0002 m)',
          'PEライン空中・水中抗力: S. F. Hoerner, Fluid-Dynamic Drag (円柱交差流抗力係数)',
          'ガイド放出摩擦: Euler–Eytelwein キャプスタン摩擦方程式',
          '海水密度および状態方程式: UNESCO EOS-80 (Millero & Poisson, 1981)',
          '水深別潮流境界層減衰: Prandtl 1/7乗 乱流境界層法則',
          '数値積分法: 4次ルンゲ＝クッタ法 (Runge–Kutta 4th Order, RK4) 連立常微分方程式',
          '現場水深・潮汐・気象データ: Open-Meteo Marine/Forecast API & 沿岸潮汐モデル (韓国域 KHOA 連動)',
        ],
      }
    : isEn
      ? {
          title: 'Physics of Fishing',
          subtitle: 'How rod, rig, wind, and current govern cast distance, splashdown time, and bottom sink time',
          close: 'Close',
          introTitle: 'Introduction: Why Doesn’t a Heavier Rig Always Cast Farther or Sink Faster?',
          introP1: 'On the water, two rigs weighing roughly ',
          introP1B: '20g',
          introP1C: ' can behave completely differently—one sails past 50 m effortlessly while the other stalls in a headwind or drifts mid-water without ever touching bottom. That is because casting and sinking are governed not by weight alone, but by ',
          introP1D: 'aerodynamics and hydrodynamics',
          introP1E: '.',
          introB1T: 'Volume & Air Drag Difference',
          introB1B: 'A compact 30g lead metal jig slices through air past 75 m, whereas a bulky #3.5 egi (22g) tops out around 49 m due to its large body, feathers, and squid hooks.',
          introB2T: 'Real-World Slip Float & Iso Rod Feel',
          introB2B: 'A 5.3 m iso rod is cast with a smooth sweeping push rather than a sharp wrist snap so soft bait does not fly off. Meanwhile, a streamlined acorn slip float has modest drag, so its distance holds up better in headwinds than many expect.',
          introB3T: 'Power of Open-Bail Slack Free-Fall',
          introB3B: 'In a 0.4 m/s current, a 2g jighead on a taut line bows in the flow and hovers mid-depth. Opening the bail for a ',
          introB3B2: 'slack free-fall',
          introB3B3: ' lets the same 2g rig reach a 10 m seabed in roughly 30 seconds.',
          ch1Title: '1. Three Factors Behind ExFish Cast Distance (Gear · Environment · Human)',
          d1Gear: '① Gear',
          d1Gear1: '• Rod elasticity & length (lever arm)',
          d1Gear2: '• PE braid diameter (air & water drag)',
          d1Gear3: '• Lead density & egi/float cross-section',
          d1GearFoot: 'Directly modeled',
          d1Env: '② Environment',
          d1Env1: '• Moist air density (temp & pressure)',
          d1Env2: '• Log-law wind shear W(z)',
          d1Env3: '• Seawater density & depth current',
          d1EnvFoot: 'Live weather & marine API',
          d1Human: '③ Human',
          d1Human1: '• Casting form & wrist snap',
          d1Human2: '• Release angle & alignment error',
          d1Human3: '• Angler build & skill variance',
          d1HumanFoot: 'Not assumed (standard Δθ = 0)',
          d1Bottom: 'ExFish Physics Engine = Gear + Environment integrated via 3D RK4 (human misalignment excluded)',
          humanNoteTitle: 'Key Assumption — Human Factors Are Not Assumed:',
          humanNoteBodyA: 'Rod grip angle, swing plane, and thumbing timing vary enormously from person to person and cast to cast. Modeling those arbitrarily makes it harder for beginners to compare tackle performance, so ExFish computes cast distance from an ',
          humanNoteBodyB: 'idealized, aligned standard cast (Δθ = 0)',
          humanNoteBodyC: '.',
          ch2Title: '2. Airborne Trajectory & ExFish Equations (Distance · Splashdown · Bottom Time)',
          eq1Title: '① Target: Cast Distance (distX) — 3D Ballistics (+x forward, +z upward)',
          eq1L1: 'Launch Speed:',
          eq1L2: 'Horiz. Decel:',
          eq1L3: 'Vert. Accel:',
          eq1L4: 'Altitude Wind:',
          eq1Dir: 'Sign Intuition:',
          eq1DirBody: 'Air drag, line drag, guide friction, and gravity all oppose motion and enter with a minus (−) sign. (Only when a tailwind exceeds rig speed does air drag push forward with a + sign.)',
          eq1V1: 'Rod swing angular velocity (higher → v₀ ↑)',
          eq1V2: 'Rod length & drop length (longer → larger lever)',
          eq1V3: 'exp(−0.18·(ln(m/W_opt))²) — peaks at optimal lure weight',
          eq1V4: '1 + 0.005·(T − 30) — carbon modulus correction',
          eq1V5: 'Rig mass (kg), PE linear density (kg/m), line out (m)',
          eq1V6: '½·ρ_a·CdA·|v_rel|·v_rel (higher volume/headwind → more drag)',
          eq1V7: 'Spool & guide payout friction (Euler–Eytelwein)',
          eq1V8: '10 m reference wind speed (m/s) & sea roughness (0.0002 m)',
          eq2Title: '② Target: Splashdown Time (t_flight) & Crosswind Drift (Δy)',
          eq2Tag: 'RK4 Δt = 0.01s',
          eq2L1: 'Initial Cond:',
          eq2L2: 'Water Impact:',
          eq2L3: 'Crosswind Drift:',
          eq2DirBody: 'Time from release at 38° until gravity (−g) brings the rig to the surface (z = 0). Higher launch speed (v₀) or release height (h_rel) extends flight time, exposing the line to crosswind longer and increasing lateral drift (Δy).',
          eq2V1: 'Exact surface-hit time (linearly interpolated on final step)',
          eq2V2: 'Release height of rod tip above water (m)',
          eq2V3: 'Vertical velocity (+ ascending, − descending)',
          eq2V4: 'Crosswind lateral drift velocity (m/s) & distance (m)',
          eq3Title: '③ Target: Bottom Time (t_bottom) & Subsurface Drift (+z downward)',
          eq3Tag: 'simulateSink3D · Δt = 0.025s',
          eq3L1: 'Effective Mass:',
          eq3L2: 'Sink Accel:',
          eq3L3: 'Current Decay:',
          eq3L3End: 'stops when z(t_bottom) = D',
          eq3L4: 'Subsurface Drift:',
          eq3DirBody: 'Net downward weight (+ m_eff·g) minus water drag, lift, and line drag yields sink acceleration. Larger volume (V_tot) or stronger current increases drag, extending bottom time and drift. (For floats/bombardas, only the submerged terminal mass and volume are integrated.)',
          eq3V1: 'Submerged rig mass (kg) & volume (m³)',
          eq3V2: 'Seawater density by temp, salinity, depth (UNESCO EOS-80)',
          eq3V3: 'Rig mass minus buoyancy (ρ_w·V_tot)',
          eq3V4: 'Hydrodynamic added mass carried by the rig',
          eq3V5: 'Water drag resisting descent & upward lift (e.g. egi)',
          eq3V6: 'Slack free-fall (α=0.15) line drag, bowing, and buoyancy',
          eq3V7: 'Surface current velocity (m/s) & landing depth (m)',
          eq3V8: 'Bottom-friction decay with depth (floor 0.05)',
          d2Sea: 'Sea Surface (z = 0m)',
          d2W1: 'Stronger upper wind W(10m)',
          d2W2: 'Mid-altitude wind',
          d2W3: 'Slower near surface (friction)',
          d2Calm: 'Calm Splashdown',
          d2Head: 'Headwind Splashdown',
          d2Hoerner1: 'Airborne PE Line Drag (Hoerner)',
          d2Hoerner2: 'Thicker braid catches more wind → less distance & more drift',
          ch2B1T: 'Rod Optimal Weight & Elasticity',
          ch2B1B: 'Every rod has an optimal loading weight (Wopt). Casting 30g on a UL rod or 2g on an MH rod sharply reduces energy transfer efficiency.',
          ch2B2T: 'PE Braid Crosswind & Guide Friction',
          ch2B2B: 'Not just the lure—tens of meters of trailing line catch the wind in midair. Stepping from PE #0.6 up to #1.0 cuts distance and widens crosswind drift.',
          ch2B3T: 'Splashdown Time (Flight Duration)',
          ch2B3B: 'Time from release to water impact (~1.5–4.5 s). Longer hang time in a crosswind lets the wind push the line bow farther off target.',
          ch3Title: '3. Interactive Rig Physics Lab (Live 3D RK4 Simulator)',
          ch3IntroA: 'Adjust rig, wind, depth, and current below. These values are computed live by the exact same ',
          ch3IntroB: 'single 3D RK4 physics engine',
          ch3IntroC: ' powering ExFish.',
          windLbl: 'Wind',
          headLbl: 'Headwind',
          crossLbl: 'Crosswind',
          depthLbl: 'Landing Depth',
          currLbl: 'Current Speed',
          svgSurface: 'Surface (0m)',
          svgBottom: 'Bottom',
          svgSplash: 'Splash',
          svgBottomHit: 'Bottom',
          svgDrift: 'Drift',
          card1: 'Cast Dist (Calm → Now)',
          card2: 'Splashdown · Crosswind',
          card3: 'Slack Free-Fall Bottom',
          card4: 'Current Drift · Eff. Mass',
          ch4Title: '4. Underwater Sinking & Real-World App Integration',
          ch4B1T: 'Archimedes Buoyancy & Effective Mass',
          ch4B1B: 'A #3.5 egi weighs 22g in air, yet its ~18.5 cm³ volume displaces water so its net sinking force (effective mass) is only about ',
          ch4B1B2: '3g',
          ch4B1B3: ', allowing a slow, enticing glide.',
          ch4B2T: 'Lead Metal Jig Standard',
          ch4B2B: 'Metal jigs use ',
          ch4B2B2: 'lead density (11.34 g/cm³)',
          ch4B2B3: '—the most common field standard—keeping calculations clean and consistent.',
          ch4B3T: 'Depth Current Attenuation (1/7 Power Law)',
          ch4B3B: 'Seabed friction slows current near the bottom. ExFish attenuates flow with depth instead of applying full surface current all the way down.',
          ch4B4T: 'End-to-End App Workflow',
          ch4B4B: 'Selecting a spot triggers ',
          ch4B4B2: 'Smart Zoom-In & Cast Arc',
          ch4B4B3: ' → landing-point ',
          ch4B4B4: 'Depth + Live Tide',
          ch4B4B5: ' lookup → ',
          ch4B4B6: 'Splashdown, Bottom Time, Sink Rate & Drift',
          ch4B4B7: ' plus Lead-Cast aim guidance in one unified flow.',
          ch5Title: '5. Why Not Include Every Real-World Variable in the Equations?',
          ch5Intro: 'The real ocean is far more chaotic than a laboratory. There are clear engineering reasons ExFish focuses on dominant physical laws:',
          ch5B1T: 'Unmeasurable Micro-Turbulence',
          ch5B1B: 'Second-by-second wind gusts, wave impacts, two-layer shear currents, eddies, and seabed weed/rock snagging cannot be measured in real time by any weather API.',
          ch5B2T: 'Human Variance & Input Fatigue',
          ch5B2B: 'Forcing anglers to enter wrist angular velocity, spool fill ratio, and post-cast rod elevation on every cast would ruin usability on the water.',
          ch5B3T: 'Preventing Overfitting',
          ch5B3B: 'Adding uncertain guessed parameters causes unrealistic swings. Keeping only dominant 3D RK4 physics gives beginners a ',
          ch5B3B2: 'consistent, comparable baseline',
          ch5B3B3: ' across rigs.',
          ch6Title: 'References & Data Sources',
          refs: [
            'Air Density & Vapor Pressure: Magnus–Tetens (1930) / ICAO Standard Atmosphere',
            'Marine Wind Profile: Monin–Obukhov / Charnock sea roughness model (z₀ = 0.0002 m)',
            'PE Line Air & Water Drag: S. F. Hoerner, Fluid-Dynamic Drag (cross-flow cylinder drag)',
            'Guide Payout Friction: Euler–Eytelwein capstan friction equation',
            'Seawater Density Equation of State: UNESCO EOS-80 (Millero & Poisson, 1981)',
            'Current Boundary-Layer Decay: Prandtl 1/7-power turbulent boundary layer law',
            'Numerical Integration: 4th-Order Runge–Kutta (RK4) coupled ODE solver',
            'Bathymetry, Tide & Weather Data: Open-Meteo Marine/Forecast API & coastal tide models (KHOA for Korea)',
          ],
        }
      : {
          title: '낚시의 물리학',
          subtitle: '낚싯대·채비·바람·조류가 만드는 비거리, 착수 시간, 착저 시간의 원리',
          close: '닫기',
          introTitle: '들어가며: 왜 무거운 채비가 항상 멀리 날아가고 빨리 가라앉지 않을까?',
          introP1: '현장에서 낚시를 하다 보면 같은 ',
          introP1B: '20g 안팎의 채비',
          introP1C: '라도 어떤 날은 50m 이상 쭉 뻗어 나가는 반면, 어떤 채비는 맞바람에 맥없이 떨어지거나 조류에 떠밀려 바닥을 찍지 못합니다. 이는 낚시가 단순한 무게 싸움이 아니라 ',
          introP1D: '공기역학과 유체역학',
          introP1E: '의 영역이기 때문입니다.',
          introB1T: '체적과 공기저항의 차이',
          introB1B: '같은 22~30g이라도 납 메탈지그는 부피가 작고 매끈해 공기 벽을 뚫고 75m 넘게 날아가지만, 부피가 큰 에기 3.5호(22g)는 날개와 바늘 저항 때문에 약 49m 수준에 머뭅니다.',
          introB2T: '구멍찌 릴찌대의 실제 현장 감각',
          introB2B: '5.3m 갯바위 릴찌대는 루어대처럼 손목 스냅으로 강하게 채면 미끼(크릴)가 이탈하므로 부드럽게 밀어 던집니다. 반면 유선형 도토리 구멍찌 자체는 공기저항이 과도하게 크지 않아, 맞바람에서도 비거리가 급격히 무너지지 않습니다.',
          introB3T: '베일을 여는 슬랙 프리폴의 힘',
          introB3B: '0.4m/s 조류가 흐를 때 2g 지그헤드는 원줄을 잡은 채(텐션 폴) 가라앉히면 물살에 원줄이 휘어져 중간 수심에 떠버립니다. 하지만 베일을 열어 원줄을 풀어주는 ',
          introB3B2: '슬랙 프리폴',
          introB3B3: '을 쓰면 수심 10m 바닥까지 약 30초 만에 안착합니다.',
          ch1Title: '1. ExFish가 비거리를 계산하는 3요소 (채비 · 환경 · 인간)',
          d1Gear: '① 채비 (Gear)',
          d1Gear1: '• 로드 탄성 · 길이 (레버 암)',
          d1Gear2: '• PE 합사 직경 (공기·물 저항)',
          d1Gear3: '• 납 비중 · 에기/찌 단면적',
          d1GearFoot: '계산에 직접 반영',
          d1Env: '② 환경 (Environment)',
          d1Env1: '• 습윤 공기 밀도 (기온·기압)',
          d1Env2: '• 고도별 대수 풍속 경사 W(z)',
          d1Env3: '• 해수 밀도 · 수심별 조류',
          d1EnvFoot: '실시간 기상·해양 API 연동',
          d1Human: '③ 인간 (Human)',
          d1Human1: '• 캐스팅 폼 · 손목 스냅',
          d1Human2: '• 발사 각도 · 로드 정렬 오차',
          d1Human3: '• 개인별 체격 · 숙련도 편차',
          d1HumanFoot: '개인차 미가정 (표준 정렬 고정)',
          d1Bottom: 'ExFish 물리 엔진 = 채비 + 환경 데이터를 3D RK4 방정식으로 적분 (인간 오정렬 제외)',
          humanNoteTitle: '중요한 전제 — 인간 요소는 가정하지 않습니다:',
          humanNoteBodyA: '낚싯대를 쥔 각도, 스윙 궤적, 릴링과 서밍 타이밍 같은 인간 요소는 사람마다 그리고 던질 때마다 편차가 매우 큽니다. 이를 복잡하게 가정하면 오히려 초보자가 채비 본연의 성능을 이해하기 어려워지므로, ExFish에서는 ',
          humanNoteBodyB: '로드를 목표 방향으로 정확히 정렬한 이상적인 표준 캐스팅(Δθ = 0)',
          humanNoteBodyC: '을 기준으로 비거리를 계산합니다.',
          ch2Title: '2. 공중 탄도와 ExFish 계산 수식 (비거리 · 착수 시간 · 착저 시간)',
          eq1Title: '① 목표값: 비거리 (distX) — 공중 3D 탄도 (앞쪽 +x, 위쪽 +z)',
          eq1L1: '발사 초속:',
          eq1L2: '수평 감속:',
          eq1L3: '수직 가속:',
          eq1L4: '고도 바람:',
          eq1Dir: '방향 직관:',
          eq1DirBody: '출발 후 채비와 원줄을 가로막는 힘(공기저항·원줄저항·가이드마찰)과 아래로 당기는 중력은 모두 빼기(−)로 작용해 속도를 줄입니다. (순풍이 채비보다 빠를 때만 공기저항이 뒤에서 밀어주는 + 힘이 됩니다.)',
          eq1V1: '로드 스윙 각속도 (클수록 v₀ ↑)',
          eq1V2: '로드 길이·드롭 길이 (길수록 회전 반경 ↑)',
          eq1V3: 'exp(−0.18·(ln(m/W_opt))²) — 적정 무게일 때 최대',
          eq1V4: '1 + 0.005·(T − 30) — 로드 카본 탄성 보정',
          eq1V5: '채비 질량(kg)·합사 선밀도(kg/m)·풀린 줄 길이(m)',
          eq1V6: '½·ρ_a·CdA·|v_rel|·v_rel (부피·맞바람 ↑ → 감속 ↑)',
          eq1V7: '스풀·가이드 방출 마찰 장력 (Euler–Eytelwein)',
          eq1V8: '10m 기준 풍속(m/s) · 해상 거칠기(0.0002m)',
          eq2Title: '② 목표값: 착수 시간 (t_flight) 및 횡풍 표류 (Δy)',
          eq2Tag: 'RK4 Δt = 0.01초',
          eq2L1: '초기 조건:',
          eq2L2: '수면 도달:',
          eq2L3: '횡풍 표류:',
          eq2DirBody: '38° 각도로 솟아오른 채비가 중력(−g)으로 떨어져 수면(z = 0)에 닿을 때까지의 시간입니다. 초속(v₀)이나 발사 높이(h_rel)가 커지면 체공 시간(t_flight)이 길어지고, 원줄이 횡풍에 더 오래 노출되어 옆으로 밀리는 거리(Δy)도 커집니다.',
          eq2V1: '수면(z = 0)에 닿는 순간 (마지막 스텝 선형 보간)',
          eq2V2: '릴리즈 높이 (로드 끝단 수면 위 높이, m)',
          eq2V3: '수직 속도 (상승 시 +, 하강 시 −)',
          eq2V4: '횡풍에 의해 측면으로 밀리는 속도(m/s) 및 거리(m)',
          eq3Title: '③ 목표값: 착저 시간 (t_bottom) 및 수중 흘림 (아래쪽 수심 +z)',
          eq3Tag: 'simulateSink3D · Δt = 0.025초',
          eq3L1: '유효 중량:',
          eq3L2: '침강 가속:',
          eq3L3: '조류 감쇠:',
          eq3L3End: 'z(t_bottom) = D 도달 시 종료',
          eq3L4: '수중 흘림:',
          eq3DirBody: '아래로 가라앉히는 순수 무게(+ m_eff·g)에서 물속 저항(− 항력 − 양력 − 원줄저항)을 뺀 값이 침강 가속도입니다. 부피(V_tot)가 크거나 조류가 세면 저항이 커져 착저 시간(t_bottom)과 흘림 거리(driftDist)가 늘어납니다. (구멍찌·던질찌는 수면에 남는 찌를 제외하고 수중 채비 질량·부피만 분리 계산합니다.)',
          eq3V1: '수중 침강 채비의 질량(kg) · 부피(m³)',
          eq3V2: '수온·염분·수심별 해수 밀도 (UNESCO EOS-80)',
          eq3V3: '채비 무게에서 부력(ρ_w·V_tot)을 뺀 유효 중량',
          eq3V4: '채비가 물을 밀며 함께 끌고 가는 부가질량',
          eq3V5: '침강을 막는 물 저항 · 에기 등의 상향 양력',
          eq3V6: '슬랙 프리폴(α=0.15) 원줄 항력·조류 보잉·부력',
          eq3V7: '표층 조류 유속(m/s) · 착수점 바닥 수심(m)',
          eq3V8: '바닥 마찰로 깊어질수록 유속 감소 (하한 0.05)',
          d2Sea: '해수면 (z = 0m)',
          d2W1: '상공 바람 강함 W(10m)',
          d2W2: '중간 고도 바람',
          d2W3: '수면 마찰로 약함',
          d2Calm: '무풍 착수점',
          d2Head: '맞바람 착수점',
          d2Hoerner1: '공중 노출 PE 합사 저항 (Hoerner)',
          d2Hoerner2: '실이 굵을수록 바람에 밀려 비거리·표류 손실 증가',
          ch2B1T: '로드 적정 무게와 탄성',
          ch2B1B: '낚싯대마다 가장 잘 휘어지는 적정 무게(Wopt)가 있습니다. UL대에 30g을 달거나 MH대에 2g을 달면 에너지 전달 효율이 급감합니다.',
          ch2B2T: '합사(PE)의 횡풍·가이드 마찰',
          ch2B2B: '채비만 공기를 가르는 것이 아니라, 스풀에서 풀려나가는 수십 미터의 원줄 전체가 바람을 맞습니다. 그래서 합사가 0.6호에서 1.0호로 굵어지면 비거리가 줄고 횡풍 편류가 커집니다.',
          ch2B3T: '착수 시점(비행 시간)',
          ch2B3B: '채비가 로드를 떠나 수면에 닿을 때까지 걸리는 시간(약 1.5~4.5초)입니다. 횡풍이 불 때 이 비행 시간이 길수록 원줄이 바람에 더 오래 노출되어 착수점이 옆으로 밀립니다.',
          ch3Title: '3. 직접 해보는 채비 물리 실험실 (실시간 RK4 시뮬레이터)',
          ch3IntroA: '채비와 바람·조류 조건을 바꿔 보세요. 아래 수치는 설명용 예시가 아니라 실제 ExFish 앱이 사용하는 ',
          ch3IntroB: '단일 3D RK4 물리 엔진',
          ch3IntroC: '이 즉시 계산한 결과입니다.',
          windLbl: '바람',
          headLbl: '맞바람',
          crossLbl: '횡풍',
          depthLbl: '착수점 수심',
          currLbl: '조류 유속',
          svgSurface: '수면 (0m)',
          svgBottom: '바닥',
          svgSplash: '착수',
          svgBottomHit: '안착',
          svgDrift: '흘림',
          card1: '비거리 (무풍 → 현재)',
          card2: '착수 시점 · 횡풍 표류',
          card3: '슬랙 프리폴 안착',
          card4: '조류 흘림 · 유효중량',
          ch4Title: '4. 물속 침강 원리와 ExFish 실전 운영 활용',
          ch4B1T: '아르키메데스 부력과 유효 중량',
          ch4B1B: '에기 3.5호(22g)는 공기 중에서 무겁지만, 물속에서는 큰 부피(약 18.5cm³)만큼 부력을 받아 실제 가라앉히는 힘(유효 중량)은 약 ',
          ch4B1B2: '3g',
          ch4B1B3: '에 불과합니다. 여기에 수평 양력이 작용해 천천히 활공합니다.',
          ch4B2T: '납 메탈지그 단일 기준',
          ch4B2B: '메탈지그는 현장에서 가장 널리 쓰이는 ',
          ch4B2B2: '납(밀도 11.34 g/cm³)',
          ch4B2B3: '을 표준으로 계산해 소재별 복잡도를 줄였습니다.',
          ch4B3T: '수심별 조류 감쇠 (1/7승 법칙)',
          ch4B3B: '바닷물은 바닥 마찰 때문에 수심이 깊어질수록 유속이 느려집니다. ExFish는 표층 유속을 바닥까지 똑같이 곱하지 않고 수심에 따라 감쇠시켜 현실적인 흘림 거리를 계산합니다.',
          ch4B4T: '실제 앱 운영 연결',
          ch4B4B: '포인트 선택 시 비거리에 맞춘 ',
          ch4B4B2: '스마트 줌인 & 캐스팅 아크',
          ch4B4B3: ' 표시 → 착수 지점의 ',
          ch4B4B4: 'KHOA 150m 격자 수심 + 실시간 조위',
          ch4B4B5: ' 조회 → ',
          ch4B4B6: '착수·안착·하강·흘림',
          ch4B4B7: ' 및 선행 조준 방향(Lead-Cast)까지 한 번에 연결됩니다.',
          ch5Title: '5. 왜 현실의 모든 변수를 계산식에 다 넣을 수 없었을까?',
          ch5Intro: '실제 바다는 실험실보다 훨씬 복잡합니다. 그럼에도 ExFish가 모든 변수를 다 넣지 않고 핵심 물리 법칙만 남긴 데에는 분명한 이유가 있습니다.',
          ch5B1T: '측정 불가능한 현장 변수',
          ch5B1B: '1초 단위로 변하는 돌풍 난류, 파도 충격, 수중 2단 조류와 와류, 해저 바위나 해초의 미세한 마찰은 어떤 기상 API로도 실시간 계측할 수 없습니다.',
          ch5B2T: '인간 요소와 입력 피로',
          ch5B2B: '낚시인의 손목 스냅 각속도, 릴 스풀의 권사량, 캐스팅 직후 로드를 세우는 각도까지 매번 입력하게 만들면, 낚시터 현장에서 앱을 쓰기가 너무 번거로워집니다.',
          ch5B3T: '과적합(Overfitting) 방지',
          ch5B3B: '불확실한 추정 변수를 억지로 많이 넣으면 오히려 특정 상황에서 숫자가 비현실적으로 튀는 역효과가 납니다. 가장 지배적인 3D RK4 핵심 물리량만 단일 엔진에 담아, 초보자도 한눈에 채비 간 차이를 비교할 수 있는 ',
          ch5B3B2: '일관된 기준값',
          ch5B3B3: '을 제공하는 것이 훨씬 실용적입니다.',
          ch6Title: '참고 문헌 및 데이터 출처',
          refs: [
            '대기 밀도 및 포화수증기압: Magnus–Tetens (1930) 공식 / ICAO 표준 대기',
            '해상 고도별 풍속 분포: Monin–Obukhov / Charnock 해상 거칠기 모델 (z₀ = 0.0002 m)',
            'PE 합사 공중·수중 항력: S. F. Hoerner, Fluid-Dynamic Drag (원통 교차유동 항력 계수)',
            '가이드 방출 마찰: Euler–Eytelwein 캡스턴 마찰 방정식',
            '해수 밀도 및 상태방정식: UNESCO EOS-80 (Millero & Poisson, 1981)',
            '수심별 조류 경계층 감쇠: Prandtl 1/7승 난류 경계층 법칙',
            '수치 적분 해법: 4차 룬게-쿠타(Runge–Kutta 4th Order, RK4) 연성 상미분방정식',
            '현장 수심·조석·기상 데이터: 국립해양조사원(KHOA) 바다누리 해양정보 & Open-Meteo Marine/Forecast API',
          ],
        };

  // SVG 궤적 비율 계산
  const maxChartDist = 90;
  const calmX = Math.min(270, 20 + (simResult.calmCast.distX / maxChartDist) * 240);
  const windX = Math.min(270, 20 + (simResult.windCast.distX / maxChartDist) * 240);
  const apexY = Math.max(18, 92 - (simResult.windCast.maxZ / 22) * 68);
  const seaY = 98;
  const bottomY = Math.min(168, seaY + (depthM / 20) * 65);
  const driftPx = Math.min(45, (simResult.sink.driftDist / 25) * 45);

  return createPortal(
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <div className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <header className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 bg-[#0F172A]">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white truncate">{L.title}</h2>
            <p className="text-xs sm:text-[13px] text-slate-400 truncate mt-0.5">{L.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 text-xs font-semibold transition cursor-pointer shrink-0 flex items-center gap-1"
            aria-label={L.close}
          >
            <X size={14} />
            <span>{L.close}</span>
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-7 text-slate-300 text-[15.5px] sm:text-[16px] leading-[1.75] tracking-[-0.01em]">
          {/* 들어가며 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              {L.introTitle}
            </h3>
            <p className="text-slate-300">
              {L.introP1}
              <strong className="text-white">{L.introP1B}</strong>
              {L.introP1C}
              <strong className="text-sky-300">{L.introP1D}</strong>
              {L.introP1E}
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
              <li><strong className="text-white">{L.introB1T}</strong>: {L.introB1B}</li>
              <li><strong className="text-white">{L.introB2T}</strong>: {L.introB2B}</li>
              <li>
                <strong className="text-white">{L.introB3T}</strong>: {L.introB3B}
                <strong className="text-emerald-300">{L.introB3B2}</strong>
                {L.introB3B3}
              </li>
            </ul>
          </section>

          {/* 1장: 비거리 결정 3요소 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              {L.ch1Title}
            </h3>

            <div className="bg-[#111B2E] border border-slate-700/60 rounded-xl p-3">
              <svg viewBox="0 0 600 175" className="w-full h-auto" role="img" aria-label={L.ch1Title}>
                <rect x="12" y="18" width="175" height="118" rx="12" fill="#0F172A" stroke="#38BDF8" strokeWidth="1.5" />
                <text x="99" y="42" textAnchor="middle" fill="#38BDF8" fontSize="13" fontWeight="700">{L.d1Gear}</text>
                <text x="99" y="66" textAnchor="middle" fill="#CBD5E1" fontSize="10.5">{L.d1Gear1}</text>
                <text x="99" y="86" textAnchor="middle" fill="#CBD5E1" fontSize="10.5">{L.d1Gear2}</text>
                <text x="99" y="106" textAnchor="middle" fill="#CBD5E1" fontSize="10.5">{L.d1Gear3}</text>
                <text x="99" y="124" textAnchor="middle" fill="#7DD3FC" fontSize="10">{L.d1GearFoot}</text>

                <rect x="212" y="18" width="175" height="118" rx="12" fill="#0F172A" stroke="#34D399" strokeWidth="1.5" />
                <text x="299" y="42" textAnchor="middle" fill="#34D399" fontSize="13" fontWeight="700">{L.d1Env}</text>
                <text x="299" y="66" textAnchor="middle" fill="#CBD5E1" fontSize="10.5">{L.d1Env1}</text>
                <text x="299" y="86" textAnchor="middle" fill="#CBD5E1" fontSize="10.5">{L.d1Env2}</text>
                <text x="299" y="106" textAnchor="middle" fill="#CBD5E1" fontSize="10.5">{L.d1Env3}</text>
                <text x="299" y="124" textAnchor="middle" fill="#6EE7B7" fontSize="10">{L.d1EnvFoot}</text>

                <rect x="412" y="18" width="175" height="118" rx="12" fill="#0F172A" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="5 3" />
                <text x="499" y="42" textAnchor="middle" fill="#E2E8F0" fontSize="13" fontWeight="700">{L.d1Human}</text>
                <text x="499" y="66" textAnchor="middle" fill="#94A3B8" fontSize="10.5">{L.d1Human1}</text>
                <text x="499" y="86" textAnchor="middle" fill="#94A3B8" fontSize="10.5">{L.d1Human2}</text>
                <text x="499" y="106" textAnchor="middle" fill="#94A3B8" fontSize="10.5">{L.d1Human3}</text>
                <text x="499" y="124" textAnchor="middle" fill="#FBBF24" fontSize="9.5">{L.d1HumanFoot}</text>

                <text x="300" y="162" textAnchor="middle" fill="#94A3B8" fontSize="10.5">
                  {L.d1Bottom}
                </text>
              </svg>
            </div>

            <div className="bg-[#111B2E] border-l-4 border-amber-400 rounded-r-xl p-3 text-sm text-slate-200">
              <strong className="text-amber-300">{L.humanNoteTitle}</strong><br />
              {L.humanNoteBodyA}
              <strong className="text-white">{L.humanNoteBodyB}</strong>
              {L.humanNoteBodyC}
            </div>
          </section>

          {/* 2장: 공중 탄도 & 수식 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              {L.ch2Title}
            </h3>

            <div className="grid grid-cols-1 gap-4">
              {/* 1. 비거리 */}
              <div className="p-4 bg-[#1E293B] border-t-[2.5px] border-sky-400 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[14px] sm:text-[14.5px] font-bold text-sky-300">{L.eq1Title}</span>
                  <span className="text-[11.5px] text-slate-400 font-mono">simulateCast3D</span>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-3 border border-slate-800 font-mono text-[13px] sm:text-[13.5px] text-white space-y-1.5 overflow-x-auto">
                  <div><span className="text-sky-300">{L.eq1L1}</span> v₀ = ω_cast × (0.72·L_rod + 0.65·L_drop) × η_load × η_mod ÷ (1 + 3.2·m)</div>
                  <div><span className="text-sky-300">{L.eq1L2}</span> a_x = ( − F_air,x − F_line,x − T_guide,x ) ÷ (m + 0.33·λ·s)</div>
                  <div><span className="text-sky-300">{L.eq1L3}</span> a_z = ( − (m + 0.5·λ·s)·g − F_air,z − F_line,z − T_guide,z ) ÷ (m + 0.33·λ·s)</div>
                  <div><span className="text-sky-300">{L.eq1L4}</span> W(z) = W₁₀ × ln(z / z₀) ÷ ln(10 / z₀) &nbsp;→&nbsp; <span className="text-emerald-300">distX = ∫₀^t_flight v_x(t) dt</span></div>
                </div>
                <div className="text-[13.5px] text-sky-200 bg-sky-500/10 border-l-2 border-sky-400 px-3 py-1.5">
                  <strong>{L.eq1Dir}</strong> {L.eq1DirBody}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[13.5px] text-slate-300">
                  <div><code className="font-mono text-sky-200">ω_cast</code> : {L.eq1V1}</div>
                  <div><code className="font-mono text-sky-200">L_rod, L_drop</code> : {L.eq1V2}</div>
                  <div><code className="font-mono text-sky-200">η_load</code> : {L.eq1V3}</div>
                  <div><code className="font-mono text-sky-200">η_mod</code> : {L.eq1V4}</div>
                  <div><code className="font-mono text-sky-200">m, λ, s</code> : {L.eq1V5}</div>
                  <div><code className="font-mono text-sky-200">F_air</code> : {L.eq1V6}</div>
                  <div><code className="font-mono text-sky-200">T_guide</code> : {L.eq1V7}</div>
                  <div><code className="font-mono text-sky-200">W₁₀, z₀</code> : {L.eq1V8}</div>
                </div>
              </div>

              {/* 2. 착수 시간 */}
              <div className="p-4 bg-[#1E293B] border-t-[2.5px] border-amber-400 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[14px] sm:text-[14.5px] font-bold text-amber-300">{L.eq2Title}</span>
                  <span className="text-[11.5px] text-slate-400 font-mono">{L.eq2Tag}</span>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-3 border border-slate-800 font-mono text-[13px] sm:text-[13.5px] text-white space-y-1.5 overflow-x-auto">
                  <div><span className="text-amber-300">{L.eq2L1}</span> z(0) = h_rel, &nbsp;v_z(0) = v₀·sin(38°), &nbsp;v_x(0) = v₀·cos(38°)</div>
                  <div><span className="text-amber-300">{L.eq2L2}</span> z(t_flight) = h_rel + ∫₀^t_flight v_z(t) dt = 0</div>
                  <div><span className="text-amber-300">{L.eq2L3}</span> Δy = ∫₀^t_flight v_y(t) dt</div>
                </div>
                <div className="text-[13.5px] text-amber-200 bg-amber-500/10 border-l-2 border-amber-400 px-3 py-1.5">
                  <strong>{L.eq1Dir}</strong> {L.eq2DirBody}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[13.5px] text-slate-300">
                  <div><code className="font-mono text-amber-200">t_flight</code> : {L.eq2V1}</div>
                  <div><code className="font-mono text-amber-200">h_rel</code> : {L.eq2V2}</div>
                  <div><code className="font-mono text-amber-200">v_z(t)</code> : {L.eq2V3}</div>
                  <div><code className="font-mono text-amber-200">v_y(t), Δy</code> : {L.eq2V4}</div>
                </div>
              </div>

              {/* 3. 착저 시간 */}
              <div className="p-4 bg-[#1E293B] border-t-[2.5px] border-emerald-400 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[14px] sm:text-[14.5px] font-bold text-emerald-300">{L.eq3Title}</span>
                  <span className="text-[11.5px] text-slate-400 font-mono">{L.eq3Tag}</span>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-3 border border-slate-800 font-mono text-[13px] sm:text-[13.5px] text-white space-y-1.5 overflow-x-auto">
                  <div><span className="text-emerald-300">{L.eq3L1}</span> m_eff = m_tot − ρ_w(T, S, z) × V_tot</div>
                  <div><span className="text-emerald-300">{L.eq3L2}</span> a_z = ( + m_eff·g − F_drag − F_lift − F_line ) ÷ (m_tot + 0.5·ρ_w·V_tot)</div>
                  <div><span className="text-emerald-300">{L.eq3L3}</span> U(z) = U_surf × (1 − z / D)^(1/7) &nbsp;→&nbsp; <span className="text-sky-300">{L.eq3L3End}</span></div>
                  <div><span className="text-emerald-300">{L.eq3L4}</span> driftDist = √( x(t_bottom)² + y(t_bottom)² )</div>
                </div>
                <div className="text-[13.5px] text-emerald-200 bg-emerald-500/10 border-l-2 border-emerald-400 px-3 py-1.5">
                  <strong>{L.eq1Dir}</strong> {L.eq3DirBody}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[13.5px] text-slate-300">
                  <div><code className="font-mono text-emerald-200">m_tot, V_tot</code> : {L.eq3V1}</div>
                  <div><code className="font-mono text-emerald-200">ρ_w(T, S, z)</code> : {L.eq3V2}</div>
                  <div><code className="font-mono text-emerald-200">m_eff</code> : {L.eq3V3}</div>
                  <div><code className="font-mono text-emerald-200">0.5·ρ_w·V_tot</code> : {L.eq3V4}</div>
                  <div><code className="font-mono text-emerald-200">F_drag, F_lift</code> : {L.eq3V5}</div>
                  <div><code className="font-mono text-emerald-200">F_line</code> : {L.eq3V6}</div>
                  <div><code className="font-mono text-emerald-200">U_surf, D</code> : {L.eq3V7}</div>
                  <div><code className="font-mono text-emerald-200">(1 − z/D)^(1/7)</code> : {L.eq3V8}</div>
                </div>
              </div>
            </div>

            {/* SVG 일러스트레이션 2 */}
            <div className="bg-[#111B2E] border border-slate-700/60 rounded-xl p-3">
              <svg viewBox="0 0 600 185" className="w-full h-auto" role="img" aria-label={L.ch2Title}>
                <line x1="20" y1="150" x2="580" y2="150" stroke="#0284C7" strokeWidth="2" />
                <text x="572" y="167" textAnchor="end" fill="#38BDF8" fontSize="10">{L.d2Sea}</text>

                <line x1="540" y1="40" x2="440" y2="40" stroke="#F87171" strokeWidth="2" />
                <polygon points="440,40 448,36 448,44" fill="#F87171" />
                <text x="545" y="44" fill="#FCA5A5" fontSize="9.5">{L.d2W1}</text>

                <line x1="540" y1="95" x2="475" y2="95" stroke="#F87171" strokeWidth="1.5" opacity="0.8" />
                <polygon points="475,95 482,91 482,99" fill="#F87171" opacity="0.8" />
                <text x="545" y="99" fill="#FCA5A5" fontSize="9.5">{L.d2W2}</text>

                <line x1="540" y1="136" x2="505" y2="136" stroke="#F87171" strokeWidth="1.2" opacity="0.6" />
                <polygon points="505,136 511,133 511,139" fill="#F87171" opacity="0.6" />
                <text x="545" y="140" fill="#FCA5A5" fontSize="9.5">{L.d2W3}</text>

                <line x1="45" y1="150" x2="72" y2="105" stroke="#E2E8F0" strokeWidth="3" strokeLinecap="round" />
                <path d="M 72 105 Q 230 10 385 150" fill="none" stroke="#38BDF8" strokeWidth="2.5" />
                <path d="M 72 105 Q 200 35 320 150" fill="none" stroke="#FBBF24" strokeWidth="2" strokeDasharray="5 4" />

                <circle cx="385" cy="150" r="4.5" fill="#38BDF8" />
                <text x="385" y="167" textAnchor="middle" fill="#7DD3FC" fontSize="10.5" fontWeight="700">{L.d2Calm}</text>

                <circle cx="320" cy="150" r="4.5" fill="#FBBF24" />
                <text x="320" y="167" textAnchor="middle" fill="#FCD34D" fontSize="10.5" fontWeight="700">{L.d2Head}</text>

                <text x="200" y="42" fill="#E2E8F0" fontSize="11" fontWeight="600">{L.d2Hoerner1}</text>
                <text x="200" y="57" fill="#94A3B8" fontSize="9.5">{L.d2Hoerner2}</text>
              </svg>
            </div>

            <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
              <li><strong className="text-white">{L.ch2B1T}</strong>: {L.ch2B1B}</li>
              <li><strong className="text-white">{L.ch2B2T}</strong>: {L.ch2B2B}</li>
              <li><strong className="text-white">{L.ch2B3T}</strong>: {L.ch2B3B}</li>
            </ul>
          </section>

          {/* 3장: 인터랙티브 물리 실험실 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-emerald-300 border-b border-slate-700/80 pb-2">
              {L.ch3Title}
            </h3>
            <p className="text-[15px] sm:text-[15.5px] text-slate-300">
              {L.ch3IntroA}
              <strong className="text-white">{L.ch3IntroB}</strong>
              {L.ch3IntroC}
            </p>

            <div className="bg-[#111B2E] border border-emerald-500/35 rounded-xl p-3.5 space-y-3.5">
              <div className="flex flex-wrap gap-1.5">
                {SIM_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPresetId(p.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                      presetId === p.id
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60'
                        : 'bg-[#0F172A] text-slate-300 border-slate-700/60 hover:bg-slate-800'
                    }`}
                  >
                    <div>{p.labels[uiLocale]}</div>
                    <div className="text-[10px] font-normal text-slate-400">{p.subs[uiLocale]}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="bg-[#0F172A] rounded-lg p-2.5 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300 font-semibold">{L.windLbl} ({windSpeed} m/s)</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setWindType('HEAD')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          windType === 'HEAD' ? 'bg-sky-500/25 text-sky-300' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {L.headLbl}
                      </button>
                      <button
                        type="button"
                        onClick={() => setWindType('CROSS')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          windType === 'CROSS' ? 'bg-amber-500/25 text-amber-300' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {L.crossLbl}
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={0.5}
                    value={windSpeed}
                    onChange={(e) => setWindSpeed(Number(e.target.value))}
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                </div>

                <div className="bg-[#0F172A] rounded-lg p-2.5 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300 font-semibold">{L.depthLbl}</span>
                    <span className="text-sky-300 font-mono font-bold">{depthM} m</span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={20}
                    step={1}
                    value={depthM}
                    onChange={(e) => setDepthM(Number(e.target.value))}
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                </div>

                <div className="bg-[#0F172A] rounded-lg p-2.5 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300 font-semibold">{L.currLbl}</span>
                    <span className="text-emerald-300 font-mono font-bold">{currentSpeed.toFixed(1)} m/s</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1.0}
                    step={0.1}
                    value={currentSpeed}
                    onChange={(e) => setCurrentSpeed(Number(e.target.value))}
                    className="w-full accent-emerald-400 cursor-pointer"
                  />
                </div>
              </div>

              <div className="bg-[#0F172A] rounded-lg p-2 border border-slate-800">
                <svg viewBox="0 0 300 180" className="w-full h-40">
                  <rect x="0" y={seaY} width="300" height={180 - seaY} fill="#082F49" opacity="0.45" />
                  <line x1="10" y1={seaY} x2="290" y2={seaY} stroke="#0284C7" strokeWidth="1.5" />
                  <line x1="10" y1={bottomY} x2="290" y2={bottomY} stroke="#64748B" strokeWidth="1.5" strokeDasharray="3 3" />
                  <text x="14" y={seaY - 4} fill="#38BDF8" fontSize="8">{L.svgSurface}</text>
                  <text x="14" y={bottomY + 10} fill="#94A3B8" fontSize="8">{L.svgBottom} ({depthM}m)</text>

                  <path
                    d={`M 20 ${seaY - 6} Q ${(20 + calmX) / 2} ${Math.max(12, apexY - 8)} ${calmX} ${seaY}`}
                    fill="none"
                    stroke="#475569"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />
                  <path
                    d={`M 20 ${seaY - 6} Q ${(20 + windX) / 2} ${apexY} ${windX} ${seaY}`}
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth="2.2"
                  />
                  <circle cx={windX} cy={seaY} r="3.5" fill="#38BDF8" />
                  <text x={Math.min(258, windX)} y={seaY - 6} textAnchor="middle" fill="#7DD3FC" fontSize="8.5" fontWeight="700">
                    {L.svgSplash} {Math.round(simResult.windCast.distX)}m ({simResult.windCast.flightTime.toFixed(1)}{secUnit})
                  </text>

                  <path
                    d={`M ${windX} ${seaY} Q ${windX + driftPx * 0.65} ${(seaY + bottomY) / 2} ${windX + driftPx} ${bottomY}`}
                    fill="none"
                    stroke="#34D399"
                    strokeWidth="2"
                  />
                  <circle cx={windX + driftPx} cy={bottomY} r="3.5" fill="#34D399" />
                  <text x={Math.min(252, windX + driftPx)} y={bottomY - 6} textAnchor="middle" fill="#6EE7B7" fontSize="8.5" fontWeight="700">
                    {L.svgBottomHit} {simResult.sink.bottomTime.toFixed(1)}{secUnit} ({L.svgDrift} +{simResult.sink.driftDist.toFixed(1)}m)
                  </text>
                </svg>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                <div className="bg-[#0F172A] rounded-lg p-2 border border-slate-800">
                  <div className="text-[10px] text-slate-400">{L.card1}</div>
                  <div className="text-sky-300 font-bold text-sm">
                    {Math.round(simResult.calmCast.distX)}m → {Math.round(simResult.windCast.distX)}m
                  </div>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-2 border border-slate-800">
                  <div className="text-[10px] text-slate-400">{L.card2}</div>
                  <div className="text-amber-300 font-bold text-sm">
                    {simResult.windCast.flightTime.toFixed(1)}{secUnit} · {Math.abs(simResult.windCast.driftY).toFixed(1)}m
                  </div>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-2 border border-slate-800">
                  <div className="text-[10px] text-slate-400">{L.card3}</div>
                  <div className="text-emerald-300 font-bold text-sm">
                    {simResult.sink.bottomTime.toFixed(1)}{secUnit} ({Math.round(simResult.sink.vAvg * 100)}cm/s)
                  </div>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-2 border border-slate-800">
                  <div className="text-[10px] text-slate-400">{L.card4}</div>
                  <div className="text-slate-100 font-bold text-sm">
                    +{simResult.sink.driftDist.toFixed(1)}m · {simResult.sink.mEffG.toFixed(1)}g
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4장 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              {L.ch4Title}
            </h3>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
              <li>
                <strong className="text-white">{L.ch4B1T}</strong>: {L.ch4B1B}
                <strong className="text-sky-300">{L.ch4B1B2}</strong>
                {L.ch4B1B3}
              </li>
              <li>
                <strong className="text-white">{L.ch4B2T}</strong>: {L.ch4B2B}
                <strong className="text-white">{L.ch4B2B2}</strong>
                {L.ch4B2B3}
              </li>
              <li><strong className="text-white">{L.ch4B3T}</strong>: {L.ch4B3B}</li>
              <li>
                <strong className="text-white">{L.ch4B4T}</strong>: {L.ch4B4B}
                <strong className="text-emerald-300">{L.ch4B4B2}</strong>
                {L.ch4B4B3}
                <strong className="text-emerald-300">{L.ch4B4B4}</strong>
                {L.ch4B4B5}
                <strong className="text-emerald-300">{L.ch4B4B6}</strong>
                {L.ch4B4B7}
              </li>
            </ul>
          </section>

          {/* 5장 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-amber-300 border-b border-slate-700/80 pb-2">
              {L.ch5Title}
            </h3>
            <p className="text-slate-300">{L.ch5Intro}</p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
              <li><strong className="text-white">{L.ch5B1T}</strong>: {L.ch5B1B}</li>
              <li><strong className="text-white">{L.ch5B2T}</strong>: {L.ch5B2B}</li>
              <li>
                <strong className="text-white">{L.ch5B3T}</strong>: {L.ch5B3B}
                <strong className="text-white">{L.ch5B3B2}</strong>
                {L.ch5B3B3}
              </li>
            </ul>
          </section>

          {/* 6장: 출처 */}
          <section className="space-y-2 pt-2 border-t border-slate-800">
            <h3 className="text-sm font-bold text-slate-200">{L.ch6Title}</h3>
            <ul className="list-disc pl-5 space-y-1 text-xs text-slate-400">
              {L.refs.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
};
