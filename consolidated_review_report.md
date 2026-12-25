# Consolidated EGM Review Report — ExFish v6 설계 문서

*   **Target Document:** `G:\내 드라이브\all\Private\obsidian\Luke\20_Tech & Hobby\agentic\ExFish\ExFish v6 설계 문서.md` (`FeatureRange: 1..289`, `DetailedRange: 290..395`)
*   **Codebase Audited:** `c:\Users\luke\Projects\exfish`
*   **Date:** 2026-11-22
*   **Stages Executed:** Stage 5 (`zoom_out_report.md`), Stage 6 (`comprehension_report.md`), Stage 7 (`critic_report.md`), Stage 8 (`intermediate_zoom_out_report.md`), Stage 9 (`implementation_readiness_report.md`)

**Consolidated Action Items:** 🔴 Blocker **7건** | 🟡 Major **9건** | 🟢 Nit **4건** (총 20건, 5개 스테이지 원시 발견 50건 중복 제거 및 Stage 8 과설계 필터링 반영)

---

## 🔴 Blockers (구현 착수 전 반드시 설계 문서 수정·확정 필요)

### A1. Supabase RLS 정책 및 비공개 읽기·쓰기 경계 확정 (단일 인증 프록시 vs Phase 1.5 분리)
*   **Sources:** `S5-#1`, `S6-#5`, `S7-#1`, `S8-#1`, `S9-#7`
*   **Problem:** 클라이언트 번들(`cloudDb.ts`)에 `DEFAULT_SUPABASE_KEY`가 노출되어 있어 `anon` SELECT RLS를 `is_public = true AND is_deleted = false`로 잠그지 않으면 누구나 Supabase REST API를 직접 호출해 `/api/exfish-master`를 우회하고 비공개 데이터를 탈취할 수 있다. 반대로 RLS만 잠그면 기존 클라이언트 직접 쓰기(`saveCloudSpot` 등)가 즉시 실패한다.
*   **Action:** 아래 둘 중 하나를 명시 확정하고 `20261122_v6_catch_sessions_and_privacy.sql`에 RLS SQL을 반영한다(Stage 8 권고 기준 다중 CRUD API·Custom JWT 과설계 배제):
    1. **단일 인증 프록시 멀티플렉싱**: `anon` RLS를 공개·미삭제 읽기 전용으로 잠그고, `/api/my-private-data.ts`(또는 `/api/user-data.ts`) 1개 엔드포인트에 비공개 `GET` + 인증 쓰기(`POST/PATCH/DELETE`, 허용 테이블 화이트리스트 + 서버 강제 `user_id = verifiedUserId`)를 통합.
    2. **단계적 격리**: PR 1의 G4를 "공개 CDN 캐시 오염 차단"으로 축소 명시하고, RLS 잠금 + 단일 인증 쓰기 전환을 PR 1.5로 분리.

### A2. `verifyUserSessionToken` 기존 시그니처 보존 및 OAuth(Kakao/Naver) `access_token` 전달·세션 전환 보완
*   **Sources:** `S5-#2`, `S5-#6`, `S6-#5`, `S7-#4`, `S9-#1`
*   **Problem:**
    1. `api/_lib/auth.ts:63`에 이미 `verifyUserSessionToken(authHeader: string | undefined)`가 export되어 `api/zones.ts:66`에서 사용 중이므로 `(req)`로 시그니처를 바꾸면 `api/zones.ts`가 파손된다.
    2. `src/services/oauthService.ts`에서 Kakao는 `code` 교환 후 `tokenData.access_token`을 폐기하고, Naver는 `directUser.access_token`에만 담으며, 검증 실패 시 `Math.random()` 폴백이 존재한다. 기존 30일 로그인 사용자는 만료된 소셜 토큰이 없어 v6 직후 비공개 조회가 실패한다.
    3. `api/_lib/auth.ts:47`이 `AUTH_SESSION_SECRET` 부재 시 `SUPABASE_SERVICE_ROLE_KEY`를 폴백 서명 키로 혼용한다.
*   **Action:** 기존 `verifyUserSessionToken(req.headers?.authorization)` 시그니처 유지(또는 별도 `verifySessionFromRequest(req)` 래퍼), Kakao/Naver `access_token` 전달 경로 및 `${provider}_${id}` 포맷 호환성 명시, `Math.random()` 폴백 제거(401), `AUTH_SESSION_SECRET` 필수화, HMAC 토큰 `localStorage` 키명 및 기존 로그인 사용자 1회 재로그인 배너 UX를 명세한다.

