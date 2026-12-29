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
      ? '初心者ルアー釣りアクション入門ガイド'
      : uiLocale === 'en'
        ? 'Beginner Lure Fishing Action Guide'
        : '초보 루어낚시 가이드';
  const subtitle =
    uiLocale === 'ja'
      ? '用語・ショックリーダー・ロッド角度・重さ・アクション・カウント・根掛かり回避まで完全収録'
      : uiLocale === 'en'
        ? 'Complete workbook: glossary, leader rules, rod angle, weights, actions, countdown, and snag escape'
        : '처음 시작하는 루어낚시 액션 입문 가이드';
  const closeLbl = uiLocale === 'ja' ? '閉じる' : uiLocale === 'en' ? 'Close' : '닫기';
  const iframeSrc =
    uiLocale === 'ja'
      ? './beginner-lure-guide-ja.html'
      : uiLocale === 'en'
        ? './beginner-lure-guide-en.html'
        : './beginner-lure-guide.html';

  return createPortal(
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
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

        <iframe
          title={title}
          src={iframeSrc}
          className="w-full flex-1 border-0 bg-[#0F172A]"
        />
      </div>
    </div>,
    document.body
  );
};
