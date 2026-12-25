# Goldfish Annotated Review Report

**Status:** resolved
**Target:** `G:\내 드라이브\all\Private\obsidian\Luke\20_Tech & Hobby\agentic\ExFish\ExFish v6 설계 문서.md` (`Lines 1-395`)

## Prioritized Findings & AI Suggestions

### A1. Supabase RLS 정책 및 비공개 읽기·쓰기 경계 확정 [`egm-design`, `egm-zoom-out`, `egm-codebase-details`] - Severity: Blocker
*   **Affected Scope:** Lines 38, 124-139, 275, 296-310 (`Goals G4`, `Technical Plan 1.1~1.3`, `Target Files 1, 4`)
*   **Discrepancy Description:** 클라이언트 번들(`src/utils/cloudDb.ts`)에 `DEFAULT_SUPABASE_KEY`가 노출되어 있어 `anon` SELECT RLS를 `is_public = true AND is_deleted = false`로 잠그지 않으면 누구나 Supabase REST API를 직접 호출해 `/api/exfish-master`를 우회하고 비공개 데이터를 탈취할 수 있다. 반대로 RLS만 잠그면 기존 클라이언트 직접 쓰기(`saveCloudSpot` 등)가 즉시 실패한다.
*   **Rationale:** Stage 8 검토 결과 다중 CRUD API나 Custom JWT는 1인 개발 기준 과설계이며, 아래 두 최소 경로 중 하나를 작성자가 선택해야 한다: (1) `anon` RLS를 공개 읽기 전용으로 잠그고 `/api/my-private-data`(또는 `/api/user-data`) 1개 엔드포인트에 비공개 `GET` + 인증 쓰기(`POST/PATCH/DELETE`, 테이블 화이트리스트 + 서버 강제 `user_id`) 멀티플렉싱, 또는 (2) PR 1의 G4 범위를 "공개 CDN 캐시 오염 차단"으로 축소하고 RLS 잠금 + 인증 쓰기 전환을 PR 1.5로 분리.
*   ***AI Suggestion:*** ESCALATE
*   ***Justification:*** 두 방안 모두 기술적으로 타당하며 보안 즉시성(방안 1)과 PR 1 배포 속도(방안 2) 간 제품·운영 트레이드오프가 다르므로 작성자(Luke)의 명시적 결정이 필요하다.
*   ***Proposed Edit:***
    *   Location: `Goals (G4)`, `Open Questions`, `Technical Plan 1.2`, `Target Files #1, #4`
    *   Change: 작성자가 방안 1 또는 방안 2를 선택한 뒤 해당 경계와 RLS SQL을 문서에 반영한다.

### A2. `verifyUserSessionToken` 기존 시그니처 보존 및 OAuth(Kakao/Naver) `access_token` 전달·세션 전환 보완 [`egm-codebase-details`, `egm-implementation-readiness`, `egm-design`] - Severity: Blocker
*   **Affected Scope:** Lines 101, 131-133, 275, 300-303, 308-310, 334-336 (`Technical Plan 1.2`, `Target Files 2, 4, 10`)
*   **Discrepancy Description:** `api/_lib/auth.ts:63`에 이미 `verifyUserSessionToken(authHeader: string | undefined)`가 export되어 `api/zones.ts:66`에서 사용 중이다. 시그니처를 `(req)`로 바꾸면 `api/zones.ts`가 파손된다. 또한 `oauthService.ts`에서 Kakao는 `code` 교환 후 `tokenData.access_token`을 폐기하고, Naver는 `directUser.access_token`에만 담으며, 검증 실패 시 `Math.random()` 폴백이 존재한다. 기존 30일 로그인 사용자는 만료된 소셜 토큰이 없어 v6 직후 비공개 조회가 실패한다. `api/_lib/auth.ts:47`은 `AUTH_SESSION_SECRET` 부재 시 `SUPABASE_SERVICE_ROLE_KEY`를 폴백 서명 키로 혼용한다.
*   **Rationale:** 기존 `api/zones.ts` 호환성과 실제 OAuth 공급자 토큰 경로를 맞추지 않으면 배포 즉시 인증 장애가 발생한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 코드베이스 실사로 확인된 확실한 시그니처 충돌 및 런타임 결함이다.
*   ***Proposed Edit:***
    *   Location: `Technical Plan 1.2` (Lines 131-133) & `Target Files #2, #4, #10` (Lines 300-310, 334-336)
    *   Change: 기존 `verifyUserSessionToken(req.headers?.authorization)` 시그니처 유지, 공급자별 ID 매핑(`${provider}_${id}`: Google `sub`, Kakao `String(id)`, Naver `response.id`), Kakao `tokenData.access_token` 및 Naver/Kakao 콜백 `directUser.access_token` 전달 경로, `Math.random()` 폴백 제거(401 반환), `AUTH_SESSION_SECRET` 필수화, HMAC 토큰 저장 키(`exfish_user_session_token`), 기존 로그인 사용자 대상 1회 재로그인 안내 배너를 명시한다.

