import React from 'react';
import { ChevronDown, MessageSquare, Send, Trash2 } from 'lucide-react';
import type { SpotMemo, SpotMemoTag } from '../types';
import type { UiLocale } from '../core/config/countryManifest';
import type { AuthUser } from './LoginModal';

interface SpotMemosTabProps {
  uiLocale: UiLocale;
  currentUser?: AuthUser | null;
  isAdmin: boolean;
  spotMemos: SpotMemo[];
  isMemoDrawerOpen: boolean;
  setIsMemoDrawerOpen: (open: boolean) => void;
  newMemoAuthor: string;
  setNewMemoAuthor: (val: string) => void;
  newMemoTag: SpotMemoTag;
  setNewMemoTag: (tag: SpotMemoTag) => void;
  newMemoContent: string;
  setNewMemoContent: (val: string) => void;
  isSubmittingMemo: boolean;
  memoFilterTag: string;
  setMemoFilterTag: (tag: string) => void;
  onAddMemo: (e: React.FormEvent) => void;
  onDeleteMemo: (memoId: string) => void;
}

export const SpotMemosTab: React.FC<SpotMemosTabProps> = ({
  uiLocale,
  currentUser,
  isAdmin,
  spotMemos,
  isMemoDrawerOpen,
  setIsMemoDrawerOpen,
  newMemoAuthor,
  setNewMemoAuthor,
  newMemoTag,
  setNewMemoTag,
  newMemoContent,
  setNewMemoContent,
  isSubmittingMemo,
  memoFilterTag,
  setMemoFilterTag,
  onAddMemo,
  onDeleteMemo,
}) => {
  const isUserLoggedIn = Boolean(currentUser && currentUser.name);
  const authorValue = isUserLoggedIn ? currentUser!.name : newMemoAuthor;
  const filtered = spotMemos.filter((m) => memoFilterTag === 'ALL' || m.tag === memoFilterTag);

  return (
    <div className="space-y-[6px] text-xs">
      {/* 새 메모 작성 폼 */}
      <div className="p-[10px] bg-[#1E293B] border border-slate-700/60 rounded-[16px] space-y-2">
        <button
          type="button"
          onClick={() => setIsMemoDrawerOpen(!isMemoDrawerOpen)}
          className="w-full flex items-center justify-between cursor-pointer select-none py-0.5"
        >
          <span className="font-semibold text-slate-100 text-xs">
            {uiLocale === 'ja' ? 'メモを投稿' : uiLocale === 'en' ? 'Add Field Note' : '메모 남기기'}
          </span>
          <ChevronDown
            size={15}
            className={`text-slate-400 transition-transform duration-200 ${
              isMemoDrawerOpen ? 'rotate-180 text-emerald-400' : ''
            }`}
          />
        </button>

        {isMemoDrawerOpen && (
          <form onSubmit={onAddMemo} className="space-y-2 pt-1.5 border-t border-slate-700/60">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-400 block mb-0.5">
                  {uiLocale === 'ja' ? 'ニックネーム' : uiLocale === 'en' ? 'Author' : '작성자 닉네임'}
                </label>
                <input
                  type="text"
                  required
                  value={authorValue}
                  onChange={(e) => {
                    if (!isUserLoggedIn) setNewMemoAuthor(e.target.value);
                  }}
                  readOnly={isUserLoggedIn}
                  placeholder={uiLocale === 'ja' ? 'アングラー名' : uiLocale === 'en' ? 'Angler name' : '조사 닉네임'}
                  className={`w-full border rounded-lg px-2.5 py-1.5 text-white font-medium focus:outline-none text-xs ${
                    isUserLoggedIn
                      ? 'bg-[#0F172A]/70 border-slate-700/50 text-slate-400 cursor-not-allowed'
                      : 'bg-[#0F172A] border-slate-700/60 focus:border-emerald-400'
                  }`}
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-0.5">
                  {uiLocale === 'ja' ? 'カテゴリ' : uiLocale === 'en' ? 'Category' : '메모 유형'}
                </label>
                <select
                  value={newMemoTag}
                  onChange={(e) => setNewMemoTag(e.target.value as SpotMemoTag)}
                  className="w-full bg-[#0F172A] border border-slate-700/60 rounded-lg px-2 py-1.5 text-white focus:outline-none focus:border-emerald-400 text-xs"
                >
                  <option value="GENERAL">{uiLocale === 'ja' ? '一般' : uiLocale === 'en' ? 'General' : '일반'}</option>
                  <option value="SAFETY">{uiLocale === 'ja' ? '安全' : uiLocale === 'en' ? 'Safety' : '안전'}</option>
                  <option value="PARKING">{uiLocale === 'ja' ? 'アクセス' : uiLocale === 'en' ? 'Access' : '이동'}</option>
                  <option value="CONDITION">{uiLocale === 'ja' ? '状況' : uiLocale === 'en' ? 'Condition' : '상황'}</option>
                </select>
              </div>
            </div>

            <div>
              <textarea
                rows={5}
                required
                value={newMemoContent}
                onChange={(e) => setNewMemoContent(e.target.value)}
                placeholder={
                  uiLocale === 'ja'
                    ? '例: 干潮2時間前から進入可能。濡れたテトラ・磯は滑りやすいので注意!'
                    : uiLocale === 'en'
                      ? 'e.g. Trail clears 2h before low tide. Wet rocks are slippery!'
                      : '예: 간조 2시간 전부터 진입로가 드러납니다. 갯바위 젖은 곳 매우 미끄러우니 안전 유의하세요!'
                }
                className="w-full bg-[#0F172A] border border-slate-700/60 rounded-xl p-2.5 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400 text-xs leading-relaxed min-h-[110px]"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSubmittingMemo || !newMemoContent.trim()}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:opacity-40 text-slate-950 font-bold transition cursor-pointer"
              >
                <Send size={12} />
                <span>
                  {isSubmittingMemo
                    ? (uiLocale === 'ja' ? '投稿中...' : uiLocale === 'en' ? 'Posting...' : '등록 중...')
                    : (uiLocale === 'ja' ? '投稿' : uiLocale === 'en' ? 'Post' : '등록')}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 태그 필터 칩 */}
      <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
        {[
          { id: 'ALL', label: uiLocale === 'ja' ? 'すべて' : uiLocale === 'en' ? 'All' : '전체' },
          { id: 'SAFETY', label: uiLocale === 'ja' ? '安全' : uiLocale === 'en' ? 'Safety' : '안전' },
          { id: 'PARKING', label: uiLocale === 'ja' ? 'アクセス' : uiLocale === 'en' ? 'Access' : '진입' },
          { id: 'CONDITION', label: uiLocale === 'ja' ? '状況' : uiLocale === 'en' ? 'Condition' : '상황' },
          { id: 'GENERAL', label: uiLocale === 'ja' ? 'ヒント' : uiLocale === 'en' ? 'Tips' : '일반팁' },
        ].map((f) => (
          <button
            key={f.id}
            onClick={() => setMemoFilterTag(f.id)}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-medium shrink-0 transition cursor-pointer border ${
              memoFilterTag === f.id
                ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-bold'
                : 'bg-[#1E293B] text-slate-400 border-slate-700/60 hover:text-slate-200'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* 메모 카드 리스트 */}
      {filtered.length === 0 ? (
        <div className="p-[10px] py-8 text-center bg-[#1E293B] rounded-[16px] border border-slate-700/60 text-slate-400 space-y-1">
          <MessageSquare size={28} className="mx-auto text-slate-600" />
          <p className="text-xs">
            {uiLocale === 'ja' ? '現地のヒントを残しましょう' : uiLocale === 'en' ? 'Share local tips for this spot' : '현장 팁을 남기세요'}
          </p>
        </div>
      ) : (
        filtered.map((m) => {
          const isSafety = m.tag === 'SAFETY';
          const isParking = m.tag === 'PARKING';
          const isCondition = m.tag === 'CONDITION';

          const tagBadge = isSafety ? (
            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/40 text-[10px] font-bold">
              안전
            </span>
          ) : isParking ? (
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">
              진입
            </span>
          ) : isCondition ? (
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">
              상황
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-md bg-[#0F172A] text-slate-300 border border-slate-700/60 text-[10px]">
              일반
            </span>
          );

          const dateStr = new Date(m.created_at).toLocaleDateString('ko-KR', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          });

          return (
            <div
              key={m.id}
              className={`p-[10px] rounded-[16px] bg-[#1E293B] space-y-1.5 border transition ${
                isSafety ? 'border-amber-500/40' : 'border-slate-700/60'
              }`}
            >
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-2">
                  {tagBadge}
                  <span className="font-bold text-slate-100 text-xs">{m.user_name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-slate-500 font-mono">{dateStr}</span>
                  {(isAdmin || m.user_name === (currentUser?.name || '') || m.user_id === 'user-me' || (currentUser && m.user_id === currentUser.id)) && (
                    <button
                      onClick={() => {
                        const msg =
                          uiLocale === 'ja'
                            ? 'このメモを削除しますか？'
                            : uiLocale === 'en'
                              ? 'Delete this field note?'
                              : '이 현장 메모를 삭제하시겠습니까?';
                        if (window.confirm(msg)) {
                          onDeleteMemo(m.id);
                        }
                      }}
                      className="p-1 rounded-lg text-slate-500 hover:text-amber-300 hover:bg-[#0F172A] transition"
                      title={isAdmin ? '메모 삭제 (관리자 권한)' : '메모 삭제'}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
              <p className="text-slate-300 text-xs leading-relaxed whitespace-pre-line pl-0.5">
                {m.content}
              </p>
            </div>
          );
        })
      )}
    </div>
  );
};
