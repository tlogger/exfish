# ExFish 개발자용 기능 명세서 (FEATURES_DEV)

> **기준 버전**: `2.00.00-20261230` (`versionCode 27`)  
> **최종 갱신일**: 2026-12-30  
> **대상 독자**: 프론트엔드/백엔드/모바일 엔지니어 및 기여자  
> **연관 문서**: [FEATURES_USER.md](./FEATURES_USER.md) · [DESIGN_SPEC.md](../DESIGN_SPEC.md) · [CHANGELOG.md](../CHANGELOG.md)

범위 표기: `[GLOBAL]` 전 권역 공통 / `[KR]` 대한민국 전용 / `[JP]` 일본 전용 / `[ADMIN]` 관리자(`paedros@gmail.com`) 전용 / `[EXPERT]` Expert 모드 전용.

---

## 1. 지도 & 공간 탐색 (`MapView.tsx`, `UnifiedMapOverlay.tsx`)

| 기능 | 범위 | 주요 모듈 | 비고 |
|---|---|---|---|
| 4대 지도 엔진 전환 | `[GLOBAL]` | `KakaoBaseMap.tsx`, `VWorldBaseMap.tsx`, `GoogleBaseMap.tsx`, `OsmBaseMap.tsx` | KR: Kakao/VWorld/Google/OSM, JP/해외: OSM/Google |
| 단일 통합 오버레이 | `[GLOBAL]` | `UnifiedMapOverlay.tsx`, `MaterialSpotMarker.tsx` | 마커, 클러스터링, 스윗스팟, 거리 측정, D-Pad |
| 화면 공간 마커 클러스터링 | `[GLOBAL]` | `spotClustering.ts` | OSM 패닝 지연 제거 및 밀집 지역 그룹화 |
| 디지털 슈퍼 줌 (`2x`/`3x`) | `[GLOBAL]` | `MapView.tsx`, `GoogleBaseMap.tsx` | Google `getGoogleCenterOffset` 정규화, 롱프레스/더블클릭 포인트 추가 |
| Windy 스타일 바람 흐름 오버레이 | `[GLOBAL]` | `WindFlowCanvasOverlay.tsx` | Canvas 2D 입자 + 접이식 `+24h` 타임 슬라이더(아크/수심 연동) |
| 지명/POI 검색 & 정중앙 핀 | `[GLOBAL]` | `poiSearch.ts`, `App.tsx` | VWorld 선택 시 Kakao SDK 온디맨드 로드, `📍 {name} ×` 핀, `digitalZoom=1.0` 복귀 |
| 해로드 ENC 전자해도 오버레이 | `[KR][ADMIN]` | `HaeRoadEncOverlay.tsx`, `api/haeroad-tile.ts` | XYZ 타일 프록시, 줌 8~16, 한반도 BBOX |
| 낚시금지구역 폴리곤 & 작도 | `[KR]` | `ProhibitedZoneOverlay.tsx`, `ZoneDigitizer.tsx`, `api/zones*.ts`, `api/admin/zones.ts` | `0.25°` 정적 청크 + Supabase 델타, 3-Tier 신뢰 계층 |
| 공용 낚시점 POI & 메모 | `[KR]` | `ShopDetailPanel.tsx`, `ShopFormModal.tsx`, `api/admin/shops.ts` | 포인트 파이프라인과 완전 격리 |

## 2. 캐스팅 · 비거리 · 수심 물리 엔진