### A3. CUJ 2 등바람(Tailwind) 사잇각 모순 수정 (`≤ 60°` → `≥ 120°`) 및 0°/360° 원형 중점 공식 명시 [`egm-comprehension`, `egm-design`, `egm-zoom-out`, `egm-implementation-readiness`] - Severity: Blocker
*   **Affected Scope:** Lines 65, 152-153, 164, 364, 375 (`CUJ 2`, `Technical Plan 2.1~2.2`, `Target Files 15, 17`)
*   **Discrepancy Description:** 본문(Lines 153, 164, 364, 375)은 `windDirection`(바람이 불어오는 방위 From) 기준 `≥ 120°`를 등바람으로 정의했으나 `CUJ 2`(Line 65)만 `≤ 60°`(맞바람)로 반대로 기술했다. 또한 북쪽 경계(`315°~45°`)를 걸치는 캐스팅 아크의 단순 산술 평균은 정남(`180°`)으로 뒤집힌다.
*   **Rationale:** 물리 정의 모순을 방치하면 구현·테스트가 정반대로 작성된다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 4개 스테이지에서 동일하게 지적된 명백한 오타 및 기하 경계 누락이다.
*   ***Proposed Edit:***
    *   Location: `CUJ 2` (Line 65), `Technical Plan 2.1` (Lines 152-153), `Target Files #15` (Line 363)
    *   Change: Line 65의 `사잇각 ≤ 60°`를 `사잇각 ≥ 120°`로 수정하고, `windDirection = 바람이 불어오는 방위(From)` 전제와 시계방향 원형 중점 공식 `(start + ((end - start + 360) % 360) / 2) % 360`을 명시한다.

### A4. Capacitor Android 교차 출처 `ETag`/`If-None-Match` CORS 헤더 추가 및 스냅샷 경계 확정 [`egm-design`, `egm-zoom-out`, `egm-implementation-readiness`] - Severity: Blocker
*   **Affected Scope:** Lines 77, 123-129, 278-281, 304-306, 328 (`CUJ 4`, `Technical Plan 1.1`, `NFR`, `Target Files 3, 8`)
*   **Discrepancy Description:** `api/exfish-master.ts:12`에 `If-None-Match` 허용 및 `Access-Control-Expose-Headers: ETag`가 없어 Capacitor Android(`https://localhost`)에서 304 캐시가 무력화된다. 또한 무제한 `select=*`는 PostgREST 1,000행 절단과 1건 작성 시 1,000명 `ETag` 동시 무효화 위험이 있다.
*   **Rationale:** 네이티브 앱의 304 동작과 1,000 VU 스냅샷 크기 제한을 동시에 보장해야 한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** `api/exfish-master.ts:12` 코드 확인 결과 실제 누락된 CORS 헤더이며, Stage 8의 스냅샷 경계 단순화가 Egress 및 `localStorage` 5MB 보호에 필수적이다.
*   ***Proposed Edit:***
    *   Location: `Technical Plan 1.1` (Lines 122-129) & `Target Files #3, #8` (Lines 304-306, 328)
    *   Change: `Access-Control-Allow-Headers: Content-Type, If-None-Match` 및 `Access-Control-Expose-Headers: ETag` 추가, `fishing_spots`/`fishing_shops`(명시적 컬럼 프로젝션, `limit=1000`), `catch_logs`(최근 90일·최신 500건 상한), `spot_memos`/`shop_memos`(`spot_id`/`shop_id` 온디맨드 5분 CDN 캐시)로 스냅샷 경계를 확정한다.

