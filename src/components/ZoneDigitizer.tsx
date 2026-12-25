import React from 'react';
import { Check, RotateCcw, Undo2, X } from 'lucide-react';
import type { RestrictionScope } from '../types/prohibitedZone';
import { validateDrawnPoints } from '../utils/zoneSpatial';
import { createUserProhibitedZone } from '../utils/zoneCache';
import type { AuthUser } from './LoginModal';
import { getCachedAppConfig } from '../core/config/appConfigStore';

interface ZoneDigitizerProps {
  active: boolean;
  points: Array<{ lat: number; lng: number }>;
  currentUser: AuthUser | null;
  onUndo: () => void;
  onReset: () => void;
  onCancel: () => void;
  onSuccess: () => void;
}

export const ZoneDigitizer: React.FC<ZoneDigitizerProps> = ({
  active,
  points,
  currentUser,
  onUndo,
  onReset,
  onCancel,
  onSuccess,
}) => {
  const [showConfirmModal, setShowConfirmModal] = React.useState(false);
  const [zoneName, setZoneName] = React.useState('');
  const [restrictionScope, setRestrictionScope] = React.useState<RestrictionScope>('all_year');
  const [sourceNote, setSourceNote] = React.useState('');
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!active) {
      setShowConfirmModal(false);
      setErrorMsg(null);
      setZoneName('');
      setSourceNote('');
    }
  }, [active]);

  if (!active) return null;

  const uiLocale = getCachedAppConfig().uiLocale ?? 'ko';
  const ZL =
    uiLocale === 'ja'
      ? {
          invalidPoly: '有効なポリゴンではありません。',
          nameMin: '区域名を2文字以上入力してください。',
          saveFail: '登録に失敗しました。',
          drawing: `禁止区域を作図中 · 頂点 ${points.length}個 (3〜60)`,
          tapHint: '地図をタップして境界を指定',
          undo: '元に戻す',
          reset: 'リセット',
          cancel: 'キャンセル',
          confirm: '確認',
          modalTitle: 'この区域を釣り禁止区域に設定しますか？',
          modalDesc: '確定すると他のユーザーにも参考用情報として共有されます。',
          zoneNameLbl: '区域名 *',
          zoneNamePh: '例: ○○港 防波堤先端 進入禁止区域',
          scopeLbl: '制限タイプ',
          allYear: '通年 釣り禁止・立入制限',
          seasonal: '季節・期間限定',
          nightOnly: '夜間 立入・釣り制限',
          noteLbl: '告示・現地看板メモ (任意)',
          notePh: '例: 防波堤入口の立入禁止看板',
          backEdit: '再編集',
          saving: '保存中...',
          submit: '禁止区域を確定',
        }
      : uiLocale === 'en'
        ? {
            invalidPoly: 'Invalid polygon shape.',
            nameMin: 'Please enter a zone name (2+ characters).',
            saveFail: 'Failed to save zone.',
            drawing: `Drawing No-Fishing Zone · ${points.length} vertices (3–60)`,
            tapHint: 'Tap map to place boundary',
            undo: 'Undo',
            reset: 'Reset',
            cancel: 'Cancel',
            confirm: 'Confirm',
            modalTitle: 'Mark this area as a No-Fishing Zone?',
            modalDesc: 'Once confirmed, it will appear as a community warning zone.',
            zoneNameLbl: 'Zone Name *',
            zoneNamePh: 'e.g. Harbor Breakwater Tip Restricted Area',
            scopeLbl: 'Restriction Type',
            allYear: 'Year-round Restriction',
            seasonal: 'Seasonal / Period Restriction',
            nightOnly: 'Night-only Restriction',
            noteLbl: 'Signage / Official Notice (Optional)',
            notePh: 'e.g. Posted no-trespassing sign at pier entrance',
            backEdit: 'Edit Again',
            saving: 'Saving...',
            submit: 'Confirm Zone',
          }
        : {
            invalidPoly: '유효하지 않은 다각형입니다.',
            nameMin: '구역 이름을 2자 이상 입력해 주세요.',
            saveFail: '등록에 실패했습니다.',
            drawing: `금지구역 작도 중 · 꼭짓점 ${points.length}개 (3~60개)`,
            tapHint: '지도를 탭해 경계 지정',
            undo: '실행취소',
            reset: '초기화',
            cancel: '취소',
            confirm: '확인',
            modalTitle: '이 구역을 낚시금지구역으로 설정할까요?',
            modalDesc: '확정 시 다른 사용자에게도 참고용 제보 구역으로 즉시 표시됩니다.',
            zoneNameLbl: '구역명 *',
            zoneNamePh: '예: ○○항 방파제 끝단 통제구역',
            scopeLbl: '제한 유형',
            allYear: '연중 낚시금지/통제',
            seasonal: '계절/특정 기간 제한',
            nightOnly: '야간 출입/낚시 통제',
            noteLbl: '고시/현장 표지판 메모 (선택)',
            notePh: '예: ○○시 고시 제2025-00호 / 방파제 입구 표지판',
            backEdit: '다시 수정',
            saving: '저장 중...',
            submit: '금지구역 확정',
          };

  const handleConfirmShape = () => {
    const check = validateDrawnPoints(points);
    if (!check.ok) {
      setErrorMsg(check.error || ZL.invalidPoly);
      return;
    }
    setErrorMsg(null);
    setShowConfirmModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const check = validateDrawnPoints(points);
    if (!check.ok || !check.closedRing) {
      setErrorMsg(check.error || ZL.invalidPoly);
      return;
    }
    if (zoneName.trim().length < 2) {
      setErrorMsg(ZL.nameMin);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    const res = await createUserProhibitedZone({
      user: currentUser,
      zoneName: zoneName.trim(),
      restrictionScope,
      sourceNote: sourceNote.trim(),
      closedRing: check.closedRing,
    });
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error || ZL.saveFail);
      return;
    }
    onSuccess();
  };

  return (
    <>
      <div
        className="fixed inset-x-0 bottom-5 z-[60] mx-auto flex w-[calc(100%-24px)] max-w-md flex-col gap-2 rounded-2xl border border-orange-500/40 bg-slate-900/95 p-3 text-slate-100 shadow-2xl backdrop-blur-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-orange-300">{ZL.drawing}</span>
          <span className="text-[11px] text-slate-400">{ZL.tapHint}</span>
        </div>

        {errorMsg && !showConfirmModal && (
          <div className="rounded-lg bg-red-500/15 px-2.5 py-1 text-xs text-red-300">{errorMsg}</div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onUndo}
              disabled={points.length === 0}
              className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" />
              {ZL.undo}
            </button>
            <button
              type="button"
              onClick={onReset}
              disabled={points.length === 0}
              className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {ZL.reset}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCancel}
              className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
              {ZL.cancel}
            </button>
            <button
              type="button"
              onClick={handleConfirmShape}
              disabled={points.length < 3}
              className="flex items-center gap-1 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-500 disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              {ZL.confirm}
            </button>
          </div>
        </div>
      </div>

      {showConfirmModal && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={(e) => e.stopPropagation()}
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-2xl"
          >
            <h3 className="text-base font-bold text-white">{ZL.modalTitle}</h3>
            <p className="mt-1 text-xs text-slate-400">{ZL.modalDesc}</p>

            <div className="mt-3 space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">{ZL.zoneNameLbl}</label>
                <input
                  type="text"
                  value={zoneName}
                  onChange={(e) => setZoneName(e.target.value)}
                  maxLength={60}
                  placeholder={ZL.zoneNamePh}
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-white outline-none focus:border-orange-500"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">{ZL.scopeLbl}</label>
                <select
                  value={restrictionScope}
                  onChange={(e) => setRestrictionScope(e.target.value as RestrictionScope)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-white outline-none focus:border-orange-500"
                >
                  <option value="all_year">{ZL.allYear}</option>
                  <option value="seasonal">{ZL.seasonal}</option>
                  <option value="night_only">{ZL.nightOnly}</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">{ZL.noteLbl}</label>
                <input
                  type="text"
                  value={sourceNote}
                  onChange={(e) => setSourceNote(e.target.value)}
                  maxLength={200}
                  placeholder={ZL.notePh}
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-white outline-none focus:border-orange-500"
                />
              </div>
            </div>

            {errorMsg && (
              <div className="mt-2.5 rounded-lg bg-red-500/15 px-2.5 py-1.5 text-xs text-red-300">{errorMsg}</div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowConfirmModal(false)}
                className="rounded-lg bg-slate-800 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700"
              >
                {ZL.backEdit}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
              >
                {submitting ? ZL.saving : ZL.submit}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