### A3. CUJ 2 등바람(Tailwind) 사잇각 모순 수정 (`≤ 60°` → `≥ 120°`) 및 0°/360° 원형 중점 공식 명시
*   **Sources:** `S5-#3`, `S6-#1`, `S7-#2`, `S9-#9`, `S9-#11`
*   **Problem:** 본문(`L153, L164, L364, L375`)은 `windDirection`(바람이 불어오는 방위 From) 기준 `≥ 120°`를 등바람으로 정의했으나 `CUJ 2`(`L65`)만 `≤ 60°`(맞바람)로 반대로 기술했다. 또한 북쪽 경계(`315°~45°`)를 걸치는 캐스팅 아크의 단순 산술 평균은 정남(`180°`)으로 뒤집힌다.
*   **Action:** `L65`를 `사잇각 ≥ 120°`로 수정하고, `windDirection = From` 전제 및 시계방향 원형 중점 공식 `(start + ((end - start + 360) % 360) / 2) % 360`을 `2.1`과 `#15`에 명시한다.

### A4. Capacitor Android 교차 출처 `ETag`/`If-None-Match` CORS 헤더 추가 및 PostgREST 1,000행·스냅샷 경계 확정
*   **Sources:** `S5-#5`, `S7-#3`, `S8-#4`, `S9-#5`, `S9-#6`
*   **Problem:** `api/exfish-master.ts:12`에 `If-None-Match` 허용 및 `Access-Control-Expose-Headers: ETag`가 없어 Capacitor Android(`https://localhost`)에서 304 캐시가 무력화된다. 또한 무제한 `select=*`는 PostgREST 1,000행 절단과 1건 작성 시 1,000명 `ETag` 동시 무효화 위험이 있다.
*   **Action:** `api/exfish-master.ts`에 `Access-Control-Allow-Headers: Content-Type, If-None-Match`와 `Access-Control-Expose-Headers: ETag`를 추가하고, `fishing_spots`/`fishing_shops`(명시적 컬럼 프로젝션, `limit=1000`), `catch_logs`(최근 90일·최신 300~500건 상한), `spot_memos`/`shop_memos`(`spot_id`/`shop_id` 온디맨드 5분 CDN 캐시 + 비공개 포인트 메모 제외)로 경계를 고정한다.

### A5. `MarineData.hourly.wavePeriod` 추가 및 `toDbLogRecord`/`fromDbLogRecord` 신규 컬럼 매핑 명시
*   **Sources:** `S9-#3`
*   **Problem:** `src/utils/weatherApi.ts:374`의 Open-Meteo Marine 쿼리와 `src/types/index.ts:154-160`의 `MarineData.hourly`에 `wave_period`가 없어 미래 시점 너울 에너지(`waveHeight ** 2 * wavePeriod`) 계산이 불가하다. 또한 `cloudDb.ts:79-131`의 `toDbLogRecord`가 수동 화이트리스트 방식이라 신규 4개 컬럼(`session_id`, `tackle_snapshot`, `is_public`, `is_deleted`)을 매핑하지 않으면 DB에 저장되지 않는다.
*   **Action:** `#11`·`#13`에 `MarineData.hourly.wavePeriod?: number[]`, `weatherApi.ts` 쿼리 `wave_period` 추가 및 캐시 키 버전 상향(`exfish_marine_v3_` → `exfish_marine_v4_`)을 명시하고, `#8`에 `toDbLogRecord`/`fromDbLogRecord` 4개 컬럼 매핑 추가를 명시한다.

### A6. 사진 업로드 파이프라인 누락 파일(`package.json`, `exifExtractor.ts`, `SpotFormModal.tsx`) 및 HTTP 계약 명세
*   **Sources:** `S5-#4`, `S7-#8`, `S8-#2`, `S9-#2`
*   **Problem:** `@vercel/blob`, `sharp`, `tsx` 의존성과 `package.json`·`src/utils/exifExtractor.ts`(현재 1200px JPEG Base64 반환)·`src/components/SpotFormModal.tsx`가 Target Files에서 누락되었고, `/api/upload-photo.ts`의 요청 바디 형식(`bodyParser: false` raw binary vs multipart)과 실패 시 UX가 미정의다. 동시에 Stage 5·8에서 지적된 단일 구현체 `PhotoStorageAdapter` 추상화 및 고아 Blob 배치 정리는 1인 개발 기준 과설계다.
*   **Action:** `package.json`, `exifExtractor.ts`(1280px WebP ≤300KB Blob 반환), `SpotFormModal.tsx`를 Target Files에 추가한다. `api/_lib/photoStorage.ts` 추상화를 제거해 `api/upload-photo.ts`에서 `@vercel/blob`을 직접 호출하고, **폼 최종 제출 시점 업로드**로 고아 Blob 생성을 차단하며, HTTP 계약(Raw Binary + `Content-Type`/`X-Photo-Folder`, 실패 시 저장 중단·재시도 토스트)과 NFR 1줄 R2 전환 트리거(월 한도 80%)를 명시한다.