### A5. `MarineData.hourly.wavePeriod` 추가 및 `toDbLogRecord`/`fromDbLogRecord` 신규 컬럼 매핑 명시 [`egm-codebase-details`, `egm-implementation-readiness`] - Severity: Blocker
*   **Affected Scope:** Lines 328, 340, 349, 363 (`Target Files 8, 11, 13, 15`)
*   **Discrepancy Description:** `src/utils/weatherApi.ts:374`의 Open-Meteo Marine 쿼리와 `src/types/index.ts:154-160`의 `MarineData.hourly`에 `wave_period`가 없어 미래 시점 너울 에너지(`waveHeight ** 2 * wavePeriod`) 계산이 불가하다. 또한 `cloudDb.ts:79-131`의 `toDbLogRecord`가 수동 화이트리스트 방식이라 신규 4개 컬럼 매핑이 필요하다.
*   **Rationale:** 누락 시 미래 너울 정렬과 세션 다채비 DB 저장이 모두 런타임에 무력화된다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 실제 소스 코드 대조로 검증된 필수 누락 항목이다.
*   ***Proposed Edit:***
    *   Location: `Target Files #8, #11, #13` (Lines 328, 340, 349)
    *   Change: `MarineData.hourly`에 `wavePeriod?: number[]` 추가, `weatherApi.ts:374` 쿼리에 `wave_period` 포함 및 캐시 키 버전 상향(`exfish_marine_v3_` → `exfish_marine_v4_`), `cloudDb.ts` `toDbLogRecord`/`fromDbLogRecord`에 `session_id`, `tackle_snapshot`, `is_public`, `is_deleted` 매핑 추가를 명시한다.

### A6. 사진 업로드 누락 파일(`package.json`, `exifExtractor.ts`, `SpotFormModal.tsx`), HTTP 계약 명세 및 `PhotoStorageAdapter` YAGNI 제거 [`egm-codebase-details`, `egm-implementation-readiness`, `egm-zoom-out`] - Severity: Blocker
*   **Affected Scope:** Lines 103, 108, 214-225, 276-281, 312-319, 328 (`Technical Plan 4`, `NFR`, `Target Files 5, 6, 8`)
*   **Discrepancy Description:** `@vercel/blob`, `sharp`, `tsx` 패키지와 `package.json`, `src/utils/exifExtractor.ts`(현재 1200px JPEG Base64 반환), `src/components/SpotFormModal.tsx`가 Target Files에서 누락되었고 `/api/upload-photo.ts`의 HTTP 계약과 실패 UX가 미정의다. 한편 단일 구현체 `PhotoStorageAdapter` 추상화와 고아 Blob 정리 배치는 1인 개발 기준 과설계다.
*   **Rationale:** 실제 호출 경로를 빠짐없이 연결하고 폼 최종 제출 시점 직접 Blob 업로드로 단순화해야 한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Stage 8·9 합치 결과로, 불필요한 추상화는 제거하면서 누락된 파일과 HTTP 계약을 빈틈없이 보강한다.
*   ***Proposed Edit:***
    *   Location: `Technical Plan 4` (Lines 214-225), `NFR` (Lines 276-281), `Target Files #5, #6, #8` (Lines 312-328)
    *   Change: `api/_lib/photoStorage.ts` 제거 및 `api/upload-photo.ts`에서 `@vercel/blob` 직접 호출(Raw Binary + `bodyParser: false`, `Content-Type`·`X-Photo-Folder` 헤더, 실패 시 저장 중단·재시도 토스트), 폼 최종 제출 시점 업로드로 고아 Blob 차단, `package.json`·`src/utils/exifExtractor.ts`(1280px WebP ≤300KB Blob)·`src/components/SpotFormModal.tsx`를 Target Files에 추가, NFR에 1줄 R2 전환 트리거("Vercel Blob 월 무료 전송량 80% 도달 시 R2 이관 검토")를 명시한다.

