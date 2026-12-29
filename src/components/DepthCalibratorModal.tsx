import React from 'react';
import { Timer, RotateCcw, X } from 'lucide-react';
import type { DepthCalibrationRecord } from '../types';
import type { SinkSimInput } from '../utils/physicsEngine';
import { recordDepthCalibrationSample, solveDepthFromFallTime } from '../utils/depthCalibrator';
import type { UiLocale } from '../core/config/countryManifest';
import { t } from '../i18n';

interface DepthCalibratorModalProps {
  isOpen: boolean;
  locale: UiLocale;
  sinkInputBase: Omit<SinkSimInput, 'depthM'>;
  currentTideM: number;
  existingCalibration?: DepthCalibrationRecord;
  onSaveCalibration: (next: DepthCalibrationRecord | undefined) => void;
  onClose: () => void;
}

export const DepthCalibratorModal: React.FC<DepthCalibratorModalProps> = ({
  isOpen,
  locale,
  sinkInputBase,
  currentTideM,
  existingCalibration,
  onSaveCalibration,
  onClose,
}) => {
  const [startedAtMs, setStartedAtMs] = React.useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = React.useState<number>(0);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (startedAtMs == null) return;
    const id = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAtMs) / 1000);
    }, 50);
    return () => window.clearInterval(id);
  }, [startedAtMs]);

  if (!isOpen) return null;

  const handlePrimaryTap = () => {
    if (startedAtMs == null) {
      setFeedback(null);
      setElapsedSec(0);
      setStartedAtMs(Date.now());
      return;
    }

    const fallSec = (Date.now() - startedAtMs) / 1000;
    setStartedAtMs(null);
    setElapsedSec(fallSec);

    const solved = solveDepthFromFallTime(fallSec, sinkInputBase);
    if (!solved.ok || solved.depthM == null) {
      setFeedback(t('calibrator.rejected', undefined, locale));
      return;
    }

    const recorded = recordDepthCalibrationSample(existingCalibration, solved.depthM, currentTideM);
    if (!recorded.ok || !recorded.record) {
      setFeedback(t('calibrator.rejected', undefined, locale));
      return;
    }

    onSaveCalibration(recorded.record);
    setFeedback(t('calibrator.saved', { depth: `${recorded.record.depthM.toFixed(1)}m` }, locale));
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[190] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-white font-bold text-base">
            <Timer className="w-4 h-4 text-cyan-400" />
            {t('calibrator.title', undefined, locale)}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          {t('calibrator.subtitle', undefined, locale)}
        </p>

        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-center space-y-2">
          <div className="text-3xl font-mono font-black text-cyan-300">
            {elapsedSec.toFixed(1)}s
          </div>
          <p className="text-[11px] text-slate-400">
            {existingCalibration
              ? t(
                  'calibrator.currentCalib',
                  {
                    depth: `${existingCalibration.depthM.toFixed(1)}m`,
                    count: existingCalibration.sampleCount,
                  },
                  locale
                )
              : t('calibrator.noCalib', undefined, locale)}
          </p>
        </div>

        <button
          type="button"
          onClick={handlePrimaryTap}
          className={`w-full rounded-xl py-4 text-sm font-bold transition shadow-lg ${
            startedAtMs == null
              ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
              : 'bg-amber-400 hover:bg-amber-300 text-slate-950 animate-pulse'
          }`}
        >
          {startedAtMs == null
            ? t('calibrator.tapSplash', undefined, locale)
            : t('calibrator.tapBottom', undefined, locale)}
        </button>

        {feedback && <p className="text-xs text-center text-cyan-300 font-medium">{feedback}</p>}

        {existingCalibration && (
          <button
            type="button"
            onClick={() => {
              onSaveCalibration(undefined);
              setFeedback(null);
            }}
            className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 py-2 text-xs text-slate-300"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t('calibrator.resetCalib', undefined, locale)}
          </button>
        )}
      </div>
    </div>
  );
};
