# Changelog

All notable changes to **ExFish** (formerly *EsperFish*) are documented in this file.

## [2.04.01] — 2026-12-30
### Fixed
- **모바일 모달 헤더·좌표 확인 박스 줄바꿈 다듬기 (`ConfigModal.tsx`, `SpotFormModal.tsx`)**:
  - `ConfigModal` 상단 고정 헤더의 `설정`·`저장`·`Logout` 및 `로그 N건` 배지에 `whitespace-nowrap` 적용, 모바일에서는 버전 날짜 접미사를 축약(`v2.04.01`) 표시.
  - `SpotFormModal` GPS 확인 박스의 위도/경도를 2줄로 분리하고 버튼에 `whitespace-nowrap` 적용.

## [2.04.00] — 2026-12-30
### Added
- **관리자 전용 원격 디버그 도구 (`remoteDebugLog.ts`, `ConfigModal.tsx`, `ErrorBoundary.tsx`, `main.tsx`)**:
  - **Eruda 인앱 DevTools 토글**: `paedros@gmail.com` 관리자 로그인 시에만 동적 로드해 모바일 웹·APK·외부 Wi-Fi/Tailscale 환경에서 ADB 없이 Console/Network/Storage 즉시 확인.
  - **에러 자동 수집 & 원격 전송 (Vercel 12함수 제한 무영향)**: `window.error`·`unhandledrejection`·`ErrorBoundary` 자동 캡처(최대 50건 링버퍼), 클립보드 복사 및 선택적 Tailscale/Webhook 자동 POST 전송(`http://100.118.113.31:9099/log` 등) 지원.
  - `remoteDebugLog.test.ts` TDD 2건 추가.

## [2.03.05] — 2026-12-30
### Fixed
- **Android APK `ACCESS_MEDIA_LOCATION` 런타임 권한 요청 추가 (`MainActivity.java`)**: 파일 선택 시(`onShowFileChooser`) 미허용 상태면 `ACCESS_MEDIA_LOCATION` 권한을 요청해 `MediaStore.setRequireOriginal()`이 OS에 의해 GPS가 제거되지 않은 원본(`853KB`)을 읽도록 수정. (모바일 웹은 브라우저 OS 정책상 `ACCESS_MEDIA_LOCATION` 미지원으로 PC/APK 사용 권장.)

## [2.03.04] — 2026-12-30
### Added
- **EXIF GPS 미감지 시 1줄 진단 정보 표시 (`SpotFormModal.tsx`, `CatchLogModal.tsx`)**: `[파일명 · 용량 · MIME · native 상태]`를 함께 표시해 OS 위치 제거/재압축본/원본 EXIF 부재를 즉시 판별.
### Fixed
- **Android `ACCESS_MEDIA_LOCATION` 권한 추가 (`AndroidManifest.xml`)**: `READ_MEDIA_IMAGES`는 계속 제거한 채로 Android 10+ `MediaStore.setRequireOriginal()`이 GPS EXIF를 읽을 수 있도록 권한 추가.

## [2.03.03] — 2026-12-30
### Fixed
- **모바일 웹·Android 앱 `[📁 원본 파일로 선택 (GPS 보존)]` GPS 미추출 수정 (`SpotFormModal.tsx`, `CatchLogModal.tsx`)**:
  - `accept="application/octet-stream,image/*,.jpg,..."`에 포함된 `image/*` 때문에 Android가 GPS를 제거하는 Photo Picker를 띄우던 문제를 **`accept="*/*"`** 로 변경해 `ACTION_OPEN_DOCUMENT` 파일 관리자가 열리도록 수정.
  - 비이미지 파일 오선택 방지 가드(`isImageFile`) 추가.