### A7. 세션 다채비 저장 시 `CatchLogModal` ↔ `App.tsx` 배치 콜백·UUID·인사이트 렌더 위치 명세 및 컴포넌트 명칭 통일 [`egm-codebase-details`, `egm-implementation-readiness`, `egm-comprehension`] - Severity: Blocker
*   **Affected Scope:** Lines 88, 185, 205, 334-336, 353-358 (`Diagram`, `3.1`, `3.3`, `Target Files 10, 14`)
*   **Discrepancy Description:** `onSaveLog`가 단건 콜백이고 `App.tsx:1013`이 `'log-' + Date.now()`를 써서 다건 저장 시 ID 충돌이 발생하며, 저장 즉시 `onClose()`를 호출해 A/B 대조 인사이트 표시 위치와 `editingLog` 수정 모드 동작이 미정의다. 또한 `SessionCatchLogger`와 `SessionRigRows.tsx` 명칭이 혼재되어 있다.
*   **Rationale:** 구현자가 모달·상태 계약을 임의 추측하지 않도록 정확한 콜백과 렌더 위치를 고정해야 한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 실제 `CatchLogModal.tsx`·`App.tsx` 시그니처와 대조해 확인된 필수 보강 사항이다.
*   ***Proposed Edit:***
    *   Location: Lines 88, 185, 205 & `Target Files #10, #14` (Lines 334-336, 353-358)
    *   Change: `SessionCatchLogger` 명칭을 `CatchLogModal` / `SessionRigRows.tsx`로 통일하고, `onSaveSessionLogs(logs)` 배치 콜백, `crypto.randomUUID()` 기반 `id`/`session_id`, `editingLog` 시 단건 수정 모드 유지, 인사이트 렌더 위치(모달 입력 중 실시간 프리뷰 + `SpotDetailPanel` LOGS 탭 동일 `session_id` 그룹 카드)를 명시한다.

---

### A8. 3단계 독립 배포 마일스톤(PR 1 → PR 2 → PR 3) 강제 분리 [`egm-zoom-out`] - Severity: Major
*   **Affected Scope:** Lines 290-294 (`Detailed Implementation Plan`)
*   **Discrepancy Description:** 긴급 보안·Egress 핫픽스가 UI 개발 완료까지 지연되고 단일 릴리스 장애 반경이 커진다.
*   **Rationale:** 보안 핫픽스를 독립 선행 배포할 수 있어야 한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 1인 개발 릴리스 리스크를 크게 낮추는 구조 개선이다.
*   ***Proposed Edit:***
    *   Location: `Detailed Implementation Plan` 도입부 (Line 292)
    *   Change: PR 1(보안·RLS/인증·CDN·로컬 모드 선행 배포) → PR 2(사진 이관·90일 과거 복원·다채비 복기) → PR 3(Multi-Spot 비교·컴팩트 HUD·등바람 대피) 3개 독립 머지·검증 게이트로 명시한다.

