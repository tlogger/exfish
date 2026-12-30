// Supabase DB 레코드 <-> 앱 도메인 모델(FishingSpot, CatchLog, FishingShop) 직렬화 및 역직렬화
import type { CatchLog, FishingShop, FishingSpot } from '../types';

export function isMissingColumnError(error: any): boolean {
  const msg = String(error?.message || '');
  return error?.code === '42703' || error?.code === 'PGRST204' || msg.includes('updated_at') || msg.includes('is_deleted');
}

export function isMissingTableError(error: any): boolean {
  const msg = String(error?.message || '');
  return (
    error?.code === '42P01' ||
    error?.code === 'PGRST205' ||
    msg.includes('Could not find the table') ||
    msg.includes('does not exist')
  );
}

export function extractMaxTimestamp(records: any[]): string | null {
  let maxIso: string | null = null;
  let maxMs = 0;
  for (const r of records) {
    const candidate = r?.updated_at || r?.created_at;
    if (!candidate) continue;
    const ms = new Date(candidate).getTime();
    if (!Number.isNaN(ms) && ms > maxMs) {
      maxMs = ms;
      maxIso = candidate;
    }
  }
  return maxIso;
}

/** fishing_spots 테이블에 존재하는 컬럼만 추출하여 Supabase 스키마 불일치 에러 방지 */
export function toDbSpotRecord(spot: FishingSpot): Record<string, unknown> {
  // description 필드 끝에 캐스팅 방향, 스위트 스팟(최대 3개), 관련 URL 정보를 안전하게 인코딩하여 스키마 변경 전/후 모두 무결성 유지
  let desc = spot.description || '';
  if (spot.casting_start_deg !== undefined && spot.casting_end_deg !== undefined) {
    const rangeTag = `[CASTING_RANGE:${spot.casting_start_deg},${spot.casting_end_deg}]`;
    if (!desc.includes('[CASTING_RANGE:')) {
      desc = desc ? `${desc}\n${rangeTag}` : rangeTag;
    }
  } else if (spot.casting_directions && spot.casting_directions.length > 0) {
    const castingTag = `[CASTING:${spot.casting_directions.join(',')}]`;
    if (!desc.includes('[CASTING:')) {
      desc = desc ? `${desc}\n${castingTag}` : castingTag;
    }
  }

  // 스위트 스팟 정보 인코딩 (리로드 시 소실 방지)
  if (spot.use_sweet_spot && spot.sweet_spots && spot.sweet_spots.length > 0) {
    try {
      const sweetTag = `[SWEET_SPOTS:${JSON.stringify(spot.sweet_spots)}]`;
      if (!desc.includes('[SWEET_SPOTS:')) {
        desc = desc ? `${desc}\n${sweetTag}` : sweetTag;
      }
    } catch {}
  }

  // 관련 URL 인코딩
  if (spot.related_url && !desc.includes('[RELATED_URL:')) {
    const urlTag = `[RELATED_URL:${spot.related_url.trim()}]`;
    desc = desc ? `${desc}\n${urlTag}` : urlTag;
  }

  return {
    id: spot.id,
    user_id: spot.user_id || 'user-me',
    author_name: spot.author_name || '나의 포인트',
    is_public: spot.is_public ?? false,
    name: spot.name,
    spot_type: spot.spot_type,
    lat: spot.lat,
    lng: spot.lng,
    navi_name: spot.navi_name ?? null,
    navi_url: spot.navi_url ?? null,
    directions: spot.directions ?? '',
    photo_urls: spot.photo_urls ?? [],
    fishing_methods: spot.fishing_methods ?? [],
    target_species: spot.target_species ?? [],
    best_tides: spot.best_tides ?? [],
    best_times: spot.best_times ?? [],
    description: desc,
    created_at: spot.created_at || new Date().toISOString(),
  };
}