| 기능 | 범위 | 주요 모듈 | 비고 |
|---|---|---|---|
| 3D RK4 공중 탄도 엔진 | `[GLOBAL]` | `physicsEngine.ts` (`simulateCast3D`) | 공기밀도, `rodPower`/`rodLengthM`, 맞바람(`headwindMps` `+`/`-`), 횡풍 라인 배부름 |
| 3D RK4 수중 침강 & 드리프트 | `[GLOBAL]` | `physicsEngine.ts` (`simulateSink3D`), `tackleCalibration.ts` | 에기 활공 양력, `uCrit` 일치, `reached=false` 시 `simCurr.vAvg` 반영 |
| 물리 불변식 TDD | `[GLOBAL]` | `physicsConsistency.test.ts` | 부호·단조성·수식 일치성 회귀 방지 |
| 1-Tap 채비 프리셋 콤보 (최대 8개) | `[GLOBAL]` | `MapTacklePopover.tsx`, `tacklePresets.ts` | 로드/길이/합사 저장 + 선택 후 미끼 가변 재선택 |
| 바다 방향 자동 캐스팅 아크 (기본 ON) | `[GLOBAL]` | `waterTileLoader.ts`, `waterRaycaster.ts` | 엔진 독립형 OpenFreeMap `z=14` `.pbf` MVT 24방위 레이캐스트, LRU 32타일 |
| KHOA 150m 격자수심 연동 | `[KR]` | `depthGrid.ts` 등 | IDW 수심 보간 + 실시간 조위 합성 |
| 카운트다운 수심 보정 | `[EXPERT]` | `DepthCalibratorModal.tsx` | 상세보기에서 채비 비거리 탭으로 이관 |

## 3. 기상 · 조석 · 해양 데이터 라우터 (`src/services/env/`)

| 기능 | 범위 | 주요 모듈 | 비고 |
|---|---|---|---|
| 국가별 프로바이더 라우터 | `[GLOBAL]` | `countryRouter.ts`, `types.ts` | 좌표/국가 기준 자동 선택 |
| 한국 조석·해양 | `[KR]` | `krProvider.ts`, `api/khoa-proxy.ts`, `api/swtc-proxy.ts` | KHOA 53개 관측소, SWTC 7일, KASI 합삭, 서해 7물/남·동해 8물 |
| 일본 조석·해양 | `[JP]` | `jpProvider.ts`, `api/openmeteo-proxy.ts` | JMA 42개 항구 프록시(Vercel 12함수 제한 통합), 5단계 `潮回り` |
| 미국/글로벌 폴백 | `[GLOBAL]` | `usProvider.ts`, `globalProvider.ts` | 해외 지역 지원 확장 구조 |
| Open-Meteo 통합 프록시 | `[GLOBAL]` | `api/openmeteo-proxy.ts`, `weatherApi.ts` | `0.02°` 스냅, CDN 캐시, 서킷 브레이커, 타임아웃 직접 호출 폴백 |
| 48시간 타임라인 시뮬레이터 | `[GLOBAL]` | `SpotWeatherTideTab.tsx` | 조위 가이드라인, 풍속, 파고, 수심, 입질 지수 연동 |

## 4. 어종 생태 · 입질 지수 · 의사결정

| 기능 | 범위 | 주요 모듈 | 비고 |
|---|---|---|---|
| 지역별 어종 DB 격리 | `[GLOBAL]` | `src/core/ecology/speciesRegistry.ts`, `jpSpeciesDatabase.ts` | KR(NIFS 30종+) / JP 분리, 국가 변경 시 관심 어종 동기화 |
| Bottom-Up 입질/여건 점수 | `[GLOBAL]` | `biteScore.ts`, `fishingCondition.ts` | 수온 대사 게이트 + 주야간 해창 + 조류 위상 + 탁도 + Smoothstep 안전 캡 |
| Easy / Expert UI 분리 | `[GLOBAL]` | `SpotDashboardTab.tsx`, `SpotWeatherTideTab.tsx`, `SpotLogsTab.tsx`, `MapView.tsx` | Easy: 요약/GO·NO-GO, Expert: 육각 레이더/세부 물리/카운트다운 보정 |
| 출조 포인트 비교 & 목록 | `[GLOBAL]` | `MultiSpotCompareModal.tsx`, `SpotListModal.tsx` | 시간 변경 동기화, 해외 리스트 환경 배치 수신 |

## 5. 조과 기록 · 복기 · 메모 · 가이드