### A9. `pendingOverrides` 6분 고정 TTL + Tombstone + 로그아웃 즉시 폐기로 단순화 [`egm-design`, `egm-zoom-out`, `egm-implementation-readiness`] - Severity: Major
*   **Affected Scope:** Lines 89, 128, 328, 340 (`Technical Plan 1.1`, `Target Files 8, 11`)
*   **Discrepancy Description:** `FishingSpot`/`CatchLog`에 `updated_at` 필드가 없고, 클라이언트-서버 시계 오차 및 삭제(tombstone)·로그아웃 정리 규칙이 빠져 있다.
*   **Rationale:** 시계 비교 대신 CDN TTL(5분)보다 긴 6분 고정 TTL과 tombstone으로 단순화하면 시계 오차와 삭제 버그를 모두 제거할 수 있다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Stage 5·7·8·9 공통 합의안이다.
*   ***Proposed Edit:***
    *   Location: `Technical Plan 1.1` (Line 128) & `Target Files #8` (Line 328)
    *   Change: `local_updated_at > server_updated_at` 비교를 제거하고 `PendingOverrideEntry<T> = { op: 'upsert' | 'delete'; data?: T; expiresAt: number }` (6분 고정 TTL) 및 로그아웃 시 비공개 캐시·`pendingOverrides` 즉시 폐기 규칙으로 교체한다.

### A10. 비공개 포인트 소속 `spot_memos`를 `/api/my-private-data`에 포함 [`egm-design`, `egm-comprehension`] - Severity: Major
*   **Affected Scope:** Lines 126, 133, 306, 310 (`Technical Plan 1.1~1.2`, `Target Files 3, 4`)
*   **Discrepancy Description:** 공개 스냅샷에서 비공개 포인트 메모를 제외했으나 `/api/my-private-data`가 `spot_memos`를 반환하지 않아 본인 비공개 포인트 메모가 유실된다.
*   **Rationale:** 비공개 포인트 소유자가 자신의 메모를 정상 조회할 수 있어야 한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 명백한 기능 사각지대다.
*   ***Proposed Edit:***
    *   Location: `Technical Plan 1.2` (Line 133) & `Target Files #4` (Line 310)
    *   Change: `/api/my-private-data` 반환 페이로드에 본인 비공개 포인트에 연결된 `spot_memos`를 포함하고, 공개 `spot_memos`/`shop_memos`는 `spot_id`/`shop_id` 온디맨드 5분 CDN 캐시 + PostgREST `!inner` 조인으로 단일 쿼리 처리함을 명시한다.

### A11. `VITE_DATA_MODE=local` 시 `oauthService.ts` Supabase 우회 및 `storage.ts` Unsplash 시드 제거 [`egm-codebase-details`, `egm-zoom-out`] - Severity: Major
*   **Affected Scope:** Lines 138, 262, 327, 336 (`Technical Plan 1.3`, `Alternative F`, `Target Files 8, 10`)
*   **Discrepancy Description:** `oauthService.ts:494-507`이 직접 `user_accounts`에 `upsert`해 로컬 모드 0-Supabase 목표를 위반하며, `storage.ts`의 `INITIAL_SPOTS`에 Unsplash URL 5건이 남아 있다. 또한 `public/seed/` 파일이 Target Files에 없다.
*   **Rationale:** 로컬 개발 중 Supabase 호출 0건과 불량 사진 재유입 차단을 보장해야 한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 실제 코드베이스에서 확인된 직접 호출 및 시드 오염 경로다.
*   ***Proposed Edit:***
    *   Location: `Technical Plan 1.3` (Line 138), `Target Files #8, #10` (Lines 324-336)
    *   Change: `oauthService.ts`의 `user_accounts` upsert에 `getDataMode() === 'local'` 스킵 가드 추가, `public/seed/` 모호 표기를 제거하고 `src/utils/storage.ts`(Unsplash URL 5건 제거) 기반 인메모리 TS 시드로 단일화하며 `storage.ts`를 Target Files에 추가한다.