## [2.03.02] — 2026-12-30
### Fixed
- **PC `1920×1080` 화면 떨림 및 우·하단 흰 띠 수정 (`src/App.tsx`, `src/index.css`)**:
  - `html, body, #root`에 `width: 100%; height: 100%; overflow: hidden; background-color: #020617` 적용해 우/하단 흰 띠·스크롤바 원천 차단.
  - 루트 컨테이너 `w-screen`(`100vw`) → `w-full`(`100%`) 변경 및 `visualViewport` 기반 `--app-height` 동기화를 모바일 터치 환경 + `requestAnimationFrame` + `≥2px` 변화 시에만 갱신하도록 제한해 `resize`/`scroll` 피드백 루프 떨림 제거.

## [2.03.01] — 2026-12-30
### Fixed
- **시작 위치(`이전 위치`) 모드에서 상세보기와 지도 카메라가 어긋나던 버그 수정 (`MapView.tsx`, `App.tsx`)**: `MapView`의 자체 GPS 자동 이동 `useEffect`가 `startupLocationMode`를 무시하고 최근접 GPS 포인트로 지도 중심을 이동시키던 문제 수정 — `nearest_gps` 모드일 때만 지도 이동하도록 동기화.

## [2.03.00] — 2026-12-30
### Added
- **설정 `시작 위치` 옵션 추가 (`ConfigModal.tsx`, `countryManifest.ts`, `appConfigStore.ts`, `useCloudDataSync.ts`, `App.tsx`)**:
  - **`이전 위치` (기본값)**: 웹/앱 실행 시 가장 마지막에 보았던 포인트(`exfish_last_viewed_spot_id_v1`)로 이동.
  - **`가까운 포인트`**: GPS 수신 시 현재 위치에서 가장 가까운 포인트를 클릭한 것과 동일하게 자동 선택·이동·상세 열기.

## [2.02.01] — 2026-12-30
### Fixed
- **Cloud Import 로그인 세션 안내 분리 (`ConfigModal.tsx`)**: 로그인된 상태에서 HMAC 세션 토큰(`exfish_user_session_token`)이 누락/만료된 경우 "먼저 로그인하세요" 대신 **"세션 토큰 만료 — Logout 후 재로그인"** 안내를 명확히 출력.
- **`local → cloud → local` 전환 시 내 클라우드 포인트(⬡)가 사각형(□)으로 바뀌던 버그 수정 (`cloudDb.ts`)**: `local_only` 병합 시 이미 클라우드에 존재하는 동일 ID 포인트는 로컬 사본이 더 최신(`updated_at > cloud`)일 때만 덮어쓰도록 변경해 `storage_origin: 'cloud'` 보존.

## [2.02.00] — 2026-12-30
### Added
- **마커 아이콘 3도형+배지 이중 구분 (`MaterialSpotMarker.tsx`, `spotMarkerStyle.ts`, `UnifiedMapOverlay.tsx`)**: SVG 정밀 렌더링으로 타인 Cloud Public(원형 ○), 내 Cloud(육각형 ⬡, Private 시 🔒), 내 Local(사각형 □, Private 시 점선+🔒), 관리자 타인 Cloud Private(보라 테두리 사각형+🔒)를 직관적으로 구분하고 `spotMarkerStyle.test.ts` TDD 7건 추가.
- **관리자(`paedros@gmail.com`) 타인 비공개 포인트 전체 열람 및 토글 (`api/my-private-data.ts`, `MapView.tsx`)**: HMAC 세션 이메일 검증 시 모든 사용자의 공개/비공개 포인트 전체 반환, 지도 우상단 툴바에 관리자 전용 `타인 비공개 보기` 토글(기본 ON) 추가.
- **Cloud Import 공개/비공개 내역 확인 및 마커 범례 (`ConfigModal.tsx`)**: Cloud 모드 `.exfish` 업로드 시 `공개 X · 비공개 Y` 건수를 팝업에 명시하고 각 포인트의 `is_public` 값을 그대로 유지해 업로드, 설정 화면에 마커 구분 1줄 범례 추가.

