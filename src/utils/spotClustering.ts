import type { FishingSpot } from '../types';

export interface ProjectedSpotItem {
  spot: FishingSpot;
  x: number;
  y: number;
  isSelected: boolean;
  isFavorited: boolean;
}

export interface SpotClusterGroup {
  kind: 'cluster';
  id: string;
  x: number;
  y: number;
  lat: number;
  lng: number;
  count: number;
  spots: FishingSpot[];
  hasFavorite: boolean;
}

export interface SingleSpotNode {
  kind: 'single';
  item: ProjectedSpotItem;
}

export type ClusteredMapItem = SpotClusterGroup | SingleSpotNode;

/**
 * 줌 레벨(카카오 기준: 숫자가 작을수록 확대, level 1=20m, 5=200m, 12=전국)에 따른
 * 화면 픽셀 클러스터링 반경(px) 산출.
 * - level <= 5 (근접 연안/방파제 확대): 0 반환 (클러스터링 해제, 모든 개별 포인트 표시)
 * - level 6~8 (시/군 권역): 54px
 * - level >= 9 (도/전국 광역): 68px
 */
export function getClusterRadiusPx(level: number, digitalZoom = 1.0): number {
  if (digitalZoom > 1.0 || level <= 5) return 0;
  if (level <= 8) return 54;
  return 68;
}

/**
 * 화면 픽셀 좌표 기반 고속 그리디 클러스터링 (O(N·K), 60fps 패닝 시 < 0.2ms)
 * - 현재 선택된 포인트(isSelected)는 항상 개별 마커로 유지되어 시야에서 사라지지 않음
 * - 반경 내에 2개 이상 밀집된 포인트는 그룹화하여 개수 배지(SpotClusterGroup)로 통합
 */
export function clusterProjectedSpots(
  items: ProjectedSpotItem[],
  level: number,
  digitalZoom = 1.0
): ClusteredMapItem[] {
  const radius = getClusterRadiusPx(level, digitalZoom);
  if (radius <= 0 || items.length <= 1) {
    return items.map((item) => ({ kind: 'single', item }));
  }

  const radiusSq = radius * radius;
  const output: ClusteredMapItem[] = [];
  const buckets: {
    members: ProjectedSpotItem[];
    sumX: number;
    sumY: number;
    sumLat: number;
    sumLng: number;
  }[] = [];

  for (const item of items) {
    // 선택된 포인트는 클러스터에 흡수하지 않고 항상 개별 표시
    if (item.isSelected) {
      output.push({ kind: 'single', item });
      continue;
    }

    let matchedBucket: (typeof buckets)[number] | null = null;
    for (const b of buckets) {
      const cx = b.sumX / b.members.length;
      const cy = b.sumY / b.members.length;
      const dx = item.x - cx;
      const dy = item.y - cy;
      if (dx * dx + dy * dy <= radiusSq) {
        matchedBucket = b;
        break;
      }
    }

    if (matchedBucket) {
      matchedBucket.members.push(item);
      matchedBucket.sumX += item.x;
      matchedBucket.sumY += item.y;
      matchedBucket.sumLat += item.spot.lat;
      matchedBucket.sumLng += item.spot.lng;
    } else {
      buckets.push({
        members: [item],
        sumX: item.x,
        sumY: item.y,
        sumLat: item.spot.lat,
        sumLng: item.spot.lng,
      });
    }
  }

  for (const b of buckets) {
    if (b.members.length === 1) {
      output.push({ kind: 'single', item: b.members[0] });
    } else {
      const n = b.members.length;
      output.push({
        kind: 'cluster',
        id: `cluster-${b.members.map((m) => m.spot.id).sort().slice(0, 3).join('_')}-${n}`,
        x: b.sumX / n,
        y: b.sumY / n,
        lat: b.sumLat / n,
        lng: b.sumLng / n,
        count: n,
        spots: b.members.map((m) => m.spot),
        hasFavorite: b.members.some((m) => m.isFavorited),
      });
    }
  }

  return output;
}
