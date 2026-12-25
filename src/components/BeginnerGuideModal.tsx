import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface BeginnerGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const BeginnerGuideModal: React.FC<BeginnerGuideModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <div className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-3xl h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <header className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 bg-[#0F172A]">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white truncate">초보 루어낚시 가이드</h2>
            <p className="text-xs sm:text-[13px] text-slate-400 truncate mt-0.5">
              처음 시작하는 루어낚시 액션 입문 가이드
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

        <iframe
          title="처음 시작하는 루어낚시 액션 입문 가이드"
          src="./beginner-lure-guide.html"
          className="w-full flex-1 border-0 bg-[#0F172A]"
        />
      </div>
    </div>,
    document.body
  );
};