## [2.01.00] — 2026-12-30
### Added
- **Clear Local Data 버튼 (`ConfigModal.tsx`, `localPrivateStore.ts`)**: `Local (Private)` 모드에서 `exfish_private_store_v1` + `exfish_local_mode_*` 전체를 확인 팝업 후 일괄 삭제.
- **Cloud 모드 `.exfish` 백업 업로드 (`ConfigModal.tsx`)**: `Cloud (Share)` 모드에서도 Import 버튼을 활성화하고, 로컬 저장소에는 쓰지 않고 확인 팝업(Yes) 시에만 Supabase 클라우드로 업로드.
- **`SpotFormModal` 로컬 모드 안내 배너**: `Local (Private)` 상태에서 포인트 등록 시 "이 기기에만 저장되며 클라우드에 업로드되지 않음" 안내 표시.
### Fixed
- **`.exfish` 백업 빈 파일(85B) 버그 해결 (`localPrivateStore.ts`, `localDataAdapter.ts`)**: 백업/복원이 `exfish_private_store_v1`만 참조해 실제 런타임 로컬 데이터(`exfish_local_mode_spots_v1`/`_logs_v1`/`_spot_memos_v1`)가 누락되던 불일치 해결 및 export/import/parse/clear TDD 추가.

## [2.00.01] — 2026-12-30
### Fixed
- **동해안 대진항·죽변항 `소조 (小潮)` 일본식 오분류 수정 (`94c2d9b`)**: `OVERSEAS_KHOA_CUTOFF_KM=35` 컷오프로 인한 동해안 관측소 사각지대(`lat 35.15~38.65, lng 128.4~129.85`)를 `KR`로 보호하고 대마도(`34.72°N` 이남)는 `JP` 유지, `useCloudDataSync.ts` 지역 필터를 `resolveRegionByCoord()`로 통합, `countryManifest.test.ts` TDD 추가.
- **모바일 웹 실제 디스플레이 영역(`visualViewport`) 반영 (`94c2d9b`)**: `h-screen`(`100vh`) → `h-[100dvh]` + `--app-height` 실시간 동기화로 하단 시스템 버튼/브라우저 툴바에 축척 바·바람 설정·안내 칩이 가려지는 현상 해결.

## [2.00.00] — 2026-12-30
### Added
- **버전 자동 동기화 체계 구축 (`scripts/sync-version.mjs`)**: `package.json`을 단일 진실 공급원(SSOT)으로 삼아 `src/version.ts`, `android/app/build.gradle`(`versionCode`/`versionName`), `android/app/version.properties`를 자동 동기화(`prebuild`, `version`, `cap:sync`, `build:release` 훅 및 `--check`/`--set`/`--bump=major|minor|patch` 지원).
- **문서 체계 전면 최신화**: `DESIGN_SPEC.md`·`README.md`를 `2.00.00` 실제 코드 기준으로 동기화하고, 사용자용 [docs/FEATURES_USER.md](./docs/FEATURES_USER.md)와 개발자용 [docs/FEATURES_DEV.md](./docs/FEATURES_DEV.md) 2종으로 분리 작성.
- **엔진 독립형 바다 방향 자동 캐스팅 아크 (`328069b`)**: 단일 OpenFreeMap MVT `.pbf` 타일(`z=14`) 24방위 수역 레이캐스트(`waterTileLoader.ts` → `waterRaycaster.ts`)로 지도 엔진과 무관하게 바다 방향 자동 정렬 및 포인트 설정 시 캐스팅 아크 기본 ON.
### Fixed
- **VWorld 지명 검색·정중앙 핀·디지털 줌 포인트 추가 (`0ed4f11`)**: VWorld 선택 시 Kakao SDK 온디맨드 로드, 검색 결과 지도 정중앙 이동 및 `📍` 핀 표시, 디지털 줌 상태에서 롱프레스/더블클릭 포인트 추가 지원.
- **UX·접근성·오류 방어 일괄 개선 (`94bd7bc`)**: 루트 `ErrorBoundary`, `<html lang>` 실시간 동기화, 메모 삭제 이중 `confirm()` 수정, `i18nDialog.ts` 기반 `alert`/`confirm` 3개 언어 다국어화, `Escape` 키 모달 닫기, 17개 모달 `role="dialog" aria-modal="true"`.
- **물리 엔진 모순 해결 및 불변식 TDD (`763aae7`)**: `uCrit` 수식(RK4 `L_sub = 1.15H`·`alphaSlip` 일치), 정수 구간 에기 활공 양력 활성화, `reached=false` 시 `effSinkSpeedMps` 반영, `headwindMps` 부호 통일 및 `physicsConsistency.test.ts` 추가.