/** DB 레코드로부터 FishingSpot 객체로 변환 (description 내 태그 파싱) */
export function fromDbSpotRecord(record: any): FishingSpot {
  let desc = record.description || '';
  let castingDirections: string[] = record.casting_directions || [];
  let castingStartDeg: number | undefined = record.casting_start_deg;
  let castingEndDeg: number | undefined = record.casting_end_deg;
  let useSweetSpot: boolean | undefined = record.use_sweet_spot;
  let sweetSpots: any[] | undefined = record.sweet_spots;
  let relatedUrl: string | undefined = record.related_url;

  if (desc && desc.includes('[CASTING_RANGE:')) {
    const match = desc.match(/\[CASTING_RANGE:(\d+),(\d+)\]/);
    if (match && match[1] && match[2]) {
      castingStartDeg = parseInt(match[1], 10);
      castingEndDeg = parseInt(match[2], 10);
      desc = desc.replace(/\n?\[CASTING_RANGE:[^\]]+\]/, '').trim();
    }
  }

  if (desc && desc.includes('[CASTING:')) {
    const match = desc.match(/\[CASTING:([^\]]+)\]/);
    if (match && match[1]) {
      castingDirections = match[1].split(',').filter(Boolean);
      desc = desc.replace(/\n?\[CASTING:[^\]]+\]/, '').trim();
    }
  }

  if (desc && desc.includes('[SWEET_SPOTS:')) {
    const match = desc.match(/\[SWEET_SPOTS:(\[.*?\])\]/s);
    if (match && match[1]) {
      try {
        const parsed = JSON.parse(match[1]);
        if (Array.isArray(parsed) && parsed.length > 0) {
          sweetSpots = parsed;
          useSweetSpot = true;
        }
      } catch {}
      desc = desc.replace(/\n?\[SWEET_SPOTS:\[.*?\]\]/s, '').trim();
    }
  }

  if (desc && desc.includes('[RELATED_URL:')) {
    const match = desc.match(/\[RELATED_URL:([^\]]+)\]/);
    if (match && match[1]) {
      relatedUrl = match[1].trim();
      desc = desc.replace(/\n?\[RELATED_URL:[^\]]+\]/, '').trim();
    }
  }

  return {
    ...record,
    description: desc,
    casting_directions: castingDirections,
    casting_start_deg: castingStartDeg,
    casting_end_deg: castingEndDeg,
    use_sweet_spot: useSweetSpot,
    sweet_spots: sweetSpots,
    related_url: relatedUrl,
    storage_origin: record.storage_origin ?? 'cloud',
  };
}

/** catch_logs 테이블에 존재하는 컬럼만 추출 */
export function toDbLogRecord(log: CatchLog): Record<string, unknown> {
  // 기존 시스템 태그들을 정리한 후 최신 데이터로 다시 부착
  let memoText = (log.memo || '')
    .replace(/\s*\[CURRENT:[^\]]*\]/g, '')
    .replace(/\s*\[WIND_DIR:[^\]]*\]/g, '')
    .replace(/\s*\[TIME:[^\]]*\]/g, '')
    .replace(/\s*\[HITLESS\]/g, '')
    .trim();

  if (log.current_velocity != null) {
    const velTag = `[CURRENT:${log.current_velocity}${log.current_direction != null ? `@${log.current_direction}` : ''}]`;
    memoText = memoText ? `${memoText} ${velTag}` : velTag;
  }
  if (log.wind_direction != null) {
    const windTag = `[WIND_DIR:${log.wind_direction}]`;
    memoText = memoText ? `${memoText} ${windTag}` : windTag;
  }
  if (log.start_time || log.end_time || log.duration_minutes != null) {
    const timeTag = `[TIME:${log.start_time || ''}~${log.end_time || ''}(${log.duration_minutes ?? ''})]`;
    memoText = memoText ? `${memoText} ${timeTag}` : timeTag;
  }
  if (log.fish_count === 0 || log.is_hitless) {
    memoText = memoText ? `${memoText} [HITLESS]` : '[HITLESS]';
  }

  const isHitless = log.fish_count === 0 || log.is_hitless;

  return {
    id: log.id,
    spot_id: log.spot_id,
    user_id: log.user_id || 'user-me',
    user_name: log.user_name || '나의 조과',
    catch_date: log.catch_date,
    catch_time: log.catch_time,
    lat: log.lat ?? null,
    lng: log.lng ?? null,
    fish_species: log.fish_species,
    fish_size_cm: isHitless ? null : (log.fish_size_cm ?? null),
    fish_count: log.fish_count ?? 0,
    catch_method: log.catch_method,
    lure_bait: log.lure_bait ?? '',
    catch_mul: log.catch_mul,
    tide_state: log.tide_state,
    water_temp: log.water_temp,
    wind_speed: log.wind_speed,
    wind_direction: log.wind_direction ?? null,
    photo_url: log.photo_url ?? null,
    memo: memoText,
    session_id: log.session_id ?? null,
    tackle_snapshot: log.tackle_snapshot ?? null,
    is_public: log.is_public ?? false,
    is_deleted: log.is_deleted ?? false,
    updated_at: log.updated_at || new Date().toISOString(),
    created_at: log.created_at || new Date().toISOString(),
  };
}