### A12. `tacklePresets.ts` 기존 `localStorage` 17키 + 사용자별 쿠키 이관 및 `apiBase.ts` 네이티브 판별 통합 [`egm-zoom-out`, `egm-codebase-details`] - Severity: Major
*   **Affected Scope:** Lines 140, 171, 320-322, 342-344 (`Technical Plan 1.3, 3.1`, `Target Files 7, 12`)
*   **Discrepancy Description:** `tackleCalibration.ts`가 이미 17개 `localStorage` 키와 사용자별 쿠키(`exfish_tackle_u_<hash>`)를 사용 중이며 `App.tsx:87`이 `syncTackleWithUserCookie`를 호출한다. 또한 네이티브 판별이 `nativeBridge.ts`·`oauthService.ts`·`cloudDb.ts`에 3중 분산되어 있다.
*   **Rationale:** 기존 사용자 채비 유실 방지 및 중복 네이티브 판별 제거가 필요하다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 기존 코드베이스 자산을 안전하게 승계하기 위한 필수 보강이다.
*   ***Proposed Edit:***
    *   Location: `Technical Plan 1.3, 3.1` & `Target Files #7, #12`
    *   Change: `tacklePresets.ts` 최초 마이그레이션 순서를 `기존 localStorage 17키 → 글로벌/사용자별 쿠키(exfish_tackle_v1, exfish_tackle_u_*) → 쿠키 만료 삭제`로 명시하고 `syncTackleWithUserCookie`·`exfish_tackle_updated` 호환 래퍼를 유지한다. `apiBase.ts`는 `nativeBridge.ts`의 `isNativePlatform()`을 재사용하도록 통합한다.

### A13. 최근 90일 과거 환경 복원 세부 계약 보강 (`khoaApi`, `weatherApi`, `catchSync`, `openmeteo-proxy`) [`egm-design`, `egm-implementation-readiness`, `egm-comprehension`] - Severity: Major
*   **Affected Scope:** Lines 96, 187-191, 346-351 (`Technical Plan 3.2`, `Target Files 13`)
*   **Discrepancy Description:** `khoaApi.ts`가 페이지 마지막 레코드만 반환하는 문제, `CatchSyncResult`의 `wave_height`/`wave_period` 누락, 조류 폴백 수식 미정의, 확정 과거 날짜의 `openmeteo-proxy` 30분 짧은 캐시, `/api-openmeteo/*` → `/api/openmeteo-proxy` 리라이트 설명 누락이 있다.
*   **Rationale:** 구현 시 과거 복원 정확도와 캐시 효율을 확정해야 한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 실제 `khoaApi.ts`·`catchSync.ts` 구현과 직접 연결된 필수 계약이다.
*   ***Proposed Edit:***
    *   Location: `Technical Plan 3.2` (Lines 187-191) & `Target Files #13` (Lines 346-351)
    *   Change: `vercel.json`의 `/api-openmeteo/:path*` → `/api/openmeteo-proxy` 리라이트 관계 명시, `api/openmeteo-proxy.ts`의 확정 과거 날짜(`end_date < today`) `s-maxage=86400, stale-while-revalidate=604800` 추가, `khoaApi.ts` `targetTimeStr` 기반 최근접 `obsrvnDt` 탐색(결측 시 Open-Meteo 폴백), `CatchSyncResult`에 `wave_height`/`wave_period` 추가 및 조류 폴백 공식(Marine `/ 3.6` m/s 우선, 결측 시 `Math.abs(normalizedSlope) * 0.8` m/s)을 명시한다.