### A7. 세션 다채비 저장 시 `CatchLogModal` ↔ `App.tsx` 배치 콜백·UUID·인사이트 렌더 위치 명세
*   **Sources:** `S6-#2`, `S9-#4`, `S9-#12`
*   **Problem:** `CatchLogModalProps.onSaveLog`가 단건 콜백이고 `App.tsx:1013`이 `'log-' + Date.now()`를 써서 다건 저장 시 ID가 충돌한다. 저장 즉시 `onClose()`를 호출하므로 A/B 대조 인사이트 표시 위치와 `editingLog` 수정 모드 동작이 미정의다.
*   **Action:** `onSaveSessionLogs(logs)` 배치 콜백과 `crypto.randomUUID()` 기반 `id`/`session_id` 발급, `editingLog` 시 단건 수정 모드 유지, 인사이트 렌더 위치(모달 입력 중 실시간 프리뷰 + `SpotDetailPanel` LOGS 탭 동일 `session_id` 그룹 카드)를 `#10`·`#14`에 명시하고, 문서 전체 컴포넌트 명칭을 `CatchLogModal` / `SessionRigRows.tsx`로 통일한다.

---

## 🟡 Majors (안정성·일관성·유지보수성 보강 필요)

### A8. 3단계 독립 배포 마일스톤(PR 1 → PR 2 → PR 3) 강제 분리
*   **Sources:** `S5-#4`, `S8-#3`
*   **Action:** 긴급 보안·Egress 핫픽스가 UI 개발에 묶이지 않도록 구현 계획을 **PR 1(보안·RLS/인증·CDN·로컬 모드 선행 배포)** → **PR 2(사진 이관·90일 과거 복원·다채비 복기)** → **PR 3(Multi-Spot 비교·컴팩트 HUD·등바람 대피)** 3개 독립 머지 게이트로 분리한다.

### A9. `pendingOverrides` 고정 TTL(6분) + Tombstone + 로그아웃 정리로 단순화
*   **Sources:** `S5-#5`, `S6-#7`, `S7-#7`, `S8-#4`, `S9-#10`
*   **Action:** `local_updated_at > server_updated_at` 시계 비교를 폐기하고 **6분 고정 TTL + `{ op: 'upsert' | 'delete', data?, expiresAt }` Tombstone 구조**로 단순화하며, 로그아웃/계정 전환 시 비공개 캐시와 `pendingOverrides` 즉시 폐기 규칙을 명시한다.

### A10. 비공개 포인트 소속 `spot_memos`를 `/api/my-private-data`에 포함
*   **Sources:** `S6-#8`, `S7-#5`
*   **Action:** `/api/my-private-data.ts` 응답에 본인 비공개 포인트에 연결된 `spot_memos`를 포함해 유실을 막고, 공개 `spot_memos`/`shop_memos`는 `spot_id`/`shop_id` 온디맨드 5분 CDN 캐시 + PostgREST `!inner` 조인으로 이중 Origin 쿼리를 제거한다.

### A11. `VITE_DATA_MODE=local` 시 `oauthService.ts` Supabase 우회 및 `storage.ts` Unsplash 시드 제거
*   **Sources:** `S5-#6`, `S6-#6`, `S9-#7`, `S9-#13`
*   **Action:** `oauthService.ts:494-507`의 `user_accounts` 직접 `upsert`에 `getDataMode() === 'local'` 스킵 가드를 추가하고, `src/utils/storage.ts`의 하드코딩 Unsplash URL 5건을 제거한 인메모리 TS 시드로 단일화(Target Files에 `storage.ts` 추가, 모호한 `public/seed/` 표기 제거)한다.

### A12. `tacklePresets.ts` 기존 `localStorage` 17개 키 + 사용자별 쿠키(`exfish_tackle_u_*`) 마이그레이션 및 `apiBase.ts` 네이티브 판별 통합
*   **Sources:** `S5-#6`, `S9-#9`
*   **Action:** `tacklePresets.ts` 최초 마이그레이션 시 기존 `localStorage` 17개 키 우선 읽기 → 글로벌/사용자별 쿠키(`exfish_tackle_v1`, `exfish_tackle_u_*`) 읽기 → 쿠키 만료 삭제 순으로 이관하고 `syncTackleWithUserCookie`·`exfish_tackle_updated` 하위 호환을 유지한다. `apiBase.ts`는 기존 `nativeBridge.ts`의 `isNativePlatform()`을 재사용해 3중 네이티브 판별을 통합한다.