/** DB 레코드로부터 CatchLog 객체로 변환 (memo 내 시스템 태그 파싱) */
export function fromDbLogRecord(record: any): CatchLog {
  let memoText = record.memo || '';
  let currentVel = record.current_velocity ?? undefined;
  let currentDir = record.current_direction ?? undefined;
  let windDir = record.wind_direction ?? undefined;
  let startTime = record.start_time ?? undefined;
  let endTime = record.end_time ?? undefined;
  let durationMins = record.duration_minutes ?? undefined;
  let isHitless = (record.fish_count === 0) || (record.is_hitless === true);

  if (memoText && memoText.includes('[CURRENT:')) {
    const match = memoText.match(/\[CURRENT:([0-9.]+)(?:@([0-9.]+))?\]/);
    if (match) {
      if (match[1]) currentVel = parseFloat(match[1]);
      if (match[2]) currentDir = parseFloat(match[2]);
      memoText = memoText.replace(/\s*\[CURRENT:[^\]]*\]/g, '').trim();
    }
  }

  if (memoText && memoText.includes('[WIND_DIR:')) {
    const match = memoText.match(/\[WIND_DIR:([0-9.]+)\]/);
    if (match && match[1]) {
      windDir = parseFloat(match[1]);
      memoText = memoText.replace(/\s*\[WIND_DIR:[^\]]*\]/g, '').trim();
    }
  }

  if (memoText && memoText.includes('[TIME:')) {
    const match = memoText.match(/\[TIME:([^~]*?)~([^(]*?)(?:\(([0-9]+)\))?\]/);
    if (match) {
      if (match[1]) startTime = match[1];
      if (match[2]) endTime = match[2];
      if (match[3]) durationMins = parseInt(match[3], 10);
      memoText = memoText.replace(/\s*\[TIME:[^\]]*\]/g, '').trim();
    }
  }

  if (memoText && memoText.includes('[HITLESS]')) {
    isHitless = true;
    memoText = memoText.replace(/\s*\[HITLESS\]/g, '').trim();
  }

  return {
    ...record,
    memo: memoText,
    start_time: startTime,
    end_time: endTime,
    duration_minutes: durationMins,
    wind_direction: windDir,
    is_hitless: isHitless || record.fish_count === 0,
    fish_count: record.fish_count ?? 0,
    current_velocity: currentVel,
    current_direction: currentDir,
    session_id: record.session_id ?? null,
    tackle_snapshot: record.tackle_snapshot ?? null,
    is_public: record.is_public ?? false,
    is_deleted: record.is_deleted ?? false,
    updated_at: record.updated_at ?? record.created_at,
  };
}

export function fromDbShopRecord(raw: any): FishingShop {
  return {
    id: String(raw.id),
    user_id: String(raw.user_id || ''),
    author_name: String(raw.author_name || '관리자'),
    is_public: raw.is_public !== false,
    name: String(raw.name || ''),
    lat: Number(raw.lat),
    lng: Number(raw.lng),
    navi_name: raw.navi_name || undefined,
    navi_url: raw.navi_url || undefined,
    kakao_place_id: raw.kakao_place_id || undefined,
    has_restroom: Boolean(raw.has_restroom),
    has_store: Boolean(raw.has_store),
    is_promoted: Boolean(raw.is_promoted),
    promoted_until: raw.promoted_until || undefined,
    promo_badge_text: raw.promo_badge_text || undefined,
    is_deleted: Boolean(raw.is_deleted),
    created_at: raw.created_at || new Date().toISOString(),
    updated_at: raw.updated_at || raw.created_at || undefined,
  };
}