### A14. ‘전원 꽝’ 세션 인사이트 확장 및 등바람 대피 피벗(`findWindShadowSpots`) 레거시 폴백 추가 [`egm-inventive-catalyst`, `egm-zoom-out`] - Severity: Major
*   **Affected Scope:** Lines 162-164, 209-211, 356, 364 (`Technical Plan 2.2, 3.3`, `Target Files 14, 15`)
*   **Discrepancy Description:** ① 히트+꽝 공존 시에만 인사이트를 띄우면 가장 흔한 "전원 꽝" 출조에서 보상이 없다. ② `casting_start_deg` 미설정 포인트가 많아 등바람 피벗 결과가 빈 목록이 될 위험이 크다.
*   **Rationale:** ExFish 핵심 차별화 기능의 실전 발동률을 확보해야 한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 기존 물리 엔진과 `casting_directions` 레거시 필드만으로 추가 비용 없이 해결된다.
*   ***Proposed Edit:***
    *   Location: `Technical Plan 2.2, 3.3` & `Target Files #14, #15`
    *   Change: `rigContrastEngine.ts`에 전원 꽝 세션용 바닥 안착 한계/권장 무게 대조(또는 동일 포인트 과거 히트 로그 대조) 분기를 추가하고, `findWindShadowSpots`에 `casting_directions` 평균 방위각 폴백 및 반경 20km 0건 시 옆바람 완화 후보/아크 등록 유도 상태를 명시한다.

### A15. Multi-Spot 부분 실패(`Promise.allSettled`), 수심 결측 폴백, 정렬·권장 무게 기준 및 `< 5ms` 정밀 표기 [`egm-design`, `egm-style`, `egm-implementation-readiness`] - Severity: Major
*   **Affected Scope:** Lines 35-36, 150-158, 164, 280, 363 (`Goals G1-G2`, `Technical Plan 2.1`, `NFR`, `Target Files 15`)
*   **Discrepancy Description:** 병렬 로드 부분 실패 처리, KHOA 수심 결측(`null`/0m) 예외, `균형` 정렬 가중치 및 `권장 최소 무게` 역산 기준이 누락되었고 `"0ms"`는 비현실적 표기다.
*   **Rationale:** 구현 모호성과 `NaN` 런타임 예외를 방지한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 현장 예외 케이스 방어와 정량 기준 명확화에 필수적이다.
*   ***Proposed Edit:***
    *   Location: `Goals G1-G2`, `Technical Plan 2.1`, `NFR`, `Target Files #15`
    *   Change: `Promise.allSettled` 기반 포인트별 독립 스켈레톤/재시도, KHOA 수심 결측 시 `"수심 정보 없음"` 표기(침강 판정 생략), `권장 최소 무게` 역산 조건(`canReachBottom === true` 최소 무게), `균형` 정렬 가중치(상대풍향 35% + 너울안전 30% + 입질점수 35%, 아크 미설정 포인트는 바람 회피 정렬 하단 배치), `"< 5ms (로컬 메모리 동기 연산, 네트워크 요청 0회)"` 표기를 반영한다.

### A16. `Open Questions` 정비 및 인라인 약어 풀이 [`egm-comprehension`, `egm-structural`, `egm-zoom-out`] - Severity: Major
*   **Affected Scope:** Lines 14, 39, 49-51, 95, 152, 155, 158, 191 (`Overview`, `Goals`, `Open Questions`, `Technical Plan`)
*   **Discrepancy Description:** 확정된 `OQ1`이 `Open Questions`와 `Alternative D`에 중복되어 있고, 도메인·기술 약어(`KHOA`, `IDW`, `ROMS`, `HUD`, `VU`, `SWR`, `캐스팅 아크`, `입질점수`)가 첫 등장 시 풀이 없이 사용되었다.
*   **Rationale:** 별도 용어집 없이 인라인 괄호 병기로 신규 독자 이해도를 확보한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 문서 길이를 늘리지 않고 가독성과 자체 완결성을 높인다.
*   ***Proposed Edit:***
    *   Location: 각 약어 첫 등장 위치 및 `Open Questions` (Lines 49-51)
    *   Change: 첫 등장 위치에 `KHOA(국립해양조사원)`, `IDW(역거리 가중 보간)`, `ROMS(해양수치예보모델)`, `HUD(헤드업 디스플레이)`, `VU(동시 가상 사용자)`, `SWR(stale-while-revalidate)`, `캐스팅 아크(북쪽 0° 시계방향 투척 가능 각도 범위)`, `입질점수(biteScore.ts)`를 인라인 병기하고 `Open Questions`는 A1 미결 항목 중심으로 정리한다.