### A13. 최근 90일 과거 환경 복원 세부 계약 보강 (`khoaApi.ts`, `weatherApi.ts`, `catchSync.ts`, `openmeteo-proxy.ts`)
*   **Sources:** `S5-#9`, `S6-#3`, `S7-#6`, `S9-#8`
*   **Action:** ① `khoaApi.ts`에 `targetTimeStr` 파라미터 및 페이지 내 최근접 `obsrvnDt` 탐색 로직(결측 시 Open-Meteo 폴백) 명시, ② `CatchSyncResult`에 `wave_height`/`wave_period` 추가 및 조류 폴백 공식(Marine 값 `/ 3.6` 우선, 결측 시 `|normalizedSlope| * 0.8` m/s), ③ `api/openmeteo-proxy.ts`에서 확정 과거 날짜(`end_date < today`)에 `s-maxage=86400, stale-while-revalidate=604800` 적용, ④ `vercel.json`의 `/api-openmeteo/*` → `/api/openmeteo-proxy` 리라이트 관계 1줄 명시.

### A14. ‘전원 꽝’ 세션 인사이트 확장 및 등바람 대피 피벗(`findWindShadowSpots`) 레거시 폴백 추가
*   **Sources:** `S5-#7`, `S5-#8`
*   **Action:** ① `rigContrastEngine.ts`가 히트+꽝 공존 시 A/B 대조뿐 아니라 **전원 꽝 세션**에서도 `calculateSinkingPhysics` 바닥 안착 한계/권장 무게 대조(또는 동일 포인트 과거 히트 로그 대조) 인사이트를 생성하도록 확장한다. ② `findWindShadowSpots`에서 `casting_start_deg~end_deg` 미설정 시 레거시 `casting_directions` 평균 방위각으로 폴백하고, 반경 20km 내 0건 시 옆바람 완화 후보/아크 등록 유도 상태를 정의한다.

### A15. Multi-Spot 부분 실패 처리(`Promise.allSettled`), 수심 결측 폴백(`5.0m`/미표기), 정렬·권장 무게 산출 기준 명시
*   **Sources:** `S7-#9`, `S7-#12`, `S9-#9`
*   **Action:** 후보 2~5곳 초기 병렬 로드는 `Promise.allSettled` 기반 포인트별 독립 스켈레톤/재시도를 적용하고, KHOA 수심 결측 시 `"수심 정보 없음"` 표기(침강 판정 생략) 규칙, 4종 정렬의 `균형` 가중치 및 아크 미설정 포인트 순위, `"권장 최소 무게"` 역산 조건(`canReachBottom === true`), `"< 5ms (로컬 메모리 동기 연산, 네트워크 요청 0회)"` 정밀 수치 표기를 명시한다.

### A16. `Open Questions` 정비 및 인라인 약어 풀이
*   **Sources:** `S6-#4`, `S7-#10`, `S7-#11`, `S8-#5`
*   **Action:** 확정된 `OQ1`은 `Alternative D`로 일원화하고 `Open Questions`에는 A1(RLS/쓰기 경로 방안 택일)만 남긴 뒤 확정 시 제거한다. 별도 용어집을 만들지 않고 `KHOA`, `IDW`, `ROMS`, `HUD`, `VU`, `SWR`, `캐스팅 아크(북쪽 0° 시계방향)`, `입질점수(biteScore.ts)`를 첫 등장 위치에 괄호로 인라인 병기한다.

---

## 🟢 Nits (문서 품질·테스트 완성도 개선)

### A17. 서버리스 보안 분기 단위 테스트 추가 및 `tsx` 개발 의존성 명시
*   **Sources:** `S9-#14`
*   **Action:** `#17`에 `api/exfish-master.test.ts`(비공개 행 필터·CORS `ETag`)와 `api/auth-session.test.ts`(위조 `userId` 401 차단) 단위 테스트를 추가하고 `package.json` `devDependencies`에 `tsx`를 포함한다.

### A18. 마크다운 수평선(`---`) 통일 및 무코드 관측성(Observability) 2줄 추가
*   **Sources:** `S7-#13`, `S8-#2`
*   **Action:** 80자 대시를 `---`로 통일하고 `NFR`에 Vercel Logs(`x-vercel-cache: HIT` 비율)·Blob Usage 및 Supabase Dashboard Egress 주간 점검(무코드) 항목을 추가한다.

