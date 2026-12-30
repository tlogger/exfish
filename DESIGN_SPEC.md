# 🎣 ExFish 모바일/웹 플랫폼 세부 설계 사양서 (v2.00.00)
> **슬로건**: *"ex-gf, ex-wife, and ex-fish. 떠나버린 물고기를 기리며..."*  
> **버전**: `2.00.00-20261230` (`versionCode 27`, SSOT: `package.json` + `scripts/sync-version.mjs`)  
> **최종 개정일**: 2026년 12월 30일  
> **공개 저장소**: [https://github.com/tlogger/exfish](https://github.com/tlogger/exfish)  
> **라이브 서비스**: [https://exfish.vercel.app/](https://exfish.vercel.app/)  
> **문서 상태**: 실제 프로덕션 코드 대조 동기화 완료 (v6.0 아키텍처 / 앱 릴리스 v2.00.00)  
> **연관 문서**: [FEATURES_DEV.md](./docs/FEATURES_DEV.md) · [FEATURES_USER.md](./docs/FEATURES_USER.md) · [CHANGELOG.md](./CHANGELOG.md)

---

## 0. 공학 & 물리 기호 정의표 (Nomenclature Table)

본 사양서 전반에서 사용하는 물리량, 수학 기호, SI 단위 및 낚시 현장 관용 단위를 정의합니다. 모든 내부 계산은 **SI 단위 경계 (`src/core/units/siBoundary.ts`)** 를 통과하여 수행되며, UI 출력 시에만 국가별 단위·풍향 관행으로 변환됩니다.

| 기호 (Symbol) | 물리량 명칭 (Quantity) | SI 단위 | 현장 관용 단위 | 비고 |
| :--- | :--- | :---: | :---: | :--- |
| $D_{\text{cast}}$ | 공중 탄도 실효 비거리 | $\text{m}$ | $\text{m}$, $\text{yd}$ | 3D RK4 적분(`simulateCast3D`) 산출치 |
| $L_{\text{rod}}$ | 낚싯대(로드) 전장 | $\text{m}$ | $\text{ft}$ | 기본 $8.6\text{ ft}$ ($\approx 2.62\text{ m}$) |
| $W$ | 루어·채비 총 자중 | $\text{kg}$ | $\text{g}$, $\text{oz}$, 호 | $0.5\text{g} \le W \le 150\text{g}$ |
| $\text{PE}$ | 원줄 합사 호수 규격 | 무차원 (Gou) | 호 (PE) | 직경 $d_{\text{line}} \approx 0.165\text{mm} \times \sqrt{\text{PE}}$ |
| $v_{\text{head}}$ | 캐스팅 방위 기준 맞바람 성분 | $\text{m/s}$ | $\text{m/s}$, $\text{kt}$, $\text{mph}$ | 양수(`+`) 맞바람, 음수(`-`) 뒷바람 |
| $S_{\text{drift}}$ | 측풍 및 라인 배부름 횡방향 편류 거리 | $\text{m}$ | $\text{m}$ | 오렌지 착수 호선 편위 |
| $v_{\text{sink}}$ | 루어 수중 정지 종단 침강 속도 | $\text{m/s}$ | $\text{m/s}$, $\text{sec/m}$ | 3D RK4 수중 침강(`simulateSink3D`) |
| $u_{\text{crit}}$ | 원줄 양력 붕괴 임계 유속 | $\text{m/s}$ | $\text{m/s}$ | $L_{\text{sub}} = 1.15 H$ 및 $\alpha_{\text{slip}}$ 연동 |
| $V_{\text{current}}$ | 해류/조류 표층 유속 | $\text{m/s}$ | $\text{m/s}$, $\text{knot}$ | $1\text{ kt} \approx 0.514\text{ m/s}$ |
| $H_{\text{eff}}$ | 실시간 조위 합성 유효 수심 | $\text{m}$ | $\text{m}$, $\text{ft}$ | KHOA 격자수심 + 조위 편차 |
| $T_{\text{bottom}}$ | 채비 바닥 안착 소요 시간 | $\text{s}$ | $\text{초}$ | `reached=false` 시 `simCurr.vAvg` 반영 |
| $D_{\text{drift,tide}}$ | 침강 중 조류 수평 흘림 거리 | $\text{m}$ | $\text{m}$ | 수중 드리프트 시뮬레이션 결과 |

---

## 1. 프로젝트 개요 및 핵심 기술 스택

### 1.1 플랫폼 비전
ExFish는 생존 편향(Survivorship Bias)에 치우친 기존 낚시 앱과 달리, 실패한 출조('꽝/Skunk')까지 당시의 정량적 물리 스냅샷(수온, 조석, 유속/유향, 풍향/풍속, 기압, 채비)으로 기록하고 복기하는 **글로벌 테크니컬 피싱 인텔리전스 계측기**입니다.

### 1.2 핵심 기술 스택
- **프론트엔드 코어**: React 19 + TypeScript + Tailwind CSS v4 + Vite 8
- **모바일 네이티브 런타임**: Capacitor 8 (`@capacitor/android ^8.5.3`) — `com.tlogger.exfish`, `systemBar` safe-area 대응, 딥링크 OAuth, 햅틱, 물리 볼륨 줌
- **4대 통합 지도 엔진 (`UnifiedMapOverlay.tsx`)**:
  - **Kakao Maps** (`KakaoBaseMap.tsx`, `react-kakao-maps-sdk`) — KR 기본 후보, 지명/POI 검색 SDK 온디맨드 로드
  - **VWorld** (`VWorldBaseMap.tsx`) — KR 국토지리정보원 배경지도/위성 + 프록시/직접 폴백
  - **Google Maps** (`GoogleBaseMap.tsx`) — 비동기 `importLibrary` 로더 + 글로벌 위성 + 디지털 줌 중심 오프셋 정규화
  - **OSM / MapLibre GL** (`OsmBaseMap.tsx`, `maplibre-gl ^6.19.0`) — JP/글로벌 기본 엔진, 벡터 타일 기반 고속 패닝
- **오버레이 & 공간 엔진**:
  - `WindFlowCanvasOverlay.tsx` — Windy 스타일 Canvas 2D 바람 입자 오버레이 + `+24h` 접이식 타임 슬라이더
  - `waterTileLoader.ts` + `waterRaycaster.ts` — 지도 엔진 독립형 단일 OpenFreeMap MVT `.pbf` 타일(`z=14`) 24방위 수역 레이캐스트(LRU 32타일, 6h TileJSON 캐시)
  - `HaeRoadEncOverlay.tsx` — KR·관리자 전용 전자해도 타일
  - `ProhibitedZoneOverlay.tsx` + `ZoneDigitizer.tsx` — KR 전용 낚시금지구역 폴리곤 & 사용자 작도
- **차트·사운드·안정성**: Recharts 3, Web Audio API 듀얼톤 경보(`880Hz → 440Hz`), 루트 `ErrorBoundary.tsx`, `<html lang>` 자동 동기화, `Escape` 닫기, 17개 모달 `role="dialog" aria-modal="true"`, `i18nDialog.ts`
- **서버리스/CDN 프록시 (Vercel `api/`)**:
  - `auth-session.ts`, `exfish-master.ts`, `my-private-data.ts`, `openmeteo-proxy.ts`, `khoa-proxy.ts`, `swtc-proxy.ts`, `haeroad-tile.ts`, `upload-photo.ts`, `zones.ts`, `zones-delta.ts`, `admin/shops.ts`, `admin/zones.ts`, `_lib/auth.ts`
- **스토리지 및 인증**:
  - Supabase (PostgreSQL + RLS + Delta Sync)
  - **Vercel Blob** (`/api/upload-photo`) — 이미지 업로드 전용 (DB Base64 저장 차단)
  - IndexedDB (`zoneCache` 등) + `localStorage` (`localPrivateStore.ts`, `pendingOverrides.ts`)
  - OAuth: KR(Google/Kakao/Naver), JP(Google 전용) + HMAC-SHA256 30일 세션(`api/auth-session.ts`)

---

## 2. 글로벌 다국가 · 다국어 · 단위 경계 아키텍처

### 2.1 멀티리전 매니페스트 (`src/core/config/countryManifest.ts`)
- **지원 권역**: `KR`(대한민국 — 제주/마라도/울릉도/독도 포함), `JP`(일본 — 대마도 분리, 전국 50개 레퍼런스 워킹 루어 포인트 DB 서빙)
- **국가별 분기**:
  - KR 전용 기능: 낚시점 POI, 낚시금지구역 폴리곤, 해로드 ENC, KHOA 안전경고, 한국형 가이드(`TideGuideModal`, `RockfishBaitModal`), Kakao/VWorld 지도, 카카오·네이버 로그인
  - JP / 글로벌: OSM/Google 지도, Google 로그인, Google Maps/Roadview/YouTube 로케일 딥링크, 일본 5단계 `潮回り`(大潮/中潮/小潮/長潮/若潮)

### 2.2 3개 언어(`ko` / `ja` / `en`) & SI 단위 경계 (`src/core/units/siBoundary.ts`)
- 내부 물리·입질 계산은 항상 **SI 단위** 및 **표준 방위각**으로 수행합니다.
- UI 출력 및 입력 변환 시에만 국가 관행(한국/일본: 바람이 불어오는 방향, 미국 등: 불어가는 방향, `m/s` / `kt` / `mph`, `m` / `ft`, `°C` / `°F`)을 적용합니다.
- `document.documentElement.lang`은 `uiLocale` 변경 시 실시간 동기화됩니다.
- 모든 `alert`/`confirm` 다이얼로그는 `src/utils/i18nDialog.ts`(`pickLocaleText`)를 통해 3개 언어로 출력됩니다.

### 2.3 지역별 어종 레지스트리 (`src/core/ecology/speciesRegistry.ts`)
- 한국(NIFS 기반 30종+) 및 일본(`jpSpeciesDatabase.ts`) 어종 풀을 엄격히 격리합니다.
- 국가 변경 시 관심 대상어종(`ConfigModal.tsx`), 입질 지수 계산, 검색 결과, 가장 가까운 포인트가 즉시 해당 국가 기준으로 전환됩니다.

---

## 3. UI 밀도 모드 (Easy / Expert) & 설정 통합

- **통합 설정 모달 (`ConfigModal.tsx`)**: 환경 설정 + 계정 정보 단일 카드 통합, 상단 고정 `[저장]` / `[Logout]` 버튼, 국가(Country) 하위에 모드(`Easy` / `Expert`) 배치, 관심 대상어종 flat 전개, `Local (Private)` / `Cloud (Share)` 저장소 모드 선택.
- **Easy vs Expert 차이**:
  - **상세 홈 (`SpotDashboardTab`)**: Easy는 GO/CAUTION/NO-GO 및 점수 요약 중심; Expert는 육각 여건 레이더·세부 물리 지표 노출.
  - **기상·물때 (`SpotWeatherTideTab`)**: Easy는 실시간 기상 + Windy.com 링크 중심; Expert는 전체 지표 및 타임라인 상세.
  - **어종·조과 (`SpotLogsTab`)**: Easy는 현재 점수 및 실시간 입질 지수 유지; Expert는 실시간 환경 상세 포함.
  - **캐스팅 아크 (`MapView`)**: Easy는 아크와 비거리 중심; Expert는 착수/하강/흘림 텍스트 및 **카운트다운 수심 보정(`DepthCalibratorModal`)** 활성화.

---

## 4. 지도 엔진, 디지털 줌 & 바다 방향 자동 캐스팅 아크

### 4.1 단일 통합 오버레이 (`UnifiedMapOverlay.tsx`)
- 4개 지도 엔진 위에 단일 좌표계로 마커, 화면 공간 클러스터링(`spotClustering.ts`), 스윗스팟, 다중 세그먼트 거리 측정, 가상 십자선/1m D-Pad를 렌더링합니다.
- **디지털 슈퍼 줌 (`2x`/`3x`)**:
  - Google Maps: `getGoogleCenterOffset` 기반 중심 오프셋 정규화로 `2x`/`3x` 마커 어긋남 방지(`transition-transform` 제거).
  - 디지털 줌 상태에서도 inner scaled div의 `550ms` 롱프레스 및 `onDoubleClick`으로 포인트 추가 가능.
- **지명/POI 검색 (`src/utils/poiSearch.ts`)**:
  - VWorld 선택 시에도 Kakao SDK(`libraries=services,clusterer&autoload=false`)를 온디맨드 로드.
  - 검색 완료 시 `digitalZoom`을 `1.0`으로 복귀하고 지도 정중앙에 `📍 {name} ×` 핀 표시.

### 4.2 엔진 독립형 바다 방향 자동 캐스팅 아크 (`waterTileLoader.ts`, `waterRaycaster.ts`)
- 포인트 설정 시 캐스팅 아크는 **기본 ON**으로 시작합니다.
- 현재 지도 엔진이 OSM이 아니어도(Kakao/VWorld/Google 포함) 단일 OpenFreeMap `z=14` `.pbf` 벡터 타일을 받아 `@mapbox/vector-tile` + `pbf` v5(`PbfReader`)로 파싱하고 24방위 수역 레이캐스트로 바다 방향을 자동 지정합니다.
- 실패 시 풍향/북쪽 폴백으로 안전하게 동작하며, LRU 32타일 + TileJSON 6시간 캐시를 사용합니다.

---

## 5. 3D RK4 비거리 및 수중 침강 물리 엔진 (`physicsEngine.ts`, `tackleCalibration.ts`)

> ※ 기존 v5.2의 단순 해석식($D_{\text{cast}} = 55 \cdot K_{\text{length}} \dots$)은 레거시 개념으로 대체되었습니다.

### 5.1 공중 탄도 시뮬레이션 (`simulateCast3D`)
- 3D 4차 룽게-쿠타(RK4) 적분으로 발사각, 공기 밀도, 라인 재질(`PE`/`MONO`/`FLUORO`), 로드 파워/전장(`rodPower`, `rodLengthM`), 맞바람(`headwindMps`: `+` 맞바람 / `-` 뒷바람) 저탄도 펀치, 횡풍 라인 배부름(`T_belly`)을 적분합니다.
- 캐스팅 아크는 Wind 시간 슬라이더(`+24h`) 변경 시 실시간 풍향·풍속·조위 수심을 반영하여 즉시 재계산됩니다.

### 5.2 수중 침강 & 조류 드리프트 (`simulateSink3D`)
- 루어 형상(지그헤드/온스/에기/캐스팅볼/메탈지그)별 유체항력과 **에기 활공 양력(무풍/정수 구간 포함)** 을 적용합니다.
- 임계유속(`uCrit`) 수식을 RK4 잠수 길이($L_{\text{sub}} = 1.15 H$) 및 슬립 계수(`alphaSlip`)와 일치시켰으며, 바닥 미도달(`reached=false`) 시 `effSinkSpeedMps`에 `simCurr.vAvg`를 반영합니다.
- `src/utils/physicsConsistency.test.ts`로 물리 부호·단조성·수식 일치성 불변식을 자동 검증합니다.

### 5.3 1-Tap 채비 프리셋 콤보 (`MapTacklePopover.tsx`, `tacklePresets.ts`)
- 최대 8개 프리셋(낚싯대 종류/길이/합사 호수) 등록·삭제.
- 프리셋 선택 후에도 미끼(무게/종류)를 가변적으로 즉시 재선택하여 비거리·침강 결과를 확인할 수 있습니다.

---

## 6. 국가별 조석·기상 라우터 & Open-Meteo 프록시

- **라우터 구조 (`src/services/env/`)**:
  - `countryRouter.ts` — 좌표/국가 코드 기반 프로바이더 선택
  - `krProvider.ts` — KHOA 53개 조위관측소, SWTC 7일 조석(Cosine Hermite Spline), KASI 합삭, 서해 7물제/남·동해 8물제, 150m 격자수심 IDW
  - `jpProvider.ts` — JMA 42개 항구 조석 프록시(`openmeteo-proxy.ts` 통합, Vercel Hobby 12함수 제한 준수), 일본 5단계 `潮回り`
  - `usProvider.ts` / `globalProvider.ts` — 해외/글로벌 fallback
- **Open-Meteo 안정화 (`api/openmeteo-proxy.ts`, `src/utils/weatherApi.ts`)**:
  - **`0.02°` 스냅** 좌표 캐싱으로 동일 권역 중복 호출 절감
  - 프록시 타임아웃/오류 시 짧은 실패 캐시 + 클라이언트 직접 호출 폴백(`2m/s` 고착 방지)
  - KR/JP 리스트 환경 데이터 배치 수신 및 타임아웃·서킷 브레이커

---

## 7. 동기화 · CDN 캐시 · 저장소 전략

- **`Local (Private)` vs `Cloud (Share)` (`localPrivateStore.ts`, `useCloudDataSync.ts`)**:
  - `Local (Private)` 모드에서도 클라우드 공용 레퍼런스 포인트를 읽을 수 있으며, 개인 포인트는 로컬에만 저장되고 `.exfish` 백업/복원 버튼이 활성화됩니다.
  - 일본 50개 레퍼런스 포인트는 클라우드 동기화 상태에서 분리 보호되어 초기화로 소실되지 않으며 DB에서 관리됩니다.
- **CDN & 동기화 레이스 방어 (`api/exfish-master.ts`, `api/my-private-data.ts`, `src/utils/pendingOverrides.ts`)**:
  - `api/exfish-master.ts`: `SWR` **600초(10분)** 로 단축하여 신규/수정 포인트 반영 지연 최소화
  - `api/my-private-data.ts`: `is_public` 여부와 무관하게 **본인 소유 미삭제 행 전체** 반환
  - `pendingOverrides.ts`: 낙관적 반영 보호 TTL **30분**
  - `App.tsx`: `saveCloudSpot()` boolean 반환값 검증으로 무음 저장 실패 방지
- **이미지 업로드**: `api/upload-photo.ts` → **Vercel Blob** (DB Base64 저장 차단) + 업로드 전 EXIF/XMP GPS 추출 보존.

---

## 8. 지형 조건부 안전 경보, 금지구역 & 공용 낚시점 (KR 전용)

- **조건부 안전 경보**: `ROCK`, `SEAWALL`, `BEACH` 지형에서만 연안안전사고 위험예보 및 들물 고립 카운트다운(90분 기준) + Web Audio API 듀얼톤(`880Hz → 440Hz`) 가동.
- **낚시금지구역 폴리곤 (`api/zones.ts`, `api/zones-delta.ts`, `api/admin/zones.ts`)**: KHOA/VWorld/고시 정적 `0.25°` 청크(`public/zones/`) + Supabase 델타 + 3-Tier 신뢰 계층 + `ZoneDigitizer.tsx` 작도.
- **공용 낚시점 POI (`fishing_shops`, `shop_memos`, `api/admin/shops.ts`)**: 기존 포인트 파이프라인과 격리 운영, 관리자 등록.
- **해로드 ENC 전자해도 (`HaeRoadEncOverlay.tsx`, `api/haeroad-tile.ts`)**: KR·관리자 전용.

---

## 9. 시스템 컴포넌트 계층도

```mermaid
graph TD
    Main["main.tsx"] --> EB["ErrorBoundary.tsx"]
    EB --> App["App.tsx (전역 상태·검색·Escape·언어 동기화)"]
    App --> Sync["hooks/useCloudDataSync.ts"]
    App --> Splash["SplashScreen.tsx"]
    App --> MapView["MapView.tsx (4대 엔진 통합 & HUD)"]
    App --> SpotDetail["SpotDetailPanel.tsx (5탭 컨테이너)"]
    App --> ShopDetail["ShopDetailPanel.tsx (KR 전용)"]
    App --> Modals["모달 그룹 (17개 ARIA dialog)"]

    MapView --> BaseMaps["Kakao / VWorld / Google / Osm BaseMap"]
    MapView --> Unified["UnifiedMapOverlay.tsx (클러스터/아크/측정)"]
    MapView --> Wind["WindFlowCanvasOverlay.tsx (+24h)"]
    MapView --> Tackle["MapTacklePopover.tsx (1-Tap 8프리셋)"]
    MapView --> Zones["ProhibitedZoneOverlay / ZoneDigitizer / HaeRoad"]

    SpotDetail --> T1["SpotDashboardTab.tsx"]
    SpotDetail --> T2["SpotWeatherTideTab.tsx"]
    SpotDetail --> T3["SpotLogsTab.tsx"]
    SpotDetail --> T4["SpotDirectionsTab.tsx"]
    SpotDetail --> T5["SpotMemosTab.tsx"]

    Modals --> Config["ConfigModal.tsx (국가/Easy·Expert/저장소)"]
    Modals --> SpotForm["SpotFormModal.tsx"]
    Modals --> CatchLog["CatchLogModal.tsx / SessionRigRows.tsx"]
    Modals --> Compare["MultiSpotCompareModal.tsx / SpotListModal.tsx"]
    Modals --> Calib["DepthCalibratorModal.tsx (Expert)"]
    Modals --> Guides["BiteScoreHelp / Beginner / Physics / Checklist / Tide / Rockfish"]
```

---

## 10. 버전 자동 동기화 및 테스트 정책

- **버전 단일 진실 공급원(SSOT)**: `package.json` `"version"` (`a.bb.cc`)
- **자동 동기화 스크립트 (`scripts/sync-version.mjs`)**:
  - `src/version.ts` (`APP_VERSION = 'a.bb.cc-yyyymmdd'`)
  - `android/app/build.gradle` (`versionCode`, `versionName`)
  - `android/app/version.properties` (`VERSION_CODE`)
  - `prebuild`, `version`, `cap:sync`, `build:release` 훅에 자동 연결.
- **검증 체계**: `vitest run`(단위/물리 불변식/KR·JP 조석 일치성/수역 타일 로더/다국어 경계), `tsc -b`, `vite build`, `oxlint --quiet`.