## [1.10.00] — 2026-12-29
### Changed
- **대규모 모듈 리팩토링 (`7fc62f3` ~ `5cc55ed`)**: `SpotDetailPanel.tsx` 4개 탭 분리(`3,383 → ~1,520줄`), `MapTacklePopover.tsx` 분리(`MapView.tsx` `3,005 → ~1,818줄`), `useCloudDataSync.ts` 분리, `pendingOverrides.ts`·`cloudDbSerializers.ts` 분리, `src/` `no-unused-vars` 0건 달성.
- **릴리스 정합성 (`006ce6b`)**: `1.10.00-20261229` 버전 업(`versionCode 26`), `BiteScoreHelpModal` 및 `biteScore.ts` 주석 동기화.
### Fixed
- **공개 포인트 새로고침 소실 방어 (`c0c860d`)**: `api/my-private-data.ts` 본인 소유 미삭제 행 전체 반환, `api/exfish-master.ts` SWR `86400 → 600`, `pendingOverrides` TTL `6m → 30m`, `saveCloudSpot()` 반환값 확인.
- **Google Maps `2x`/`3x` 디지털 줌 마커 어긋남 수정 (`ef03670`)**: `getGoogleCenterOffset` 중심 오프셋 정규화 및 `transition-transform` 제거.

## [1.09.00 ~ 1.09.02] — 2026-12-10 ~ 2026-12-28
### Added
- **설정 통합 및 `ja`/`en` 낚시 용어 교정 (`f8719cd`)**: 환경설정+계정 통합 카드, `Easy`/`Expert` 명칭 통일, 상단 고정 저장/로그아웃, 관심 어종 flat 전개, 일본어·영어 현장 용어 다듬기.
- **저장소 분리 및 일본 50개 포인트 DB 서빙 (`07e21d0`, `247133e`, `accffe7`)**: `Local (Private)`에서도 공용 레퍼런스 조회·백업/복원 게이팅, 전국 50개 일본 워킹 루어 포인트 OSM 좌표 교정 및 DB 이관.
- **Windy 스타일 바람 흐름 오버레이 (`bb5ea09`)**: Canvas 2D 바람 입자 및 접이식 `+24h` 타임 슬라이더(캐스팅 아크·수심 실시간 연동).
- **일본 전용 로그인 및 횡풍 라인 배부름 보정 (`fffd9f1`, `68d8124`)**: 일본 Google 전용 로그인, 맞바람 저탄도 펀치 및 횡풍 배부름 재보정.
### Fixed
- **Android safe-area 및 모바일 HUD 분리 (`3a9cfa0`, `49b5bdf`, `cf09b2b`)**: 시스템 바 여백 적용 및 바람 그래프/HUD/스케일바 겹침 해결.
- **EXIF GPS 및 프록시 타임아웃 수정 (`441e62b`, `927d6de`)**: 파일 선택 시 `application/octet-stream` 우선으로 GPS 보존, 프록시 오류 시 직접 호출 폴백(`2m/s` 고착 해결).
- **OSM 패닝 지연 제거 및 마커 클러스터링 (`b049750`, `f995807`)**: 디지털 줌 마커 소실 방지 및 화면 공간 클러스터링 추가.

