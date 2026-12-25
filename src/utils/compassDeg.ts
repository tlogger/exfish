/**
 * 공용 8방위 -> 방위각(0° 북쪽 시계방향) 매핑 유틸리티
 * castingLanding.ts, spotComparison.ts, biteScore.ts, mapCanvasTypes.ts 중복 제거용 단일 소스
 */
export const COMPASS_DEG_8: Record<string, number> = {
  N: 0,
  NE: 45,
  E: 90,
  SE: 135,
  S: 180,
  SW: 225,
  W: 270,
  NW: 315,
  북: 0,
  북동: 45,
  동: 90,
  남동: 135,
  남: 180,
  남서: 225,
  서: 270,
  북서: 315,
};

export function parseCompassDirectionDeg(dir: string | null | undefined): number | null {
  if (!dir) return null;
  const key = dir.trim().toUpperCase();
  if (key in COMPASS_DEG_8) return COMPASS_DEG_8[key];
  const raw = dir.trim();
  if (raw in COMPASS_DEG_8) return COMPASS_DEG_8[raw];
  return null;
}
