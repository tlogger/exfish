import React, { useId } from 'react';
import { Fish, Anchor, Waves, Lock } from 'lucide-react';
import { FishingMethod } from '../types';
import type { SpotMarkerVariant } from '../utils/spotMarkerStyle';

interface MaterialSpotMarkerProps {
  methods: FishingMethod[];
  isSelected?: boolean;
  isFavorited?: boolean;
  variant?: SpotMarkerVariant;
}

const DEFAULT_VARIANT: SpotMarkerVariant = {
  shape: 'circle',
  borderStyle: 'solid-white',
  showLockBadge: false,
  category: 'other_cloud_public',
};

/**
 * 모던 머티리얼 낚시 포인트 마커 (SVG 3도형 + 배지 이중 인코딩)
 * - 타인 Cloud Public: 원형(circle), 흰 실선
 * - 내 Cloud: 육각형(hexagon), 흰 실선 (Private 시 우하단 🔒 배지)
 * - 내 Local: 사각형(square), 흰 실선 / Private 시 흰 점선 + 우하단 🔒 배지
 * - Admin 타인 Cloud Private: 사각형(square), 보라 실선 + 우하단 🔒 배지
 * - 장르 색상: 루어(Sky Fish), 원투(Amber Anchor), 찌낚시(Rose Waves), 복합(Indigo/Teal Fish)
 */
export const MaterialSpotMarker: React.FC<MaterialSpotMarkerProps> = ({
  methods = [],
  isSelected = false,
  isFavorited = false,
  variant = DEFAULT_VARIANT,
}) => {
  const gradId = useId();
  const hasLure = methods.includes('LURE');
  const hasFloat = methods.includes('FLOAT');
  const hasSurf = methods.includes('SURF');

  const methodCount = (hasLure ? 1 : 0) + (hasFloat ? 1 : 0) + (hasSurf ? 1 : 0);

  let ringColor = '#0284C7';
  let gradStops: [string, string, string?] = ['#0EA5E9', '#2563EB'];
  let primaryType: 'LURE' | 'FLOAT' | 'SURF' | 'COMBO' = 'LURE';

  if (methodCount >= 2) {
    primaryType = 'COMBO';
    ringColor = '#4F46E5';
    gradStops = ['#6366F1', '#14B8A6', '#06B6D4'];
  } else if (hasFloat) {
    primaryType = 'FLOAT';
    ringColor = '#E11D48';
    gradStops = ['#F43F5E', '#DB2777'];
  } else if (hasSurf) {
    primaryType = 'SURF';
    ringColor = '#D97706';
    gradStops = ['#F59E0B', '#EA580C'];
  }

  const strokeColor = variant.borderStyle === 'solid-purple' ? '#C084FC' : '#FFFFFF';
  const strokeDasharray = variant.borderStyle === 'dashed-white' ? '3.2 2.2' : undefined;

  return (
    <div className="relative flex items-center justify-center select-none pointer-events-auto">
      {/* 선택 시 외곽 펄스 파동 링 */}
      {isSelected && (
        <span
          className="absolute w-10 h-10 rounded-full animate-ping opacity-60"
          style={{ backgroundColor: ringColor }}
        />
      )}

      {/* 마커 본체: SVG 정밀 다각형(28~31px) + 시인성 높은 외곽선 */}
      <div
        className={`relative flex items-center justify-center w-[29px] h-[29px] sm:w-[32px] sm:h-[32px] transition-transform duration-200 ${
          isSelected ? 'scale-115' : 'hover:scale-110'
        }`}
        style={{
          filter: isSelected
            ? `drop-shadow(0 0 8px ${ringColor}) drop-shadow(0 2px 6px rgba(0,0,0,0.65))`
            : 'drop-shadow(0 2px 4px rgba(0,0,0,0.5))',
        }}
      >
        <svg viewBox="0 0 32 32" className="absolute inset-0 w-full h-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={gradStops[0]} />
              {gradStops[2] ? (
                <>
                  <stop offset="50%" stopColor={gradStops[1]} />
                  <stop offset="100%" stopColor={gradStops[2]} />
                </>
              ) : (
                <stop offset="100%" stopColor={gradStops[1]} />
              )}
            </linearGradient>
          </defs>

          {/* 선택 시 시안 외곽 링 */}
          {isSelected && variant.shape === 'circle' && (
            <circle cx="16" cy="16" r="15.2" fill="none" stroke="#67E8F9" strokeWidth="1.6" />
          )}
          {isSelected && variant.shape === 'hexagon' && (
            <polygon
              points="16,0.5 29.8,8.3 29.8,23.7 16,31.5 2.2,23.7 2.2,8.3"
              fill="none"
              stroke="#67E8F9"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          )}
          {isSelected && variant.shape === 'square' && (
            <rect x="1.2" y="1.2" width="29.6" height="29.6" rx="6" fill="none" stroke="#67E8F9" strokeWidth="1.6" />
          )}

          {variant.shape === 'circle' && (
            <circle
              cx="16"
              cy="16"
              r="13.5"
              fill={`url(#${gradId})`}
              stroke={strokeColor}
              strokeWidth="2.2"
              strokeDasharray={strokeDasharray}
            />
          )}

          {variant.shape === 'hexagon' && (
            <polygon
              points="16,2 28.2,9 28.2,23 16,30 3.8,23 3.8,9"
              fill={`url(#${gradId})`}
              stroke={strokeColor}
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeDasharray={strokeDasharray}
            />
          )}

          {variant.shape === 'square' && (
            <rect
              x="2.8"
              y="2.8"
              width="26.4"
              height="26.4"
              rx="5"
              fill={`url(#${gradId})`}
              stroke={strokeColor}
              strokeWidth="2.2"
              strokeDasharray={strokeDasharray}
            />
          )}
        </svg>

        {/* 중앙 장르 아이콘 */}
        <div className="relative z-10 flex items-center justify-center">
          {primaryType === 'LURE' && <Fish size={15} className="text-white" strokeWidth={2.3} />}
          {primaryType === 'SURF' && <Anchor size={14} className="text-white" strokeWidth={2.3} />}
          {primaryType === 'FLOAT' && <Waves size={14} className="text-white" strokeWidth={2.3} />}
          {primaryType === 'COMBO' && <Fish size={15} className="text-white" strokeWidth={2.3} />}
        </div>

        {/* 즐겨찾기(찜) 황금 스타 미니 배지 (우상단) */}
        {isFavorited && (
          <div className="absolute -top-1 -right-1 z-20 w-3.5 h-3.5 rounded-full bg-amber-400 border border-slate-900 flex items-center justify-center shadow">
            <svg viewBox="0 0 24 24" className="w-2.5 h-2.5 fill-slate-950 text-slate-950">
              <polygon points="12,2 15,9 22,9 17,14 19,21 12,17 5,21 7,14 2,9 9,9" />
            </svg>
          </div>
        )}

        {/* 비공개(Private) 자물쇠 미니 배지 (우하단) */}
        {variant.showLockBadge && (
          <div
            className={`absolute -bottom-1 -right-1 z-20 w-3.5 h-3.5 rounded-full border border-slate-950 flex items-center justify-center shadow ${
              variant.borderStyle === 'solid-purple' ? 'bg-purple-400 text-slate-950' : 'bg-slate-900 text-amber-300'
            }`}
          >
            <Lock size={8} strokeWidth={2.8} />
          </div>
        )}
      </div>
    </div>
  );
};
