import type { FishingSpot } from '../types';

export type SpotMarkerShape = 'circle' | 'hexagon' | 'square';
export type SpotMarkerBorderStyle = 'solid-white' | 'dashed-white' | 'solid-purple';
export type SpotMarkerCategory =
  | 'other_cloud_public'
  | 'my_cloud_public'
  | 'my_cloud_private'
  | 'my_local_public'
  | 'my_local_private'
  | 'admin_other_cloud_private';

export interface SpotMarkerVariant {
  shape: SpotMarkerShape;
  borderStyle: SpotMarkerBorderStyle;
  showLockBadge: boolean;
  category: SpotMarkerCategory;
}

export function isSpotOwnedByUser(spot: Pick<FishingSpot, 'user_id' | 'storage_origin'>, currentUserId?: string | null): boolean {
  if (spot.storage_origin === 'local') return true;
  if (spot.user_id === 'user-me') return true;
  if (currentUserId && spot.user_id === currentUserId) return true;
  return false;
}

/**
 * 포인트 소유자·저장소 출처·공개 여부·관리자 권한에 따른 마커 도형/테두리/배지 판별
 * - 타인 Cloud Public: 원형(circle), 흰 실선
 * - 내 Cloud Public: 육각형(hexagon), 흰 실선
 * - 내 Cloud Private: 육각형(hexagon), 흰 실선 + 🔒 배지
 * - 내 Local Public: 사각형(square), 흰 실선
 * - 내 Local Private: 사각형(square), 점선(dashed-white) + 🔒 배지
 * - Admin이 보는 타인 Cloud Private: 사각형(square), 보라 실선(solid-purple) + 🔒 배지
 */
export function resolveSpotMarkerVariant(
  spot: Pick<FishingSpot, 'user_id' | 'is_public' | 'storage_origin'>,
  currentUserId?: string | null,
  isStrictAdmin: boolean = false
): SpotMarkerVariant {
  const isLocal = spot.storage_origin === 'local';
  const isPrivate = spot.is_public === false;
  const isMine = isSpotOwnedByUser(spot, currentUserId);

  if (isLocal) {
    if (isPrivate) {
      return {
        shape: 'square',
        borderStyle: 'dashed-white',
        showLockBadge: true,
        category: 'my_local_private',
      };
    }
    return {
      shape: 'square',
      borderStyle: 'solid-white',
      showLockBadge: false,
      category: 'my_local_public',
    };
  }

  if (isMine) {
    if (isPrivate) {
      return {
        shape: 'hexagon',
        borderStyle: 'solid-white',
        showLockBadge: true,
        category: 'my_cloud_private',
      };
    }
    return {
      shape: 'hexagon',
      borderStyle: 'solid-white',
      showLockBadge: false,
      category: 'my_cloud_public',
    };
  }

  if (isPrivate && isStrictAdmin) {
    return {
      shape: 'square',
      borderStyle: 'solid-purple',
      showLockBadge: true,
      category: 'admin_other_cloud_private',
    };
  }

  return {
    shape: 'circle',
    borderStyle: 'solid-white',
    showLockBadge: isPrivate,
    category: 'other_cloud_public',
  };
}