## [1.07.00 ~ 1.08.00] — 2026-12-01 ~ 2026-12-09
### Added
- **글로벌 KR+JP 아키텍처 & 3개 언어 완전 다국어화 (`aad3463` ~ `c2b96ce`, `76be34c`)**: `countryManifest.ts`, `speciesRegistry.ts`, `siBoundary.ts` 기반 SI 단위/풍향 관행 분리, `ko`/`ja`/`en` 전체 UI·가이드·1-Tap 콤보 다국어화.
- **국가별 환경 프로바이더 & JMA 조석 프록시 (`7767b22`, `dbd137b`, `8a9c4c2`)**: `src/services/env/` 라우터, JMA 42개 항구 프록시(`openmeteo-proxy.ts` 통합), 일본 5단계 `潮回り`, KR+JP 21일 조석 일치성 TDD.
- **Easy / Expert 모드 구분 및 1-Tap 채비 전면 개정 (`43325a0`)**: 최대 8개 프리셋, 미끼 가변 선택, 카운트다운 보정 탭 이관.
### Fixed
- **KR/JP 해역 경계·어종 입질 곡선·해외 리스트 동기화 (`55e9783`, `4e20fa0`, `5e50690`, `a6964ca`, `6b077c8`)**: 제주/마라도/울릉도/독도(KR) vs 대마도(JP) 경계 통일, 볼락 14°C 경계 수온 및 동해 어종 풀 보정, 해외 포인트 비교 시간 연동.

## [1.04.00 ~ 1.06.00] — 2026-11-20 ~ 2026-11-28
### Added
- **글로벌 조석·기상 지원 및 릴리즈 (`0c64dd8`, v1.06.00)**: 해외 전역 조석/기상 지원 및 APK·AAB 패키징.
- **4대 지도 통합 기반 (`a1cd054`, `9449b72`, `fcb354d`, `35abcb0`, `ddbdec0`)**: `UnifiedMapOverlay` 통합, VWorld 배경/다크 모드/프록시(`icn1` + 직접 폴백), 다중 구간 거리 측정, 스케일 바.
- **'꽝' 복기 엔진 및 상세 UI 고도화 (`5a2d649`, `009064a`, `bf9a310`, `d3eccc7`, `0d49334`)**: 사리 탁도/저서 손실 복기, Pretendard 폰트, UI 토큰 통일, Google Maps 비동기 `importLibrary` 로더.

## [1.03.00] — 2026-11-15
### Added
- **공용 낚시점 POI & 해로드(HaeRoad) ENC 오버레이**: `fishing_shops` / `shop_memos` 독립 레이어 및 `ShopFormModal`/`ShopDetailPanel` 구현, 관리자(`paedros@gmail.com`) 전용 `/api/haeroad-tile` XYZ 전자해도 타일 오버레이(50% 투명도, 디지털 줌 연동).
- **Supabase 증분 동기화 & 캐시 고도화**: `updated_at` Delta Sync 및 Soft Delete 도입, 마스터 목록 분리, `spot_memos` 테이블 및 TTL 캐싱 적용.
- **인프라 안정화**: Vercel KHOA CDN 캐싱 프록시, Open-Meteo 타임아웃·서킷 브레이커·동시성 큐 적용, 로그인 쿠키 보존 및 레이더 정면 표시 개선.
- **물리/지수 보정**: 채비 비거리·수심·안착 UI 단순화, 우럭 주간·심수심 입질 지수 보정, KHOA 수심 IDW·목줄안착 검증, 좌하단 카카오맵 스케일 바 가림 수정.
### Changed
- **APK 66% 경량화**: `v1.03.00-20261115` 버전 업 및 경량 APK·AAB Vercel 배포.

## [1.02.12 ~ 1.02.13] — 2026-11-14
### Added
- **Vercel 프로덕션 마이그레이션**: GitHub Pages → Vercel (`exfish.vercel.app`) 전환 및 Git Push 자동 배포 구축.
- **채비·조석·입질 고도화 (`v1.02.13`)**: 도메인 물리·조석·입질 엔진 전 구간 고도화, 구멍찌 표 전용 선택 UI 개편, 채비 비거리·안착 물리 수식 엄밀 검증.
### Fixed
- **CodeRabbit 결함 14건 해결 (`v1.02.12`)**: 불합리·미사용 코드 대규모 리팩토링, Google/Kakao 소셜 로그인 `redirect_uri` 수정, 비거리 예측 버튼 클릭 불능 해결 및 UI/UX 18종 개선.

