import { describe, it, expect } from 'vitest';
import { clusterProjectedSpots, getClusterRadiusPx, type ProjectedSpotItem } from './spotClustering';
import type { FishingSpot } from '../types';

function makeSpot(id: string, lat: number, lng: number): FishingSpot {
  return {
    id,
    user_id: 'u1',
    author_name: 'tester',
    is_public: true,
    name: id,
    spot_type: 'BREAKWATER',
    lat,
    lng,
    fishing_methods: ['LURE'],
    target_species: ['シーバス'],
    best_tides: ['ALL'],
    best_times: ['DAWN'],
    directions: '',
    description: '',
    photo_urls: [],
    created_at: '2026-12-26T00:00:00Z',
  };
}

describe('spotClustering — dense spot grouping & zoom declustering', () => {
  it('returns 0 cluster radius when zoomed in (level <= 5) or in digital zoom (> 1.0)', () => {
    expect(getClusterRadiusPx(5, 1.0)).toBe(0);
    expect(getClusterRadiusPx(1, 2.0)).toBe(0);
    expect(getClusterRadiusPx(1, 3.0)).toBe(0);
    expect(getClusterRadiusPx(7, 1.0)).toBeGreaterThan(40);
    expect(getClusterRadiusPx(11, 1.0)).toBeGreaterThan(55);
  });

  it('groups nearby spots into a single count badge at wide zoom (level >= 6) and expands them when zoomed in (level <= 5)', () => {
    const items: ProjectedSpotItem[] = [
      { spot: makeSpot('s1', 35.60, 139.80), x: 200, y: 200, isSelected: false, isFavorited: false },
      { spot: makeSpot('s2', 35.62, 139.82), x: 215, y: 210, isSelected: false, isFavorited: true },
      { spot: makeSpot('s3', 35.64, 139.84), x: 225, y: 195, isSelected: false, isFavorited: false },
      { spot: makeSpot('far', 34.60, 135.40), x: 600, y: 500, isSelected: false, isFavorited: false },
    ];

    // Wide zoom (level 9): s1, s2, s3 merge into 1 cluster (count=3, hasFavorite=true); far stays single
    const wide = clusterProjectedSpots(items, 9, 1.0);
    const clusters = wide.filter((e) => e.kind === 'cluster');
    const singles = wide.filter((e) => e.kind === 'single');
    expect(clusters.length).toBe(1);
    expect(clusters[0].kind === 'cluster' && clusters[0].count).toBe(3);
    expect(clusters[0].kind === 'cluster' && clusters[0].hasFavorite).toBe(true);
    expect(singles.length).toBe(1);
    expect(singles[0].kind === 'single' && singles[0].item.spot.id).toBe('far');

    // Close zoom (level 5): all 4 spots render individually
    const close = clusterProjectedSpots(items, 5, 1.0);
    expect(close.every((e) => e.kind === 'single')).toBe(true);
    expect(close.length).toBe(4);
  });

  it('never absorbs the currently selected spot into a cluster', () => {
    const items: ProjectedSpotItem[] = [
      { spot: makeSpot('sel', 35.60, 139.80), x: 200, y: 200, isSelected: true, isFavorited: false },
      { spot: makeSpot('n1', 35.61, 139.81), x: 205, y: 202, isSelected: false, isFavorited: false },
      { spot: makeSpot('n2', 35.62, 139.82), x: 210, y: 204, isSelected: false, isFavorited: false },
    ];

    const res = clusterProjectedSpots(items, 10, 1.0);
    const selectedNode = res.find((e) => e.kind === 'single' && e.item.spot.id === 'sel');
    const clusterNode = res.find((e) => e.kind === 'cluster');
    expect(selectedNode).toBeDefined();
    expect(clusterNode).toBeDefined();
    expect(clusterNode!.kind === 'cluster' && clusterNode!.count).toBe(2);
  });
});
