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
import { formatDepthSi, formatDistanceSi, formatWeightSi, formatWindSi } from '../core/units/siBoundary';

interface FishingPhysicsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface SimPreset {
  id: string;
  label: string;
  sub: string;
  weightG: number;
  peSize: number;
  rodPower: RodPower;
  rodLengthM: number;
  bait: BaitConfig;
}

const SIM_PRESETS: SimPreset[] = [
  {
    id: 'metal30',
    label: '30g 납 메탈지그',
    sub: 'PE 1.0 · MH 2.9m',
    weightG: 30,
    peSize: 1.0,
    rodPower: 'MH',
    rodLengthM: 2.9,
    bait: getBaitSpecs('METAL', 2, 'GRUB', 6, 1, 1, 30),
  },
  {
    id: 'egi35',
    label: '에기 3.5호 (22g)',
    sub: 'PE 0.6 · M 2.59m',
    weightG: 22,
    peSize: 0.6,
    rodPower: 'M',
    rodLengthM: 2.59,
    bait: getBaitSpecs('LURE', 2, 'GRUB', 6, 1, 1, 20, 'JUKKUMI', 'REAL_BALL', undefined, 22, 0),
  },
  {
    id: 'jh2',
    label: '지그헤드 2g + 그럽 2"',
    sub: 'PE 0.8 · UL 2.29m',
    weightG: 3.2,
    peSize: 0.8,
    rodPower: 'UL',
    rodLengthM: 2.29,
    bait: getBaitSpecs('LURE', 2, 'GRUB'),
  },
  {
    id: 'iso05',
    label: '구멍찌 0.5호 + 1.2g',
    sub: 'PE 0.8 · 5.3m 릴찌대',
    weightG: 16.2,
    peSize: 0.8,
    rodPower: 'M',
    rodLengthM: 5.3,
    bait: getBaitSpecs('CASTING_BALL', 2, 'GRUB', 6, 0.5, 1.2, 15, 'OZ', 'VARIANT_FLOAT', 15),
  },
  {
    id: 'bombarda',
    label: '던질찌 16.6g + 0.4g',
    sub: 'PE 0.6 · L 2.51m',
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

  const uiLocale = getCachedAppConfig().uiLocale ?? 'ko';
  if (uiLocale !== 'ko') {
    const isJa = uiLocale === 'ja';
    const presetLabels: Record<string, string> = isJa
      ? {
          metal30: '30g メタルジグ',
          egi35: 'エギ 3.5号 (22g)',
          jh2: 'ジグヘッド 2g + 2"ワーム',
          iso05: '円錐ウキ 0.5号 + 1.2g',
          bombarda: 'フロート 16.6g + 0.4g',
        }
      : {
          metal30: '30g Metal Jig',
          egi35: 'Egi #3.5 (22g)',
          jh2: '2g Jighead + 2" Grub',
          iso05: 'Iso Float #0.5 + 1.2g',
          bombarda: '16.6g Bombarda + 0.4g',
        };
    return createPortal(
      <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
        <div className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
          <header className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 bg-[#0F172A]">
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-white truncate">
                {isJa ? '釣りの物理学 (3D弾道・沈降モデル)' : 'Casting & Sinking Physics'}
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-400 truncate mt-0.5">
                {isJa
                  ? 'ロッド・仕掛け・風・潮流が生み出す飛距離・着水時間・着底時間の原理'
                  : 'How rod elasticity, rig drag, wind, and current govern cast distance, splashdown, and bottom time'}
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

          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6 text-slate-300 text-[15px] leading-[1.75]">
            <section className="space-y-3">
              <h3 className="text-base font-bold text-emerald-300">
                {isJa ? '1. インタラクティブ 3D 物理シミュレーター (SI演算エンジン)' : '1. Interactive 3D Physics Simulator (SI Engine)'}
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {SIM_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPresetId(p.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                      presetId === p.id
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {presetLabels[p.id] || p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-900/70 p-3 rounded-xl border border-slate-800 text-xs">
                <div>
                  <div className="flex justify-between mb-1">
                    <span>{isJa ? '風速' : 'Wind'}</span>
                    <strong className="text-sky-300 font-mono">{formatWindSi(windSpeed)}</strong>
                  </div>
                  <input type="range" min={0} max={12} step={1} value={windSpeed} onChange={(e) => setWindSpeed(Number(e.target.value))} className="w-full accent-sky-400" />
                  <div className="flex gap-1 mt-1">
                    {(['HEAD', 'CROSS'] as const).map((wt) => (
                      <button
                        key={wt}
                        type="button"
                        onClick={() => setWindType(wt)}
                        className={`flex-1 py-0.5 rounded text-[10px] font-bold border ${
                          windType === wt ? 'bg-sky-500/20 border-sky-400 text-sky-200' : 'bg-slate-800 border-slate-700 text-slate-400'
                        }`}
                      >
                        {wt === 'HEAD' ? (isJa ? '向かい風' : 'Headwind') : (isJa ? '横風' : 'Crosswind')}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span>{isJa ? '着水点水深' : 'Depth'}</span>
                    <strong className="text-cyan-300 font-mono">{formatDepthSi(depthM)}</strong>
                  </div>
                  <input type="range" min={2} max={20} step={1} value={depthM} onChange={(e) => setDepthM(Number(e.target.value))} className="w-full accent-cyan-400" />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span>{isJa ? '表層潮流' : 'Current'}</span>
                    <strong className="text-emerald-300 font-mono">{currentSpeed.toFixed(1)} m/s</strong>
                  </div>
                  <input type="range" min={0} max={1.2} step={0.1} value={currentSpeed} onChange={(e) => setCurrentSpeed(Number(e.target.value))} className="w-full accent-emerald-400" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center font-mono">
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-[10px] text-slate-400">{isJa ? '飛距離' : 'Cast Dist'}</div>
                  <div className="text-base font-black text-emerald-300">{formatDistanceSi(simResult.windCast.distX)}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-[10px] text-slate-400">{isJa ? '着水時間' : 'Splashdown'}</div>
                  <div className="text-base font-black text-sky-300">{simResult.windCast.flightTime.toFixed(1)}s</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-[10px] text-slate-400">{isJa ? '着底時間 (流され)' : 'Sink (Drift)'}</div>
                  <div className="text-base font-black text-amber-300">
                    {simResult.sink.bottomTime.toFixed(1)}s (+{formatDepthSi(simResult.sink.driftDist)})
                  </div>
                </div>
              </div>
            </section>

            <section className="space-y-2 border-t border-slate-800 pt-4">
              <h3 className="text-base font-bold text-sky-300">
                {isJa ? '2. ExFish 3D RK4 物理モデルとSI単位境界' : '2. 3D RK4 Physics Model & SI Boundary'}
              </h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-sky-400">
                <li><strong className="text-white">{isJa ? '空中弾道 (4次ルンゲ＝クッタ法)' : 'Airborne Trajectory (RK4)'}</strong>: {isJa ? '仕掛けの空気抵抗とPEラインのHoerner交差流抵抗、風速の高度対数プロファイルを同時に積分して飛距離・着水時間・横風ドリフトを算出します。' : 'Integrates rig drag, Hoerner cross-flow line drag, and logarithmic wind shear to compute cast distance, flight time, and crosswind drift.'}</li>
                <li><strong className="text-white">{isJa ? 'スラックフリーフォール沈降' : 'Slack Free-Fall Sinking'}</strong>: {isJa ? 'ベールを開いたフリーフォールを前提に、重力・浮力・水中抵抗・ライン抵抗・潮流シアーから着底時間と流され距離を計算します。' : 'Assumes open-bail slack free-fall; integrates gravity, buoyancy, hydrodynamic drag, line friction, and current shear.'}</li>
                <li><strong className="text-white">{isJa ? '個人差(ヒューマンファクター)の除外理由' : 'Why Human Factors Are Not Assumed'}</strong>: {isJa ? 'キャストフォーム・リリース角度・竿の振り抜き速度は個人差が極めて大きいため、ExFishは標準キャスト条件とSI物理定数のみを用いて再現性のある基準値を提供します。' : 'Casting form, release timing, and swing speed vary widely by angler. ExFish models standardized physical parameters in strict SI units to provide a consistent baseline.'}</li>
                <li><strong className="text-white">{isJa ? '現在の選択プリセット重量' : 'Active Preset Weight'}</strong>: {formatWeightSi(simResult.preset.weightG, undefined, uiLocale)}</li>
              </ul>
            </section>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  // SVG 궤적 비율 계산
  const maxChartDist = 90;
  const calmX = Math.min(270, 20 + (simResult.calmCast.distX / maxChartDist) * 240);
  const windX = Math.min(270, 20 + (simResult.windCast.distX / maxChartDist) * 240);
  const apexY = Math.max(18, 92 - (simResult.windCast.maxZ / 22) * 68);
  const seaY = 98;
  const bottomY = Math.min(168, seaY + (depthM / 20) * 65);
  const driftPx = Math.min(45, (simResult.sink.driftDist / 25) * 45);

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <div className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <header className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 bg-[#0F172A]">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white truncate">낚시의 물리학</h2>
            <p className="text-xs sm:text-[13px] text-slate-400 truncate mt-0.5">
              낚싯대·채비·바람·조류가 만드는 비거리, 착수 시간, 착저 시간의 원리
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

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-7 text-slate-300 text-[15.5px] sm:text-[16px] leading-[1.75] tracking-[-0.01em]">
          {/* 들어가며: 전문 루어낚시꾼 검수 노트 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              들어가며: 왜 무거운 채비가 항상 멀리 날아가고 빨리 가라앉지 않을까?
            </h3>
            <p className="text-slate-300">
              현장에서 낚시를 하다 보면 같은 <strong className="text-white">20g 안팎의 채비</strong>라도 어떤 날은 50m 이상 쭉 뻗어 나가는 반면, 어떤 채비는 맞바람에 맥없이 떨어지거나 조류에 떠밀려 바닥을 찍지 못합니다. 이는 낚시가 단순한 무게 싸움이 아니라 <strong className="text-sky-300">공기역학과 유체역학</strong>의 영역이기 때문입니다.
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
              <li>
                <strong className="text-white">체적과 공기저항의 차이</strong>: 같은 22~30g이라도 납 메탈지그는 부피가 작고 매끈해 공기 벽을 뚫고 75m 넘게 날아가지만, 부피가 큰 에기 3.5호(22g)는 날개와 바늘 저항 때문에 약 49m 수준에 머뭅니다.
              </li>
              <li>
                <strong className="text-white">구멍찌 릴찌대의 실제 현장 감각</strong>: 5.3m 갯바위 릴찌대는 루어대처럼 손목 스냅으로 강하게 채면 미끼(크릴)가 이탈하므로 부드럽게 밀어 던집니다. 반면 유선형 도토리 구멍찌 자체는 공기저항이 과도하게 크지 않아, 맞바람에서도 비거리가 급격히 무너지지 않습니다.
              </li>
              <li>
                <strong className="text-white">베일을 여는 슬랙 프리폴의 힘</strong>: 0.4m/s 조류가 흐를 때 2g 지그헤드는 원줄을 잡은 채(텐션 폴) 가라앉히면 물살에 원줄이 휘어져 중간 수심에 떠버립니다. 하지만 베일을 열어 원줄을 풀어주는 <strong className="text-emerald-300">슬랙 프리폴</strong>을 쓰면 수심 10m 바닥까지 약 30초 만에 안착합니다.
              </li>
            </ul>
          </section>

          {/* 1장: 비거리 결정 3요소 & 인간 요소 전제 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              1. ExFish가 비거리를 계산하는 3요소 (채비 · 환경 · 인간)
            </h3>

            {/* SVG 일러스트레이션 1: 3요소 다이어그램 */}
            <div className="bg-[#111B2E] border border-slate-700/60 rounded-xl p-3">
              <svg viewBox="0 0 600 175" className="w-full h-auto" role="img" aria-label="비거리 결정 3요소 다이어그램">
                {/* 채비 박스 */}
                <rect x="12" y="18" width="175" height="118" rx="12" fill="#0F172A" stroke="#38BDF8" strokeWidth="1.5" />
                <text x="99" y="42" textAnchor="middle" fill="#38BDF8" fontSize="13" fontWeight="700">① 채비 (Gear)</text>
                <text x="99" y="66" textAnchor="middle" fill="#CBD5E1" fontSize="11">• 로드 탄성 · 길이 (레버 암)</text>
                <text x="99" y="86" textAnchor="middle" fill="#CBD5E1" fontSize="11">• PE 합사 직경 (공기·물 저항)</text>
                <text x="99" y="106" textAnchor="middle" fill="#CBD5E1" fontSize="11">• 납 비중 · 에기/찌 단면적</text>
                <text x="99" y="124" textAnchor="middle" fill="#7DD3FC" fontSize="10">계산에 직접 반영</text>

                {/* 환경 박스 */}
                <rect x="212" y="18" width="175" height="118" rx="12" fill="#0F172A" stroke="#34D399" strokeWidth="1.5" />
                <text x="299" y="42" textAnchor="middle" fill="#34D399" fontSize="13" fontWeight="700">② 환경 (Environment)</text>
                <text x="299" y="66" textAnchor="middle" fill="#CBD5E1" fontSize="11">• 습윤 공기 밀도 (기온·기압)</text>
                <text x="299" y="86" textAnchor="middle" fill="#CBD5E1" fontSize="11">• 고도별 대수 풍속 경사 W(z)</text>
                <text x="299" y="106" textAnchor="middle" fill="#CBD5E1" fontSize="11">• 해수 밀도 · 수심별 조류</text>
                <text x="299" y="124" textAnchor="middle" fill="#6EE7B7" fontSize="10">실시간 기상·해양 API 연동</text>

                {/* 인간 박스 */}
                <rect x="412" y="18" width="175" height="118" rx="12" fill="#0F172A" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="5 3" />
                <text x="499" y="42" textAnchor="middle" fill="#E2E8F0" fontSize="13" fontWeight="700">③ 인간 (Human)</text>
                <text x="499" y="66" textAnchor="middle" fill="#94A3B8" fontSize="11">• 캐스팅 폼 · 손목 스냅</text>
                <text x="499" y="86" textAnchor="middle" fill="#94A3B8" fontSize="11">• 발사 각도 · 로드 정렬 오차</text>
                <text x="499" y="106" textAnchor="middle" fill="#94A3B8" fontSize="11">• 개인별 체격 · 숙련도 편차</text>
                <text x="499" y="124" textAnchor="middle" fill="#FBBF24" fontSize="10">개인차 미가정 (표준 정렬 고정)</text>

                <text x="300" y="162" textAnchor="middle" fill="#94A3B8" fontSize="11">
                  ExFish 물리 엔진 = 채비 + 환경 데이터를 3D RK4 방정식으로 적분 (인간 오정렬 제외)
                </text>
              </svg>
            </div>

            <div className="bg-[#111B2E] border-l-4 border-amber-400 rounded-r-xl p-3 text-sm text-slate-200">
              <strong className="text-amber-300">중요한 전제 — 인간 요소는 가정하지 않습니다:</strong><br />
              낚싯대를 쥔 각도, 스윙 궤적, 릴링과 서밍 타이밍 같은 인간 요소는 사람마다 그리고 던질 때마다 편차가 매우 큽니다. 이를 복잡하게 가정하면 오히려 초보자가 채비 본연의 성능을 이해하기 어려워지므로, ExFish에서는 <strong className="text-white">로드를 목표 방향으로 정확히 정렬한 이상적인 표준 캐스팅(Δθ = 0)</strong>을 기준으로 비거리를 계산합니다.
            </div>
          </section>

          {/* 2장: 공중 탄도와 착수 시점 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              2. 공중 탄도와 ExFish 계산 수식 (비거리 · 착수 시간 · 착저 시간)
            </h3>

            {/* ExFish 물리 엔진 수식 블록 (physicsEngine.ts 1:1 대응 + 초보자용 힘의 방향 명시) */}
            <div className="grid grid-cols-1 gap-4">
              {/* 1. 비거리 */}
              <div className="p-4 bg-[#1E293B] border-t-[2.5px] border-sky-400 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[14px] sm:text-[14.5px] font-bold text-sky-300">
                    ① 목표값: 비거리 (distX) — 공중 3D 탄도 (앞쪽 +x, 위쪽 +z)
                  </span>
                  <span className="text-[11.5px] text-slate-400 font-mono">simulateCast3D</span>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-3 border border-slate-800 font-mono text-[13px] sm:text-[13.5px] text-white space-y-1.5 overflow-x-auto">
                  <div>
                    <span className="text-sky-300">발사 초속:</span> v₀ = ω_cast × (0.72·L_rod + 0.65·L_drop) × η_load × η_mod ÷ (1 + 3.2·m)
                  </div>
                  <div>
                    <span className="text-sky-300">수평 감속:</span> a_x = ( − F_공기저항,x − F_원줄저항,x − T_가이드,x ) ÷ (m + 0.33·λ·s)
                  </div>
                  <div>
                    <span className="text-sky-300">수직 가속:</span> a_z = ( − (m + 0.5·λ·s)·g − F_공기저항,z − F_원줄저항,z − T_가이드,z ) ÷ (m + 0.33·λ·s)
                  </div>
                  <div>
                    <span className="text-sky-300">고도 바람:</span> W(z) = W₁₀ × ln(z / z₀) ÷ ln(10 / z₀) &nbsp;→&nbsp; <span className="text-emerald-300">distX = ∫₀^t_flight v_x(t) dt</span>
                  </div>
                </div>
                <div className="text-[13.5px] text-sky-200 bg-sky-500/10 border-l-2 border-sky-400 px-3 py-1.5">
                  <strong>방향 직관:</strong> 출발 후 채비와 원줄을 가로막는 힘(공기저항·원줄저항·가이드마찰)과 아래로 당기는 중력은 모두 <strong>빼기(−)</strong>로 작용해 속도를 줄입니다. (순풍이 채비보다 빠를 때만 공기저항이 뒤에서 밀어주는 + 힘이 됩니다.)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[13.5px] text-slate-300">
                  <div><code className="font-mono text-sky-200">ω_cast</code> : 로드 스윙 각속도 (클수록 v₀ ↑)</div>
                  <div><code className="font-mono text-sky-200">L_rod, L_drop</code> : 로드 길이·드롭 길이 (길수록 회전 반경 ↑)</div>
                  <div><code className="font-mono text-sky-200">η_load</code> : exp(−0.18·(ln(m/W_opt))²) — 적정 무게일 때 최대</div>
                  <div><code className="font-mono text-sky-200">η_mod</code> : 1 + 0.005·(T − 30) — 로드 카본 탄성 보정</div>
                  <div><code className="font-mono text-sky-200">m, λ, s</code> : 채비 질량(kg)·합사 선밀도(kg/m)·풀린 줄 길이(m)</div>
                  <div><code className="font-mono text-sky-200">F_공기저항</code> : ½·ρ_a·CdA·|v_rel|·v_rel (부피·맞바람 ↑ → 감속 ↑)</div>
                  <div><code className="font-mono text-sky-200">T_가이드</code> : 스풀·가이드 방출 마찰 장력 (Euler–Eytelwein)</div>
                  <div><code className="font-mono text-sky-200">W₁₀, z₀</code> : 10m 기준 풍속(m/s) · 해상 거칠기(0.0002m)</div>
                </div>
              </div>

              {/* 2. 착수 시간 */}
              <div className="p-4 bg-[#1E293B] border-t-[2.5px] border-amber-400 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[14px] sm:text-[14.5px] font-bold text-amber-300">
                    ② 목표값: 착수 시간 (t_flight) 및 횡풍 표류 (Δy)
                  </span>
                  <span className="text-[11.5px] text-slate-400 font-mono">RK4 Δt = 0.01초</span>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-3 border border-slate-800 font-mono text-[13px] sm:text-[13.5px] text-white space-y-1.5 overflow-x-auto">
                  <div>
                    <span className="text-amber-300">초기 조건:</span> z(0) = h_rel, &nbsp;v_z(0) = v₀·sin(38°), &nbsp;v_x(0) = v₀·cos(38°)
                  </div>
                  <div>
                    <span className="text-amber-300">수면 도달:</span> z(t_flight) = h_rel + ∫₀^t_flight v_z(t) dt = 0
                  </div>
                  <div>
                    <span className="text-amber-300">횡풍 표류:</span> Δy = ∫₀^t_flight v_y(t) dt
                  </div>
                </div>
                <div className="text-[13.5px] text-amber-200 bg-amber-500/10 border-l-2 border-amber-400 px-3 py-1.5">
                  <strong>방향 직관:</strong> 38° 각도로 솟아오른 채비가 중력(−g)으로 떨어져 수면(z = 0)에 닿을 때까지의 시간입니다. 초속(v₀)이나 발사 높이(h_rel)가 커지면 체공 시간(t_flight)이 길어지고, 원줄이 횡풍에 더 오래 노출되어 옆으로 밀리는 거리(Δy)도 커집니다.
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[13.5px] text-slate-300">
                  <div><code className="font-mono text-amber-200">t_flight</code> : 수면(z = 0)에 닿는 순간 (마지막 스텝 선형 보간)</div>
                  <div><code className="font-mono text-amber-200">h_rel</code> : 릴리즈 높이 (로드 끝단 수면 위 높이, m)</div>
                  <div><code className="font-mono text-amber-200">v_z(t)</code> : 수직 속도 (상승 시 +, 하강 시 −)</div>
                  <div><code className="font-mono text-amber-200">v_y(t), Δy</code> : 횡풍에 의해 측면으로 밀리는 속도(m/s) 및 거리(m)</div>
                </div>
              </div>

              {/* 3. 착저(안착) 시간 */}
              <div className="p-4 bg-[#1E293B] border-t-[2.5px] border-emerald-400 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[14px] sm:text-[14.5px] font-bold text-emerald-300">
                    ③ 목표값: 착저 시간 (t_bottom) 및 수중 흘림 (아래쪽 수심 +z)
                  </span>
                  <span className="text-[11.5px] text-slate-400 font-mono">simulateSink3D · Δt = 0.025초</span>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-3 border border-slate-800 font-mono text-[13px] sm:text-[13.5px] text-white space-y-1.5 overflow-x-auto">
                  <div>
                    <span className="text-emerald-300">유효 중량:</span> m_eff = m_tot − ρ_w(T, S, z) × V_tot
                  </div>
                  <div>
                    <span className="text-emerald-300">침강 가속:</span> a_z = ( + m_eff·g − F_수중항력 − F_양력 − F_원줄저항 ) ÷ (m_tot + 0.5·ρ_w·V_tot)
                  </div>
                  <div>
                    <span className="text-emerald-300">조류 감쇠:</span> U(z) = U_surf × (1 − z / D)^(1/7) &nbsp;→&nbsp; <span className="text-sky-300">z(t_bottom) = D 도달 시 종료</span>
                  </div>
                  <div>
                    <span className="text-emerald-300">수중 흘림:</span> driftDist = √( x(t_bottom)² + y(t_bottom)² )
                  </div>
                </div>
                <div className="text-[13.5px] text-emerald-200 bg-emerald-500/10 border-l-2 border-emerald-400 px-3 py-1.5">
                  <strong>방향 직관:</strong> 아래로 가라앉히는 순수 무게(<strong>+ m_eff·g</strong>)에서 물속 저항(<strong>− 항력 − 양력 − 원줄저항</strong>)을 뺀 값이 침강 가속도입니다. 부피(V_tot)가 크거나 조류가 세면 저항이 커져 착저 시간(t_bottom)과 흘림 거리(driftDist)가 늘어납니다. (구멍찌·던질찌는 수면에 남는 찌를 제외하고 수중 채비 질량·부피만 분리 계산합니다.)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[13.5px] text-slate-300">
                  <div><code className="font-mono text-emerald-200">m_tot, V_tot</code> : 수중 침강 채비의 질량(kg) · 부피(m³)</div>
                  <div><code className="font-mono text-emerald-200">ρ_w(T, S, z)</code> : 수온·염분·수심별 해수 밀도 (UNESCO EOS-80)</div>
                  <div><code className="font-mono text-emerald-200">m_eff</code> : 채비 무게에서 부력(ρ_w·V_tot)을 뺀 유효 중량</div>
                  <div><code className="font-mono text-emerald-200">0.5·ρ_w·V_tot</code> : 채비가 물을 밀며 함께 끌고 가는 부가질량</div>
                  <div><code className="font-mono text-emerald-200">F_수중항력, F_양력</code> : 침강을 막는 물 저항 · 에기 등의 상향 양력</div>
                  <div><code className="font-mono text-emerald-200">F_원줄저항</code> : 슬랙 프리폴(α=0.15) 원줄 항력·조류 보잉·부력</div>
                  <div><code className="font-mono text-emerald-200">U_surf, D</code> : 표층 조류 유속(m/s) · 착수점 바닥 수심(m)</div>
                  <div><code className="font-mono text-emerald-200">(1 − z/D)^(1/7)</code> : 바닥 마찰로 깊어질수록 유속 감소 (하한 0.05)</div>
                </div>
              </div>
            </div>

            {/* SVG 일러스트레이션 2: 공중 탄도 & 대수 풍속 */}
            <div className="bg-[#111B2E] border border-slate-700/60 rounded-xl p-3">
              <svg viewBox="0 0 600 185" className="w-full h-auto" role="img" aria-label="공중 탄도와 대수 풍속 경사 일러스트">
                {/* 수면 */}
                <line x1="20" y1="150" x2="580" y2="150" stroke="#0284C7" strokeWidth="2" />
                <text x="572" y="167" textAnchor="end" fill="#38BDF8" fontSize="10">해수면 (z = 0m)</text>

                {/* 대수 풍속 화살표 */}
                <line x1="540" y1="40" x2="440" y2="40" stroke="#F87171" strokeWidth="2" />
                <polygon points="440,40 448,36 448,44" fill="#F87171" />
                <text x="545" y="44" fill="#FCA5A5" fontSize="10">상공 바람 강함 W(10m)</text>

                <line x1="540" y1="95" x2="475" y2="95" stroke="#F87171" strokeWidth="1.5" opacity="0.8" />
                <polygon points="475,95 482,91 482,99" fill="#F87171" opacity="0.8" />
                <text x="545" y="99" fill="#FCA5A5" fontSize="10">중간 고도 바람</text>

                <line x1="540" y1="136" x2="505" y2="136" stroke="#F87171" strokeWidth="1.2" opacity="0.6" />
                <polygon points="505,136 511,133 511,139" fill="#F87171" opacity="0.6" />
                <text x="545" y="140" fill="#FCA5A5" fontSize="10">수면 마찰로 약함</text>

                {/* 낚싯대 & 포물선 */}
                <line x1="45" y1="150" x2="72" y2="105" stroke="#E2E8F0" strokeWidth="3" strokeLinecap="round" />
                <path d="M 72 105 Q 230 10 385 150" fill="none" stroke="#38BDF8" strokeWidth="2.5" />
                <path d="M 72 105 Q 200 35 320 150" fill="none" stroke="#FBBF24" strokeWidth="2" strokeDasharray="5 4" />

                <circle cx="385" cy="150" r="4.5" fill="#38BDF8" />
                <text x="385" y="167" textAnchor="middle" fill="#7DD3FC" fontSize="11" fontWeight="700">무풍 착수점</text>

                <circle cx="320" cy="150" r="4.5" fill="#FBBF24" />
                <text x="320" y="167" textAnchor="middle" fill="#FCD34D" fontSize="11" fontWeight="700">맞바람 착수점</text>

                {/* 호너 원줄 배부름 설명 */}
                <text x="200" y="42" fill="#E2E8F0" fontSize="11" fontWeight="600">공중 노출 PE 합사 저항 (Hoerner)</text>
                <text x="200" y="57" fill="#94A3B8" fontSize="10">실이 굵을수록 바람에 밀려 비거리·표류 손실 증가</text>
              </svg>
            </div>

            <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
              <li>
                <strong className="text-white">로드 적정 무게와 탄성</strong>: 낚싯대마다 가장 잘 휘어지는 적정 무게(Wopt)가 있습니다. UL대에 30g을 달거나 MH대에 2g을 달면 에너지 전달 효율이 급감합니다.
              </li>
              <li>
                <strong className="text-white">합사(PE)의 횡풍·가이드 마찰</strong>: 채비만 공기를 가르는 것이 아니라, 스풀에서 풀려나가는 수십 미터의 원줄 전체가 바람을 맞습니다. 그래서 합사가 0.6호에서 1.0호로 굵어지면 비거리가 줄고 횡풍 편류가 커집니다.
              </li>
              <li>
                <strong className="text-white">착수 시점(비행 시간)</strong>: 채비가 로드를 떠나 수면에 닿을 때까지 걸리는 시간(약 1.5~4.5초)입니다. 횡풍이 불 때 이 비행 시간이 길수록 원줄이 바람에 더 오래 노출되어 착수점이 옆으로 밀립니다.
              </li>
            </ul>
          </section>

          {/* 3장: 인터랙티브 물리 실험실 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-emerald-300 border-b border-slate-700/80 pb-2">
              3. 직접 해보는 채비 물리 실험실 (실시간 RK4 시뮬레이터)
            </h3>
            <p className="text-[15px] sm:text-[15.5px] text-slate-300">
              채비와 바람·조류 조건을 바꿔 보세요. 아래 수치는 설명용 예시가 아니라 실제 ExFish 앱이 사용하는 <strong className="text-white">단일 3D RK4 물리 엔진</strong>이 즉시 계산한 결과입니다.
            </p>

            <div className="bg-[#111B2E] border border-emerald-500/35 rounded-xl p-3.5 space-y-3.5">
              {/* 채비 선택 버튼 */}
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
                    <div>{p.label}</div>
                    <div className="text-[10px] font-normal text-slate-400">{p.sub}</div>
                  </button>
                ))}
              </div>

              {/* 슬라이더 컨트롤 */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="bg-[#0F172A] rounded-lg p-2.5 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300 font-semibold">바람 ({windSpeed} m/s)</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setWindType('HEAD')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          windType === 'HEAD' ? 'bg-sky-500/25 text-sky-300' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        맞바람
                      </button>
                      <button
                        type="button"
                        onClick={() => setWindType('CROSS')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          windType === 'CROSS' ? 'bg-amber-500/25 text-amber-300' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        횡풍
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
                    <span className="text-slate-300 font-semibold">착수점 수심</span>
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
                    <span className="text-slate-300 font-semibold">조류 유속</span>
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

              {/* 실시간 궤적 미니 SVG */}
              <div className="bg-[#0F172A] rounded-lg p-2 border border-slate-800">
                <svg viewBox="0 0 300 180" className="w-full h-40">
                  {/* 해수면 & 해저 */}
                  <rect x="0" y={seaY} width="300" height={180 - seaY} fill="#082F49" opacity="0.45" />
                  <line x1="10" y1={seaY} x2="290" y2={seaY} stroke="#0284C7" strokeWidth="1.5" />
                  <line x1="10" y1={bottomY} x2="290" y2={bottomY} stroke="#64748B" strokeWidth="1.5" strokeDasharray="3 3" />
                  <text x="14" y={seaY - 4} fill="#38BDF8" fontSize="8">수면 (0m)</text>
                  <text x="14" y={bottomY + 10} fill="#94A3B8" fontSize="8">바닥 ({depthM}m)</text>

                  {/* 무풍 궤적 */}
                  <path
                    d={`M 20 ${seaY - 6} Q ${(20 + calmX) / 2} ${Math.max(12, apexY - 8)} ${calmX} ${seaY}`}
                    fill="none"
                    stroke="#475569"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />
                  {/* 바람 반영 공중 궤적 */}
                  <path
                    d={`M 20 ${seaY - 6} Q ${(20 + windX) / 2} ${apexY} ${windX} ${seaY}`}
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth="2.2"
                  />
                  <circle cx={windX} cy={seaY} r="3.5" fill="#38BDF8" />
                  <text x={Math.min(260, windX)} y={seaY - 6} textAnchor="middle" fill="#7DD3FC" fontSize="8.5" fontWeight="700">
                    착수 {windCastLabel(simResult.windCast.distX, simResult.windCast.flightTime)}
                  </text>

                  {/* 수중 슬랙 프리폴 침강 궤적 */}
                  <path
                    d={`M ${windX} ${seaY} Q ${windX + driftPx * 0.65} ${(seaY + bottomY) / 2} ${windX + driftPx} ${bottomY}`}
                    fill="none"
                    stroke="#34D399"
                    strokeWidth="2"
                  />
                  <circle cx={windX + driftPx} cy={bottomY} r="3.5" fill="#34D399" />
                  <text x={Math.min(255, windX + driftPx)} y={bottomY - 6} textAnchor="middle" fill="#6EE7B7" fontSize="8.5" fontWeight="700">
                    안착 {simResult.sink.bottomTime.toFixed(1)}초 (흘림 +{simResult.sink.driftDist.toFixed(1)}m)
                  </text>
                </svg>
              </div>

              {/* 결과 수치 카드 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                <div className="bg-[#0F172A] rounded-lg p-2 border border-slate-800">
                  <div className="text-[10px] text-slate-400">비거리 (무풍 → 현재)</div>
                  <div className="text-sky-300 font-bold text-sm">
                    {Math.round(simResult.calmCast.distX)}m → {Math.round(simResult.windCast.distX)}m
                  </div>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-2 border border-slate-800">
                  <div className="text-[10px] text-slate-400">착수 시점 · 횡풍 표류</div>
                  <div className="text-amber-300 font-bold text-sm">
                    {simResult.windCast.flightTime.toFixed(1)}초 · {Math.abs(simResult.windCast.driftY).toFixed(1)}m
                  </div>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-2 border border-slate-800">
                  <div className="text-[10px] text-slate-400">슬랙 프리폴 안착</div>
                  <div className="text-emerald-300 font-bold text-sm">
                    {simResult.sink.bottomTime.toFixed(1)}초 ({Math.round(simResult.sink.vAvg * 100)}cm/s)
                  </div>
                </div>
                <div className="bg-[#0F172A] rounded-lg p-2 border border-slate-800">
                  <div className="text-[10px] text-slate-400">조류 흘림 · 유효중량</div>
                  <div className="text-slate-100 font-bold text-sm">
                    +{simResult.sink.driftDist.toFixed(1)}m · {simResult.sink.mEffG.toFixed(1)}g
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4장: 수중 침강 & 실제 운영 활용 */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-white border-b border-slate-700/80 pb-2">
              4. 물속 침강 원리와 ExFish 실전 운영 활용
            </h3>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
              <li>
                <strong className="text-white">아르키메데스 부력과 유효 중량</strong>: 에기 3.5호(22g)는 공기 중에서 무겁지만, 물속에서는 큰 부피(약 18.5cm³)만큼 부력을 받아 실제 가라앉히는 힘(유효 중량)은 약 <strong className="text-sky-300">3g</strong>에 불과합니다. 여기에 수평 양력이 작용해 천천히 활공합니다.
              </li>
              <li>
                <strong className="text-white">납 메탈지그 단일 기준</strong>: 메탈지그는 현장에서 가장 널리 쓰이는 <strong className="text-white">납(밀도 11.34 g/cm³)</strong>을 표준으로 계산해 소재별 복잡도를 줄였습니다.
              </li>
              <li>
                <strong className="text-white">수심별 조류 감쇠 (1/7승 법칙)</strong>: 바닷물은 바닥 마찰 때문에 수심이 깊어질수록 유속이 느려집니다. ExFish는 표층 유속을 바닥까지 똑같이 곱하지 않고 수심에 따라 감쇠시켜 현실적인 흘림 거리를 계산합니다.
              </li>
              <li>
                <strong className="text-white">실제 앱 운영 연결</strong>: 포인트 선택 시 비거리에 맞춘 <strong className="text-emerald-300">스마트 줌인 & 캐스팅 아크</strong> 표시 → 착수 지점의 <strong className="text-emerald-300">KHOA 150m 격자 수심 + 실시간 조위</strong> 조회 → <strong className="text-emerald-300">착수·안착·하강·흘림</strong> 및 선행 조준 방향(Lead-Cast)까지 한 번에 연결됩니다.
              </li>
            </ul>
          </section>

          {/* 5장: 모든 변수를 다 넣을 수 없었던 이유 (첨언) */}
          <section className="space-y-3">
            <h3 className="text-[17px] sm:text-[18px] font-bold text-amber-300 border-b border-slate-700/80 pb-2">
              5. 왜 현실의 모든 변수를 계산식에 다 넣을 수 없었을까?
            </h3>
            <p className="text-slate-300">
              실제 바다는 실험실보다 훨씬 복잡합니다. 그럼에도 ExFish가 모든 변수를 다 넣지 않고 핵심 물리 법칙만 남긴 데에는 분명한 이유가 있습니다.
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
              <li>
                <strong className="text-white">측정 불가능한 현장 변수</strong>: 1초 단위로 변하는 돌풍 난류, 파도 충격, 수중 2단 조류와 와류, 해저 바위나 해초의 미세한 마찰은 어떤 기상 API로도 실시간 계측할 수 없습니다.
              </li>
              <li>
                <strong className="text-white">인간 요소와 입력 피로</strong>: 낚시인의 손목 스냅 각속도, 릴 스풀의 권사량, 캐스팅 직후 로드를 세우는 각도까지 매번 입력하게 만들면, 낚시터 현장에서 앱을 쓰기가 너무 번거로워집니다.
              </li>
              <li>
                <strong className="text-white">과적합(Overfitting) 방지</strong>: 불확실한 추정 변수를 억지로 많이 넣으면 오히려 특정 상황에서 숫자가 비현실적으로 튀는 역효과가 납니다. 가장 지배적인 3D RK4 핵심 물리량만 단일 엔진에 담아, 초보자도 한눈에 채비 간 차이를 비교할 수 있는 <strong className="text-white">일관된 기준값</strong>을 제공하는 것이 훨씬 실용적입니다.
              </li>
            </ul>
          </section>

          {/* 6장: 출처 */}
          <section className="space-y-2 pt-2 border-t border-slate-800">
            <h3 className="text-sm font-bold text-slate-200">참고 문헌 및 데이터 출처</h3>
            <ul className="list-disc pl-5 space-y-1 text-xs text-slate-400">
              <li>대기 밀도 및 포화수증기압: Magnus–Tetens (1930) 공식 / ICAO 표준 대기</li>
              <li>해상 고도별 풍속 분포: Monin–Obukhov / Charnock 해상 거칠기 모델 (z₀ = 0.0002 m)</li>
              <li>PE 합사 공중·수중 항력: S. F. Hoerner, <em>Fluid-Dynamic Drag</em> (원통 교차유동 항력 계수)</li>
              <li>가이드 방출 마찰: Euler–Eytelwein 캡스턴 마찰 방정식</li>
              <li>해수 밀도 및 상태방정식: UNESCO EOS-80 (Millero &amp; Poisson, 1981)</li>
              <li>수심별 조류 경계층 감쇠: Prandtl 1/7승 난류 경계층 법칙</li>
              <li>수치 적분 해법: 4차 룬게-쿠타(Runge–Kutta 4th Order, RK4) 연성 상미분방정식</li>
              <li>현장 수심·조석·기상 데이터: 국립해양조사원(KHOA) 바다누리 해양정보 &amp; Open-Meteo Marine/Forecast API</li>
            </ul>
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
};

function windCastLabel(distX: number, flightTime: number): string {
  return `${Math.round(distX)}m (${flightTime.toFixed(1)}초)`;
}