| 기능 | 범위 | 주요 모듈 | 비고 |
|---|---|---|---|
| 다채비 세션 조과/꽝 기록 | `[GLOBAL]` | `CatchLogModal.tsx`, `SessionRigRows.tsx` | 히트/꽝 동시 기록, 과거 날짜 환경 자동 복원 |
| 무권한 PhotoPicker & EXIF GPS | `[GLOBAL]` | `exifExtractor.ts` | `application/octet-stream` 우선, 업로드 전 GPS 보존 |
| '꽝' 물리 복기 엔진 | `[GLOBAL]` | `postMortemEngine.ts` | 사리 탁도, 저서 수온 손실, 상대 풍향 분석 |
| 상세 5탭 분리 구조 | `[GLOBAL]` | `SpotDashboardTab`, `SpotWeatherTideTab`, `SpotLogsTab`, `SpotDirectionsTab`, `SpotMemosTab` | `SpotDetailPanel.tsx` 컨테이너(3,383 → ~1,520줄) |
| 가이드/도움말 모달군 | `[GLOBAL]`/`[KR]` | `BiteScoreHelpModal`, `ChecklistModal`, `FishingPhysicsModal`, `BeginnerGuideModal`, `SpeciesQuickModal`, KR 전용 `TideGuideModal`/`RockfishBaitModal` | `ko`/`ja`/`en` 전체 번역(KR 전용 제외) |

## 6. 글로벌화 · 인증 · 저장소 · 플랫폼 · 안정성

| 기능 | 범위 | 주요 모듈 | 비고 |
|---|---|---|---|
| 멀티리전 & SI 단위 경계 | `[GLOBAL]` | `countryManifest.ts`, `siBoundary.ts` | 제주/마라도/울릉/독도(KR) vs 대마도(JP), 풍향/조류 관행 분리 |
| 소셜 OAuth & 세션 | `[GLOBAL]` | `oauthService.ts`, `api/auth-session.ts`, `LoginModal.tsx` | KR: 카카오·네이버·구글, JP: 구글 전용, HMAC-SHA256 30일 세션 |
| Local / Cloud 저장소 분리 | `[GLOBAL]` | `localPrivateStore.ts`, `useCloudDataSync.ts`, `ConfigModal.tsx` | `Local (Private)`에서도 공용 레퍼런스 조회, `.exfish` 백업/복원 게이팅 |
| CDN·동기화 레이스 방어 | `[GLOBAL]` | `api/exfish-master.ts`, `api/my-private-data.ts`, `pendingOverrides.ts` | SWR 600s, 본인 소유 공개/비공개 전체 반환, TTL 30m |
| 사진 업로드 | `[GLOBAL]` | `api/upload-photo.ts`, `cloudDb.ts` | Vercel Blob 전환(Base64 DB 저장 차단) |
| Android 하이브리드 | `[GLOBAL]` | `capacitor.config.ts`, `android/` | Capacitor 8, 딥링크 OAuth, 햅틱, 볼륨 줌, safe-area |
| 안정성 · 접근성 | `[GLOBAL]` | `ErrorBoundary.tsx`, `i18nDialog.ts`, `App.tsx` | 루트 ErrorBoundary, `<html lang>` 동기화, `Escape` 닫기, 17개 모달 ARIA dialog |
| 버전 자동 동기화 | `[GLOBAL]` | `scripts/sync-version.mjs`, `package.json` | SSOT `package.json` → `src/version.ts`, `build.gradle`, `version.properties` (`prebuild`/`version`/`cap:sync`) |

## 7. 알려진 반복 이슈 핫스팟 (모니터링 대상)
1. 디지털 줌(`2x`/`3x`) 투영 오프셋 및 터치 제스처 계약 (`GoogleBaseMap.tsx`, `MapView.tsx`)
2. Edge CDN/SWR/로컬 낙관적 캐시 레이스 (`useCloudDataSync.ts`, `pendingOverrides.ts`, `api/exfish-master.ts`)
3. 지도 엔진 간 기능·SDK 비대칭 (`poiSearch.ts`, `waterTileLoader.ts`)
4. KR/JP 경계·단위·다국어 누수 (`countryManifest.ts`, `siBoundary.ts`, `i18nDialog.ts`)
5. 물리 엔진 보정값·부호 회귀 (`physicsEngine.ts` + `physicsConsistency.test.ts`)
6. 모바일 safe-area / HUD 겹침 (`MapView.tsx`)
