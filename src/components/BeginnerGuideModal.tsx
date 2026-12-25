import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { getCachedAppConfig } from '../core/config/appConfigStore';

interface BeginnerGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const BeginnerGuideModal: React.FC<BeginnerGuideModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const uiLocale = getCachedAppConfig().uiLocale ?? 'ko';
  const title =
    uiLocale === 'ja'
      ? '初心者ルアー釣りガイド'
      : uiLocale === 'en'
        ? 'Beginner Lure Fishing Guide'
        : '초보 루어낚시 가이드';
  const subtitle =
    uiLocale === 'ja'
      ? '基本タックル・ショックリーダー・着水カウント・基本アクション入門'
      : uiLocale === 'en'
        ? 'Essential tackle, shock leader rules, countdown depth, and core lure actions'
        : '처음 시작하는 루어낚시 액션 입문 가이드';
  const closeLbl = uiLocale === 'ja' ? '閉じる' : uiLocale === 'en' ? 'Close' : '닫기';

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <div className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <header className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 bg-[#0F172A]">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white truncate">{title}</h2>
            <p className="text-xs sm:text-[13px] text-slate-400 truncate mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 text-xs font-semibold transition cursor-pointer shrink-0 flex items-center gap-1"
            aria-label={closeLbl}
          >
            <X size={14} />
            <span>{closeLbl}</span>
          </button>
        </header>

        {uiLocale === 'ko' ? (
          <iframe
            title="처음 시작하는 루어낚시 액션 입문 가이드"
            src="./beginner-lure-guide.html"
            className="w-full flex-1 border-0 bg-[#0F172A]"
          />
        ) : uiLocale === 'ja' ? (
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 divide-y divide-slate-800/90 text-[15px] leading-[1.75] text-slate-200">
            <section className="pb-5 space-y-2">
              <h3 className="text-base font-bold text-emerald-300">1. ショックリーダーの選び方 (長さ・強度)</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-emerald-400">
                <li><strong className="text-white">強度は必ずPE本線より1段階弱くする</strong>: 根掛かり時にPE本線ではなくリーダー側で切れるようにすることで、高価なPEラインの大量ロストと環境ゴミを防ぎます。</li>
                <li><strong className="text-white">長さの基準</strong>: 通常は50cm〜1.5mが基本。ロッドの半分より長くするとキャスト時に結び目がガイドリングに干渉して飛距離が落ちるため、根ズレが少ない堤防では短め(50〜80cm)が扱いやすくなります。</li>
              </ul>
            </section>
            <section className="py-5 space-y-2">
              <h3 className="text-base font-bold text-sky-300">2. 着水(スプラッシュ)と着底カウントダウン</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-sky-400">
                <li><strong className="text-white">着水 (Splashdown)</strong>: キャストしたルアーが水面に着いた瞬間です。ここから秒数を数える「カウントダウン」を開始します。</li>
                <li><strong className="text-white">着底 (Bottom Contact)</strong>: ベールを開いたままフリーフォールさせ、糸の放出がフッと止まった瞬間が着底です。ExFishの「水深・着底時間」予測と実測を照らし合わせるとレンジ把握が飛躍的に上達します。</li>
              </ul>
            </section>
            <section className="py-5 space-y-2">
              <h3 className="text-base font-bold text-amber-300">3. 基本の4大ルアーアクション</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-amber-400">
                <li><strong className="text-white">ただ巻き (Steady Retrieve)</strong>: 一定速度で巻く最も基本の動作。シーバス・アジ・メバル・青物に万能です。</li>
                <li><strong className="text-white">リフト＆フォール (Lift &amp; Fall)</strong>: 竿先を上げてルアーを浮かせ、再び落とす動作。フォール中にアタリが集中します。</li>
                <li><strong className="text-white">ボトムバンプ / ホッピング</strong>: 着底後、小さく跳ね上げて底付近のロックフィッシュ(カサゴ・ハタ・ヒラメ)を誘います。</li>
                <li><strong className="text-white">ジャーク＆ステイ (Jerk &amp; Stay)</strong>: 2〜3回鋭くシャクった後にポーズを入れる動作。アオリイカのエギングや回遊魚に有効です。</li>
              </ul>
            </section>
            <section className="pt-5 space-y-2">
              <h3 className="text-base font-bold text-white">4. 現場での実践チェック</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-slate-400">
                <li>アタリが無い時は「重さ(レンジ) → 巻く速度 → カラー」の順に変えて反応を探ります。</li>
                <li>流れが強い時はジグヘッドを重くし、潮流の上流側へ斜めに投げる「ドリフト」で自然な軌道を作ります。</li>
              </ul>
            </section>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 divide-y divide-slate-800/90 text-[15px] leading-[1.75] text-slate-200">
            <section className="pb-5 space-y-2">
              <h3 className="text-base font-bold text-emerald-300">1. Shock Leader Rules (Strength &amp; Length)</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-emerald-400">
                <li><strong className="text-white">Always step leader strength 1 grade below PE mainline</strong>: On a snag, the leader breaks cleanly near the lure instead of snapping your braided mainline mid-spool.</li>
                <li><strong className="text-white">Length trade-off</strong>: 50cm–1.5m is standard. If the leader exceeds half the rod length, the knot passes through the guides during casting and reduces distance; use a shorter leader (50–80cm) when smooth casting matters more than heavy rock abrasion.</li>
              </ul>
            </section>
            <section className="py-5 space-y-2">
              <h3 className="text-base font-bold text-sky-300">2. Splashdown &amp; Bottom Countdown</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-sky-400">
                <li><strong className="text-white">Splashdown</strong>: The exact moment your lure hits the water—start counting seconds immediately to track depth.</li>
                <li><strong className="text-white">Slack Free-Fall to Bottom</strong>: Keep the bail open so the rig sinks vertically with minimal current bow; when line stops paying out, you have hit bottom. Compare with ExFish&apos;s predicted sink time to dial in your strike zone.</li>
              </ul>
            </section>
            <section className="py-5 space-y-2">
              <h3 className="text-base font-bold text-amber-300">3. Four Core Lure Actions</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-amber-400">
                <li><strong className="text-white">Steady Retrieve</strong>: Consistent reeling speed; effective across sea bass, horse mackerel, rockfish, and pelagics.</li>
                <li><strong className="text-white">Lift &amp; Fall</strong>: Raise the rod tip, then let the lure sink on a semi-taut line—most strikes happen on the fall.</li>
                <li><strong className="text-white">Bottom Hopping</strong>: Short hops along the seabed to trigger ambush predators like rockfish, grouper, and flounder.</li>
                <li><strong className="text-white">Jerk &amp; Pause</strong>: 2–3 sharp rod snaps followed by a pause; deadly for eging squid and active baitfish feeders.</li>
              </ul>
            </section>
            <section className="pt-5 space-y-2">
              <h3 className="text-base font-bold text-white">4. On-Water Adjustment Order</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-300 marker:text-slate-400">
                <li>When bites slow down, adjust in order: <strong className="text-white">Depth/Weight → Retrieve Speed → Lure Profile/Color</strong>.</li>
                <li>In strong current, step up weight or cast slightly up-current so the rig drifts naturally into the strike zone.</li>
              </ul>
            </section>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