---

### A17. 서버리스 보안 분기 단위 테스트 추가 및 `tsx` 개발 의존성 명시 [`egm-implementation-readiness`, `egm-style`] - Severity: Nit
*   **Affected Scope:** Lines 371-395 (`Target Files 17`, `Verification Plan`)
*   **Discrepancy Description:** `tsx`가 `devDependencies`에 없고 서버리스 보안 분기 단위 테스트가 `#17`에 빠져 있다.
*   **Rationale:** 자동화된 회귀 방지를 위해 보안 핵심 분기 테스트를 포함한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 소규모 추가로 보안 검증 신뢰도를 높일 수 있다.
*   ***Proposed Edit:***
    *   Location: `Target Files #17` (Lines 371-379) & `package.json` 항목
    *   Change: `api/exfish-master.test.ts` 및 `api/auth-session.test.ts` 추가, `devDependencies`에 `tsx` 명시를 추가한다.

### A18. 마크다운 수평선(`---`) 통일 및 무코드 관측성(Observability) 2줄 추가 [`egm-structural`, `egm-zoom-out`] - Severity: Nit
*   **Affected Scope:** Lines 7, 270, 272-288 (`NFR`)
*   **Discrepancy Description:** 80자 대시와 `---` 혼용 및 배포 후 CDN 적중률·Egress 점검 방법 누락.
*   **Rationale:** 서식 일관성과 무코드 운영 점검 기준을 확보한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 코드 추가 없이 문서 완성도를 높인다.
*   ***Proposed Edit:***
    *   Location: 수평선 및 `Non-Functional Requirements` 하단
    *   Change: 모든 수평선을 `---`로 통일하고 `Observability` 하위 2줄(Vercel Logs `x-vercel-cache: HIT`·Blob Usage 및 Supabase Dashboard Egress 주간 확인)을 추가한다.

### A19. 구어체·모호 표현·단위 정밀화 및 물리 함수 파일 경로 병기 [`egm-style`, `egm-comprehension`] - Severity: Nit
*   **Affected Scope:** Lines 17, 39, 69, 127, 155, 207, 210, 223, 268
*   **Discrepancy Description:** `'뻥' 사진` 구어체 반복, `"0에 가깝게"` 모호 표현, `1/4oz` g 환산 미병기, 기존 물리/복기 함수 소스 파일 위치 누락.
*   **Rationale:** 공식 엔지니어링 문서의 명확성을 높인다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 단순 텍스트 정밀화로 모호성을 제거한다.
*   ***Proposed Edit:***
    *   Location: 해당 라인
    *   Change: `'뻥' 사진` → `불량/샘플 사진`, `"0에 가깝게"` → `"응답 바디 0바이트(헤더만 전송)"`, `1/4oz` → `1/4oz(7g)`, 기존 함수 위치(`tackleCalibration.ts`, `postMortemEngine.ts`) 병기를 적용한다.

### A20. `api/upload-photo.ts` 인메모리 레이트 리밋 성격 및 Vercel WAF 보완 명시 [`egm-zoom-out`, `egm-design`] - Severity: Nit
*   **Affected Scope:** Lines 218, 276, 314 (`Technical Plan 4`, `NFR`, `Target Files 5`)
*   **Discrepancy Description:** 서버리스 인메모리 레이트 리밋이 인스턴스 간 공유되지 않는 한계가 명시되지 않았다.
*   **Rationale:** 방어 계층의 실제 한계와 보완 수단(Vercel WAF)을 투명하게 기록한다.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 오해 방지용 1줄 정밀화다.
*   ***Proposed Edit:***
    *   Location: Lines 218, 276, 314
    *   Change: 인메모리 제한을 `"인스턴스 단위 best-effort 버스트 방어"`로 명시하고 전역 악용 차단은 Vercel Dashboard WAF(무코드)로 보완함을 기록한다.