### A19. 구어체·모호 표현·단위 정밀화 및 물리 함수 파일 경로 병기
*   **Sources:** `S6-#8`, `S7-#14`
*   **Action:** `'뻥' 사진` → `불량/샘플 사진`, `"0에 가깝게"` → `"응답 바디 0바이트(헤더만 전송)"`, `1/4oz` → `1/4oz(7g)`로 정밀화하고, 기존 함수 위치(`tackleCalibration.ts`, `postMortemEngine.ts`)를 첫 언급에 병기한다.

### A20. `api/upload-photo.ts` 인메모리 레이트 리밋 성격 명시
*   **Sources:** `S5-#9`, `S7-#8`, `S8-#2`
*   **Action:** 서버리스 인메모리 제한은 "인스턴스 단위 best-effort 버스트 방어"로 명시하고, 전역 악용 차단은 Vercel Dashboard WAF(무코드)로 보완함을 기록한다.

---

## Traceability Matrix

| Consolidated Action | Priority | Raw Stage Findings Mapped |
| :--- | :---: | :--- |
| **A1** (RLS & 비공개 읽기·쓰기 경계 확정) | 🔴 Blocker | `S5-#1`, `S6-#5`, `S7-#1`, `S8-#1`, `S9-#7` |
| **A2** (`verifyUserSessionToken` 호환 & OAuth 검증) | 🔴 Blocker | `S5-#2`, `S5-#6`, `S6-#5`, `S7-#4`, `S9-#1` |
| **A3** (CUJ 2 등바람 부등호 & 0°/360° 원형 중점) | 🔴 Blocker | `S5-#3`, `S6-#1`, `S7-#2`, `S9-#9`, `S9-#11` |
| **A4** (CORS `ETag`/`If-None-Match` & 스냅샷 경계) | 🔴 Blocker | `S5-#5`, `S7-#3`, `S8-#4`, `S9-#5`, `S9-#6` |
| **A5** (`MarineData.hourly.wavePeriod` & `toDbLogRecord`) | 🔴 Blocker | `S9-#3` |
| **A6** (사진 업로드 누락 파일·HTTP 계약·어댑터 제거) | 🔴 Blocker | `S5-#4`, `S7-#8`, `S8-#2`, `S9-#2` |
| **A7** (배치 저장 콜백·UUID·인사이트 위치·명칭 통일) | 🔴 Blocker | `S6-#2`, `S9-#4`, `S9-#12` |
| **A8** (3단계 독립 배포 마일스톤 PR 분리) | 🟡 Major | `S5-#4`, `S8-#3` |
| **A9** (`pendingOverrides` 6분 TTL + Tombstone + 로그아웃) | 🟡 Major | `S5-#5`, `S6-#7`, `S7-#7`, `S8-#4`, `S9-#10` |
| **A10** (비공개 포인트 `spot_memos` 포함 & `!inner` 조인) | 🟡 Major | `S6-#8`, `S7-#5` |
| **A11** (`local` 모드 `oauthService` 가드 & `storage.ts` 시드 정리) | 🟡 Major | `S5-#6`, `S6-#6`, `S9-#7`, `S9-#13` |
| **A12** (`tacklePresets` 17키+사용자 쿠키 이관 & `apiBase` 통합) | 🟡 Major | `S5-#6`, `S9-#9` |
| **A13** (90일 과거 복원 KHOA/Open-Meteo/조류 공식·TTL) | 🟡 Major | `S5-#9`, `S6-#3`, `S7-#6`, `S9-#8` |
| **A14** (전원 꽝 인사이트 & 등바람 레거시 `casting_directions` 폴백) | 🟡 Major | `S5-#7`, `S5-#8` |
| **A15** (Multi-Spot `allSettled`·수심 결측·정렬/무게 공식) | 🟡 Major | `S7-#9`, `S7-#12`, `S9-#9` |
| **A16** (`Open Questions` 정리 & 인라인 약어 풀이) | 🟡 Major | `S6-#4`, `S7-#10`, `S7-#11`, `S8-#5` |
| **A17** (`api/` 보안 단위 테스트 & `tsx` 의존성) | 🟢 Nit | `S9-#14` |
| **A18** (수평선 통일 & 무코드 Observability) | 🟢 Nit | `S7-#13`, `S8-#2` |
| **A19** (구어체/단위 정밀화 & 함수 경로 병기) | 🟢 Nit | `S6-#8`, `S7-#14` |
| **A20** (인메모리 레이트 리밋 성격 & WAF 명시) | 🟢 Nit | `S5-#9`, `S7-#8`, `S8-#2` |