## [1.02.10 ~ 1.02.11] — 2026-11-10 ~ 2026-11-11
### Added
- **비거리 엔진 개정 (`v1.02.11`)**: 루어 미끼 3분할(루어/캐스팅볼/메탈) 및 원투 유지, 홈페이지 APK 직접 다운로드 UI·웹 자동 동기화 파이프라인 구축.
- **EGM Goldfish 감사 해결 (`v1.02.10`)**: 동시성 제어, 10초 폴링 경량화, Vitest 단위 테스트 구축.
### Fixed
- **조석 정밀도 0분 오차 달성**: 한국천문연구원(KASI) 합삭 역법 테이블 탑재 및 KHOA SWTC 공식 물때 우선 채택, 비응항 조석개정수(-5분, 0.98) 연동으로 바다타임 완전 일치, 1시간 지연 버그 수정.

## [1.02.02 ~ 1.02.09] — 2026-11-02 ~ 2026-11-08
### Added
- **수온 DB & 입질 모델 (`v1.02.09`)**: 국립수산과학원(NIFS) 기반 30개 어종 수온 DB 전수 교정, 코사인 평활화, 저서어종 저층수온 보정, 천문 해창 피딩, 파고 채비 쓸림 모델 탑재.
- **무권한 PhotoPicker & 풍향/조류 표준화 (`v1.02.05 ~ v1.02.08`)**: 앱 시작 시 사진 권한 팝업 제거, 한국식 풍향·조류 180° 역전 수정, Windy.com 불일치 3대 원인 해결, 3단계 EXIF GPS 추출.
- **모바일 소셜 로그인 (`v1.02.03 ~ v1.02.04`)**: Chrome Custom Tabs + 딥링크 아키텍처로 Google/Kakao/Naver 모바일 로그인 개통.

## [1.00.00 ~ 1.02.01] — 2026-10-27 ~ 2026-10-31
### Added
- **브랜드·저장소 전환 (`10-31`)**: `espFish` → `exfish` 리포지토리 전환, 소셜 전용 로그인 및 `paedros@gmail.com` 관리자 권한 부여.
- **ECMWF & UI 11대 개선 (`v1.02.00 ~ v1.02.01`)**: 풍속 ECMWF 모델 통합, 조류 단위 정규화, 조과 마릿수 버그 수정, 17.5MB 경량 APK.
- **KHOA 5대 API & 마스터 조위 엔진 (`v1.00.00 ~ v1.01.00`)**: KHOA SWTC 7일 주간 데이터 + Cosine Hermite Spline(0분/0cm 오차), 50개 관측소 메타데이터 및 서해 7물제/남·동해 8물제 분기, Supabase 중앙 캐싱.

## [v1.0 ~ v5.0 Spec] — 2026-10-19 ~ 2026-10-26
- **v5.0 (10-23 ~ 10-26)**: 지형 분류 체계 및 조건부 안전 경보(석축/갯바위/해변), 원형 레이더뷰, 4대 무게 프리셋, 2계층 검색 & 한글 IME 최적화, 30대 어종 백과사전(v2.0), Google Play 비공개 테스트 AAB 패키징, KHOA 5대 OpenAPI 연동.
- **v4.0 ~ v4.2 (10-21 ~ 10-22)**: 로드 탄성 비거리·침강 물리 엔진, 지그헤드+2인치 웜 바람 편류 오렌지 아크, 150m 격자수심+실시간 조위 동적 등심선, 카카오 장소 검색 전환, Capacitor Android Phase 1~3.
- **v3.0 ~ v3.9 (10-20 ~ 10-21)**: ExFish 리브랜딩, 카카오맵 SDK 3모드 전환, 생태 입질 지수 엔진, 조과 '꽝' 자동 판정 & SHAP 복기, 디지털 슈퍼줌(1.8x/3.0x), 스플래시 & 원형 레이더뷰.
- **v1.0 ~ v2.9.1 (10-19 ~ 10-20)**: EsperFish 출범, EXIF 파싱, Supabase 단일 클라우드 DB 전환, 72h 조위·피딩 차트.
