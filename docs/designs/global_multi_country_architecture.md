# ExFish Global Multi-Country Architecture & Single-Codebase Strategy

*   **Author:** Luke
*   **Status:** Proposed
*   **Date:** 2026-12-25

--------------------------------------------------------------------------------

## Overview

ExFish(`com.tlogger.exfish`, React 19 + Vite 8 + TypeScript 7 + Capacitor 8.5)는 한국 연안 루어·원투 낚시 시장을 대상으로 구축된 3D RK4 캐스팅·수중 침강 물리 엔진 앱입니다. 본 설계는 단일 코드베이스로 해외 다국가(`JP`, `AU`, `NO`, `GB`, `US`) 확장을 수용하되, 1인 개발자의 시장 검증 지연과 유지보수 비용을 억제하기 위해 **인터페이스는 다국가 확장 호환으로 설계하고 Stage 1 출시는 한국(`KR`) + 일본(`JP`) 범위로 한정**합니다.

핵심 제품 포지셔닝은 **채비·지형 기반 출조 판단(Tactical Go/No-Go)**입니다. 기존 해양·낚시 앱이 제공하는 일반 기상·조석 수치나 산출 근거가 비공개인 정적 솔루나 점수 대신, **해안 방향을 자동 감지하는 `Auto Casting Arc`**, **실제 채비의 3D 비거리·바닥 도달 여부·안착 시간(`Countdown Depth Calibrator` 보정 포함)**, **`Sweet Spot` 공략 가능성**, **2계층 1탭 채비 선택**, 그리고 **기기 로컬 기본 비공개 조과 축적**을 전 국가 공통 UI 흐름으로 제공합니다.

Stage 1은 광고·결제·`Pro` 홍보 문구가 없는 인프라 비용 `$0` 무료 출시로 운영합니다(초기 사용자 혜택·과금 정책은 Stage 2 전환 시점에 확정).

## The Problem

현재 ExFish 코드베이스(`v1.09.02`)에는 해외 확장 시 장애·이탈·신뢰 저하로 이어지는 5가지 구조적 문제가 있습니다.

1. **비공개 약속과 실제 코드의 충돌**: 포인트와 꽝 로그가 미로그인 상태에서도 `is_public: true` 기본값으로 공용 Supabase에 업로드되며, `cloudDb.ts`의 메모·낚시점 함수 일부는 로컬 모드 가드 없이 직접 쓰기를 수행합니다. 또한 `localStorage` 단독 사용은 iOS WKWebView 7일 ITP 정리 및 5MB 용량 한도 때문에 사용자 데이터 소실 위험이 있습니다.
2. **한국 전용 가정의 코드 전역 침투**: `weatherApi.ts`의 `timezone=Asia%2FSeoul` 5개소 고정, 기기 로컬 시계 기반 예보 인덱싱, 10초 타이머의 해외 조석 한국 항구(`KOREA_HARBORS`) 덮어쓰기, `osm` 모드에서의 Kakao SDK 전체화면 차단, 경도 거리 계수(`88800`)·`'우럭'`(미등록 어종 기본값) 폴백·한국 내비 링크 고정, API 키 미설정 `Esri`/`CARTO`/`tile.openstreetmap.org` 타일이 혼재합니다.
3. **기존 해외 경쟁 앱의 기능 공백**: 소셜 앱(Fishbrain, ANGLERS)은 포인트 공개 공유 구조로 비공개 기록에 부적합하고, 일반 조석·기상 앱(Fishing Points, TideGraph BI, Nautide, WillyWeather)은 정적 솔루나 점수 중심이며 *"현재 채비가 이 바람·조류에서 목표 지점 바닥에 닿는가"*를 계산하지 못합니다.
4. **초기 진입 마찰과 수심 해상도 한계**: 신규 사용자는 포인트와 캐스팅 각도를 수동 등록하기 전까지 `Casting Arc`를 볼 수 없고, 일본 연안의 무료 GEBCO(450m) 수심 격자는 50m 연안 캐스팅 구간에서 육지와 심해를 혼합해 오판을 유발합니다.
5. **1인 개발 스코프 과적재 및 패키지 분리 위험**: Stage 1 전에 6개국·20권역·5개 조석 엔진·4개 수심 COG·CMEMS·GBIF·96개 시드를 동시에 구축하면 시장 반응 확인 전 개발 기간이 장기화됩니다. 또한 별도 유료 패키지(`exfish.pro`) 분리는 Google Play 반복 콘텐츠 제재 위험, Open-Meteo 무료 약관의 상업 제품 홍보 제한 저촉 가능성, 기존 평점·리뷰·ASO 자산 승계 단절을 일으킵니다.

본 설계는 선행 **Phase 0(글로벌화 선행 리팩터링 및 차단 결함 수정)**으로 한국 전용 결함을 분리하고, `KR + JP` Stage 1에서 벡터 타일 기반 `Auto Casting Arc`, RK4 역산 수심 보정, 선택형 로컬 우선 저장소, GPS 마스킹 공유카드를 검증해 위 문제 해결을 목표로 합니다.

## Goals

*   **G1 — 단일 코드베이스 다국가 확장성 확보**: `AppConfigV2`와 좌표 파생 `SpotGeoContext`(`resolveRegionByCoord` — 기존 `tideService.ts`의 `isOverseasCoordinate` 재사용), 3계층 `SpotAndLogRepository`, SI 전용 환경 어댑터(`TideProvider`, `BathymetryProvider`, 통합 `openMeteoClient`)를 분리하여 Stage 1 이후 `AU`, `NO`, `GB`, `US` 추가 시 Presentational JSX 내 국가 분기 0건을 달성합니다.
*   **G2 — 비공개 기본값 및 데이터 무결성 확보**: 미로그인 및 기본 `Local-Only` 모드에서 **저장된 개인 포인트·`Sweet Spot`·조과·꽝 로그·메모·사진의 외부 DB 업로드 0바이트**(날씨·해양 조회용 프록시 좌표 전송 제외)를 보장합니다. 네이티브에서는 `@capacitor/filesystem` `Directory.Data`(원자적 쓰기 + `.bak` 백업, WebKit 7일 ITP 비대상)를, 웹/PWA에서는 `IndexedDB`(일반 Safari 탭 ITP 삭제 한계 고지 및 백업 유도)와 `.exfish` 수동 백업/복원을 제공합니다.
*   **G3 — 해외 조석·기상·거리 정확도 및 과거 복원 확보**: 모든 `timezone=Asia%2FSeoul` 하드코딩 및 10초 `KOREA_HARBORS` 덮어쓰기를 제거하고, 90일 과거 환경 복원(`catchSync.ts`)에서 해외 좌표의 한국 부이 덮어쓰기를 차단합니다. 일본 JMA 60분조 천문조 예측 결과를 공식 JMA 2026 4개 항만 조석표와 비교해 `RMSE < 5cm`, 만·간조 시각 오차 `5분 미만`을 만족시킵니다.
*   **G4 — 초기 실행 직후 `Quick Pin` + `Auto Casting Arc` 제공**: 일본 시드 포인트 25개 또는 지도 위 임의의 해안선 1탭(`Quick Pin`)만으로 OpenFreeMap 벡터 타일 기반 바다 방향 `Auto Casting Arc`(다중 수역 `Flip Side / 反対側` 포함, 메모리 내 레이캐스트 목표 `p95 < 5ms`), 풍상 육지 `風裏`(바람 차폐 참고 배지), 초기 수심·바닥 도달 여부, 2계층 1탭 채비 선택을 표시합니다.
*   **G5 — 50m 연안 수심 자가 보정 (`Countdown Depth Calibrator`)**: 착수→라인 슬랙 착저 탭 2회로 RK4 역산 수심 및 상대 조위차($D(t) = D_{\text{solved}} + (h(t) - h(t_0))$)를 포인트별 최근 3~5회 중앙값으로 로컬 저장해 450m GEBCO 의존 없이 현장 수심 추정 오차를 `±1~1.5m` 범위 이내로 수렴시키는 것을 목표로 합니다(현장 실측 검증).
*   **G6 — Stage 1 인프라 비용 `$0` 무료 운영 및 GPS 마스킹 공유카드**: 광고 0 · 결제 0 · `Pro`/유료화 예고 문구 0 조건과 NFR 기준 출처 표기 및 `SpotListModal` 조회 캡(`50km` 반경 내 상위 15개)으로 무료 호출량 증가를 완화합니다. 비공개 포인트 좌표·명칭·파일명·딥링크를 가리고 기상·채비·물리 결과만 이미지로 내보내는 GPS 마스킹 텔레메트리 공유카드로 일본 X 유입을 지원합니다.
*   **G7 — 일본 `Basic / Expert` 및 상업 안전 타일 정비**: 전 국가 공통 `ConfigModal`에서 `Basic / Expert` 전환을 제공하고(`Basic`에서도 `Auto Casting Arc`·바닥 도달 표시는 유지), 일본 `HYBRID` 위성 타일은 GSI 항공타일(출처·가공 표기 준수)로 교체하며 Stage 2 유료화 전 `Esri`/`CARTO`/`tile.openstreetmap.org` 제거 경로를 확정합니다.
*   **G8 — 기존 회귀 품질 유지**: 현행 `v1.09.02` 기준 기존 99개 단위 테스트(3D RK4 물리 엔진·조석·동기화 등) 통과(계약 변경에 따른 6개 테스트 갱신 포함)와 신규 핵심 경계 단위 테스트 통과를 유지합니다.

## Non-Goals

*   **해외 갯바위 침수 탈출 타이머 및 비상 알람 사이렌**: 개별 갯바위 단차 고도와 국지 너울 런업 데이터 없이 해외에서 탈출 카운트다운을 제공하는 것은 오경보와 인명 안전 위험이 있으므로 `KR` 외 지역에서는 비활성화하고 일반 기상/파고·파주기 주의 표기만 유지합니다.
*   **Stage 1 내 `AU`, `NO`, `GB`, `US` 데이터 파이프라인 일괄 구축**: NOAA/Kartverket/TICON-4/FES2022 조석 엔진, NOAA CUDEM/EMODnet/AusSeabed 수심 COG, CMEMS Python 크론, GBIF 배치 ETL, 5종 원투 프로필, 서구권 어종 DB는 일본 시장 검증 게이트 통과 전까지 구축하지 않습니다.
*   **별도 유료 앱 패키지(`exfish.pro`) 생성**: Google Play 반복 콘텐츠 제재 위험, 무료 앱 내 상업 앱 홍보에 따른 Open-Meteo 약관 저촉 가능성, 기존 평점·리뷰·ASO 자산 승계 단절 때문에 생성하지 않습니다.
*   **Stage 1 내 결제·`Pro` 홍보 배지·`Founder` 예고 UI·무제한 `Lifetime` IAP**: Open-Meteo 무료 약관 준수 및 장기 비과금 사용자 API 비용 누적 방지를 위해 Stage 1 UI에는 결제·`Pro`·`Founder` 혜택 예고 문구와 인증서 민팅 인프라를 넣지 않으며, 향후 Stage 2에서도 `Lifetime`은 기간·수량 한정으로 제한합니다.
*   **공개 소셜 조과 피드 및 90+ 지자체 어업 규제 실시간 스크래핑**: 비공개 포인트 노출 방지와 1인 개발 유지보수 한계 때문에 제외합니다.
*   **Stage 1 초반의 대규모 정적 SEO 랜딩(`/shelter/:port`) 및 조기 네이티브 iOS 정식 인증**: 일본 iOS는 `Vercel PWA` 3주 선검증 후 수요 확인 시 로그인 숨김 `Local-Only` 네이티브 iOS로 출시해 Apple Guideline 4.8·5.1.1(v) 심사 부담을 Stage 2로 이연합니다.

## Open Questions

*   **Q1 — `West Expansion Gate` 정량 통과 KPI**: 일본 Stage 1 출시 후 `AU/NO/GB/US` 파이프라인 확장 및 Stage 2 유료화 검토로 넘어갈 최종 기준을 후보안(출시 후 6주 내 일본 일간 다운로드 `≥ 100`, D7 잔존율 `≥ 25%`, `Auto Casting Arc`/`Depth Calibrator` 주간 사용률 `≥ 40%`)으로 확정할지 결정이 필요합니다.
*   **Q2 — `SpotListModal` Stage 1 환경 조회 캡**: 기본값은 **`50km` 반경 내 상위 `15`개**(`forecast_days=1`, 기존 `weatherApi.ts` `0.02°` 스냅 통일)로 고정하되, 실측 429 빈도에 따라 `10~20`개 범위 내 조정 여부를 운영 지표로 판단합니다.
*   **Q3 — JMA 2026 4개 공식 검증 항만 (확정)**: `JmaHarmonicTideProvider` 단위 테스트 기준 항만 4곳은 **도쿄(TK)·오사카(OS)·하카타(HK)·오타루(OT)**(일본 4개 생태권역 대표)로 확정합니다.
*   **Q4 — `Local-Only` iOS 앱 출시 트리거**: Vercel PWA 3주 검증 중 어떤 iOS 트래픽 기준(후보: iPhone Safari 방문 비중 `≥ 45%` 및 홈화면 추가율 `≥ 15%`) 도달 시 Apple Developer Program(연 `$99`) 가입 및 `Local-Only` 네이티브 iOS 출시를 진행할지 확정해야 합니다.
*   **Q5 — Stage 1→2 `Open-Meteo` 상업 티어 전환 임계치**: 무료 일 1만 콜의 60% 경고선인 **일 6,000콜** 도달 시 `€29/월` Commercial Standard로 전환할지, 일본 정식 출시 직후 격자 해상도(`0.02°`, 약 2km 수준) 유지와 약관 여유를 위해 조기 전환할지 결정이 남아 있습니다.
*   **Q6 — 일본 외 `HYBRID` 위성(`Esri`) 및 폴백 타일(`CARTO Dark`/`tile.openstreetmap.org`) 대체재**: Stage 2 유료화 전 일본 외 지역의 `Esri World Imagery`와 폴백 `CARTO Dark`·`tile.openstreetmap.org`를 어떤 상업 안전 소스(예: 자체 R2 `Protomaps PMTiles` 또는 OpenFreeMap 단일 폴백)로 교체할지 확정해야 합니다.

## Critical User Journeys (CUJs)

### CUJ 1: 일본 신규 앵글러 첫 실행 (`Quick Pin` + `Auto Casting Arc` + `風裏`)

*   **Given**: 일본어 기기 환경(`ja-JP`), 신규 설치(로컬 저장소 공란), `Local-Only` 기본 모드, `ConfigModal` 기본값 `Basic`.
*   **When**: 앱을 최초 실행해 국가 `JP`를 확정하고, 도쿄만 또는 임의의 방파제(L자 형태) 해안선을 1탭하여 `Quick Pin`을 찍은 뒤 기본 `Jighead+Worm` 무게를 변경합니다.
*   **Then**:
    *   Kakao SDK 오류나 한국 항구 조석 없이 `OSM` 지도와 일본 조석(5단계 `潮名`: `大潮/中潮/小潮/長潮/若潮`) 및 현지 시각(`Asia/Tokyo`) 기상·파고가 표시됩니다.
    *   OpenFreeMap 벡터 타일 레이캐스트 기반 `Auto Casting Arc`(메모리 내 연산 목표 `p95 < 5ms`)가 외해 방향으로 자동 정렬되고, 내항/외항 전환용 `Flip Side(反対側)` 칩과 기상 응답 수신 후 풍상 육지 기반 `風裏`(바람 차폐 참고 배지) 여부가 표시됩니다.
    *   `Basic` 모드 화면에 `GO / CAUTION / NO-GO` 판정, 1줄 행동 안내, 캐스팅 아크, 바닥 도달/부유 상태가 공학 기호(`U_crit`, `shear`) 없는 평문 일본어로 출력됩니다.

### CUJ 2: 현장 수심 자가 보정 (`Countdown Depth Calibrator`) 및 `Expert` 모드 전환

*   **Given**: 일본 25개 시드 포인트 중 하나 또는 `Quick Pin`에서 지형 아키타입 초기 추정 수심 범위(불확실성 포함)가 표시된 상태.
*   **When**: 사용자가 첫 캐스팅 착수 시점에 칼리브레이터 버튼을 탭하고, 라인 슬랙이 풀리는 착저 시점에 다시 탭한 뒤, `ConfigModal`에서 `Basic → Expert`로 전환합니다.
*   **Then**:
    *   앱이 현재 채비·원줄(`PE`/`Mono`/`Fluoro` 및 `reelSize` 반영)·유속으로 RK4 역산을 수행해 $D_{\text{solved}}$와 현재 조위 $h(t_0)$를 기록하고(유효 범위 이탈 또는 미착저 시 저장 거부), 최근 3~5회 측정 중앙값으로 포인트 로컬 저장소에 반영합니다.
    *   이후 모든 조위 시점의 바닥 도달 판정과 안착 시간이 상대 조위차 $D(t) = D_{\text{solved}} + (h(t) - h(t_0))$ 및 추정 불확실성(`±1~1.5m`) 기준으로 재계산됩니다.
    *   `Expert` 모드 전환 시 동일 화면에서 전체 3D RK4 파라미터(`v0`, 바닥 유지 임계 유속, 편류, 수온 곡선, 채비 세부 옵션)가 즉시 개방됩니다.

### CUJ 3: 비공개 로컬 기록(`Local-Only`), `.exfish` 백업 및 90일 과거 환경 복원

*   **Given**: 사용자가 로그인하지 않은 기본 `Local-Only` 상태(Stage 1 일본 전 플랫폼 기본).
*   **When**: 비공개 포인트·`Sweet Spot`·꽝(`ボウズ` / `Blank`) 로그를 저장하고, 대상어 사진이 없는 경우 풍경/채비 사진 EXIF(또는 수동 시각)로 90일 과거 환경을 복원한 뒤, 설정에서 `.exfish` 백업을 내보내고 다시 가져옵니다.
*   **Then**:
    *   저장된 포인트 좌표·`Sweet Spot`·메모·사진은 외부 DB로 **0바이트** 업로드됩니다(네이티브는 `Directory.Data` + `photos/` 분리·원자적 쓰기로 ITP 비대상, 웹/PWA는 `IndexedDB`에 저장되며 일반 Safari 탭 7일 ITP 한계와 백업 안내를 노출).
    *   90일 과거 환경 복원 시 해외 좌표가 한국 부이로 덮어쓰이지 않고 지점 현지 시각 기준으로 매칭됩니다.
    *   `.exfish` 내보내기/가져오기는 `schema_version` 검증을 거쳐 메타데이터를 복원합니다(사진 바이너리 미포함 명시). 기존 한국 로그인 사용자(`exfish_user_session_token` 보유)는 기존 HMAC 세션 + `api/my-private-data.ts` 경로로 비공개 클라우드 동기화를 유지합니다.

### CUJ 4: 기존 한국(`KR`) 사용자 데이터 보존 자동 마이그레이션

*   **Given**: 기존 `localStorage` 키(`exfish_map_provider`, `exfish_favorite_spot_ids`, `exfish_tackle_*`, 선택적으로 `exfish_user_session_token`)가 존재하는 한국 사용자.
*   **When**: 업데이트된 앱을 실행합니다.
*   **Then**:
    *   국가 선택 온보딩을 건너뛰고 `KR` 매니페스트로 자동 초기화되며, 로그인 세션 토큰이 있으면 `cloud_sync`를 유지하고 미로그인 상태면 `local_only`로 전환합니다.
    *   기존 4종 지도(`vworld/kakao/google/osm`), KHOA 조석·150m 수심, 한국어 99개 포인트, 갯바위 탈출 타이머(한국 한정)가 회귀 없이 동작합니다.
    *   기존 한국어 어종명(`우럭`, `광어`, `볼락` 등)은 Canonical ID 별칭 맵으로 유지됩니다.

### CUJ 5: GPS 마스킹 텔레메트리 공유카드 및 Stage 1 무료 운영

*   **Given**: Stage 1 무료 기간에 일본 비공개 포인트에서 채비·물리 계산을 마친 사용자.
*   **When**: 공유 버튼을 눌러 텔레메트리 카드를 생성해 OS 공유 시트로 전달하고, 정보 화면에서 데이터 출처를 확인합니다.
*   **Then**:
    *   비공개 포인트의 `spot.name`, 위경도, `?spot=` 딥링크, 파일명 내 `spot.id`가 모두 제거된 이미지 카드(권역·향방 + 선택적 권역명 숨김 + 평문 기상/채비/비거리/착저 결과)가 생성됩니다.
    *   Stage 1 기간에는 광고·결제·`Pro`/유료화 예고 문구가 노출되지 않고, 정보 화면에 NFR 기준 제공처별 출처가 표시됩니다.
    *   `HYBRID` 위성 전환 시 일본 영역은 GSI 항공타일(출처·가공 표기 포함)을 사용합니다.

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

기존 3D RK4 물리 엔진(`src/utils/physicsEngine.ts`)과 `v1.09.02` 기준 99개 단위 테스트는 내부 SI 단위(`m`, `g`, `m/s`, `°C`, `rad`)로 유지합니다. Presentational UI에는 국가 분기(`if (country === 'KR')`)를 금지하고, 모든 지역 차이를 5개의 어댑터 경계(`Config`, `Storage`, `Environment`, `Ecology`, `Map/Geometry`)로 격리합니다.

### 전체 데이터·제어 흐름

```mermaid
flowchart TD
    CFG["AppConfigV2 & SpotGeoContext(resolveRegionByCoord)"]
    subgraph STORAGE["3계층 SpotAndLogRepository"]
        SEED["ReferenceSeedLayer (KR 99 / JP 25 읽기 전용)"]
        LOC["LocalPrivateStore (Native Directory.Data / Web IndexedDB)"]
        CLD["PrivateCloudProxy (기존 HMAC + api/my-private-data.ts)"]
    end
    subgraph ENV["SI 전용 Environment Providers"]
        TIDE["TideProvider (KR: KHOA / JP: JMA 60분조, Z0 포함)"]
        WX["openMeteoClient (/api-openmeteo 0.02° 스냅 + 429 회로차단기)"]
        DEPTH["BathymetryProvider (KR: KHOA 150m / JP: 중립값 + RK4 역산)"]
    end
    GEO["Local Vector-Tile Raycaster (OpenFreeMap water, z>=13)"]
    ECO["Canonical-ID Species & Reason-Code Engine"]
    PHY["3D RK4 Physics Engine (SI, PE/Mono/Fluoro, spoolDiaMm)"]
    UI["단일 5탭 상세 UI Shell (Basic / Expert)"]

    CFG --> STORAGE
    CFG --> ENV
    CFG --> ECO
    CFG --> GEO
    CFG --> UI
    GEO -->|"Auto Casting Arc · Flip Side"| UI
    GEO -->|"isWindShelteredByLand (風裏 참고 배지)"| ECO
    ENV --> ECO
    ENV --> PHY
    PHY <-->|"정방향 예측 / 역산 보정 D(t)"| DEPTH
    PHY -->|"비거리·안착 결과"| UI
    ECO -->|"구조화 {code, params}"| UI
    STORAGE <-->|"조회 / 저장(Spot·Log·Memo·D0)"| UI
    UI -->|"선택 채비·콤보 입력"| PHY
```

### 핵심 도메인 용어 및 아키텍처 매핑 (Glossary)

| 용어 / 모듈 | 정의 및 파일 매핑 |
| :--- | :--- |
| **`Sweet Spot`** | 포인트 내부의 세부 공략 지점(서브 좌표·메모·수심/조류 조건 묶음). `FishingSpot.sweet_spots` 배열로 저장 |
| **`kr_mul` / 일본 5단계 `潮名`** | 한국 15물(서해 7물/남해 8물) 표기 체계 vs 일본 표준 5단계(`大潮/中潮/小潮/長潮/若潮`, 월령/조차 기준) |
| **`風裏` / `"Lee Shore"` 금지** | `風裏`는 풍상 지형이 바람을 막아주는 바람 차폐 구역. 영문 `"Lee Shore"`는 항해상 바람에 떠밀리는 위험 해안을 뜻하므로 오역 방지를 위해 금지하고 `"Wind-Shelter / Tailwind"` 사용 |
| **채비·단위 표기** | `iso_float`(구멍찌), `bombarda`(던질찌), `egi`(에기, `号`), `00·B·3B`(구멍찌 부력/봉돌 규격), `SURF`(원투 낚시, 기존 `LIVE` 생미끼 고정 해제), `MINNOW→GRUB`(기존 하드베이트 웜 치환 제거) |
| **물리 기호** | `v0`(초기 캐스팅 초속), `U_crit`(바닥 유지 임계 유속), `shear`(수심별 유속 구배) — UI/공유카드 노출 금지 |
| **`target_species` Pin 전용** | 사용자가 포인트에 등록한 어종은 `biteScore` 자동 어종 풀 필터가 아니라 상단 우선 표시(Pin)용으로만 사용 |
| **`datumZ0` / `해로드 ENC` / `activeSwtcWeeklyRef` / `ratio`** | `datumZ0`는 관측소 평균해면(MSL)과 조위표 기준면(DL)의 높이차(`TideProvider` 내부에 캡슐화); `해로드 ENC`는 관리자 전용 국내 전자해도 레이어; `activeSwtcWeeklyRef`는 `App.tsx` 10초 조석 갱신 참조 객체; `ratio`는 최적 수온 구간 이탈 시 `0..1` 정규화 활성 비율 |
| **아키텍처 → 파일 매핑** | `CountryManifest` → `src/core/config/countryManifest.ts`, `SpotAndLogRepository` → `src/core/storage/repositories.ts`, `LocalPrivateStore` → `src/core/storage/localPrivateStore.ts`, `TideProvider`/`Khoa`/`Jma` → `src/core/environment/*`, `BathymetryProvider` → `depthSinkEngine.ts`, `openMeteoClient` → `weatherApi.ts`, `waterRaycaster` → `src/core/geometry/waterRaycaster.ts`, `telemetryShareCard` → `src/utils/telemetryShareCard.ts` |

### 핵심 모듈 경계 및 인터페이스

#### 1. 2계층 설정(`AppConfigV2` + `SpotGeoContext`) (`src/core/config/`)
사용자 설정(`AppConfigV2`)과 포인트 좌표에서 결정론적으로 파생되는 물리/지역 규칙(`SpotGeoContext`, 기존 `src/utils/tideService.ts`의 `isOverseasCoordinate` 재사용 — 거친 사각형 `isKoreaBounds`가 서일본·규슈·하카타·대마도를 `'KR'`로 오분류하는 결함 방지)을 분리합니다.

```ts
type RegionCode = 'KR' | 'JP'; // Stage 1 활성 (AU/NO/GB/US는 Stage 2 확장)
type RigId = 'jighead_worm' | 'metal_jig' | 'hardbait' | 'iso_float' | 'bombarda' | 'egi' | 'surf';
type SurfProfileId = 'kr_default' | 'jp_nage';

interface UnitPreset {
  windUnit: 'ms' | 'knot' | 'kmh' | 'mph';
  currentUnit: 'knot' | 'ms' | 'cms';
  weightUnit: 'g' | 'oz' | 'gou';
  depthUnit: 'm' | 'ft';
  tempUnit: 'C' | 'F';
}

interface AppConfigV2 {
  onboarded: boolean;
  uiLocale: 'ko' | 'ja' | 'en';
  uiMode: 'basic' | 'expert';           // ConfigModal 전 국가 공통 전환 (Pro 명칭 미사용)
  storageMode: 'local_only' | 'cloud_sync';
  unitOverrides?: Partial<UnitPreset>;
  mapProvider: 'vworld' | 'kakao' | 'google' | 'osm';
  mapSecondaryLang: 'ko' | 'en' | 'ja'; // src/types/index.ts MapSecondaryLang 단일 import
  homeRegion: RegionCode;
}

interface SpotGeoContext {
  spotRegion: RegionCode;               // !isOverseasCoordinate(lat, lng) ? 'KR' : 'JP'
  tideProviderKey: 'khoa' | 'jma';
  depthProviderKey: 'khoa_150m' | 'prior_plus_calib';
  enableRockEvacTimer: boolean;         // KR: true / JP: false
  tideNameScheme: 'kr_mul' | 'jp_5stage';
  navigationApps: ('kakao' | 'tmap' | 'naver' | 'google' | 'apple')[];
}

interface CountryManifest {
  code: RegionCode;
  allowedMapProviders: ('vworld' | 'kakao' | 'google' | 'osm')[]; // KR: 4종 / JP: ['osm']
  defaultViewport: { lat: number; lng: number; zoom: number };
  unitPreset: UnitPreset;
  visibleRigIds: RigId[];
  defaultSurfProfileId: SurfProfileId;
  authMode: 'kr_social' | 'hidden_local_only';
}
```

#### 2. 3계층 `SpotAndLogRepository` (`src/core/storage/`)
UI 컴포넌트에서 `cloudDb.ts` 및 `localStorage` 직접 호출을 금지하고 단일 저장소 파사드로 통합합니다(`Preset` 최대 8개는 `AppConfigV2`/설정 스토어 소속, 기존 `src/utils/localDataAdapter.ts`는 `localPrivateStore.ts`로 흡수·폐기). `api/exfish-master.ts`는 기존 `KR` 공용 마스터 호환 전용이며 `Local-Only`·일본 시드에서는 호출하지 않습니다.
*   **`ReferenceSeedLayer`**: 번들/동적 `import()` 청크의 읽기 전용 공공 랜드마크(`is_reference: true`, `country_code`, `ecoregion_id`, `casting_start_deg`, `casting_end_deg`, `official_source_url`). Stage 1은 한국 99개 + 일본 공공 랜드마크 25개.
*   **`LocalPrivateStore` (런타임 기본값, 저장소 어댑터 발 외부 요청 0건)**:
    *   Native(Android/iOS): `@capacitor/filesystem` `Directory.Data` 내 `exfish_store_v2.json`에 **인메모리 직렬 쓰기 큐(`enqueueWrite`) + 유니크 임시 파일(`exfish_store_v2.${uuid}.tmp` → `rename`) + `.bak` 1세대 백업**으로 비동기 동시 쓰기 경합(Lost-Update)을 방지하고, `photos/` 하위 폴더로 사진 바이너리를 분리 저장합니다(iOS WKWebView 7일 ITP 비대상). 기존 미로그인 `KR` 사용자의 `localStorage` 스팟·조과·메모는 최초 1회 무손실 이관합니다.
    *   Web/PWA: `IndexedDB`(`exfish_private_db`, 기존 `zoneCache.ts`의 `exfish_zones_db`와 분리). 일반 iOS Safari 탭은 7일 미방문 시 ITP 정리 대상이 될 수 있음을 설정 화면에 고지하고 주기적 `.exfish` 백업을 유도.
    *   수동 백업: 1탭 `.exfish` JSON 내보내기/가져오기(`schema_version: 2`, 메타데이터 전용·사진 미포함, 최대 `10MB`, 가져오기 시 `id`(UUID) 기준 최신 `updated_at` 병합).
*   **`PrivateCloudProxy` (기존 `KR` 로그인 사용자 유지; `JP` Stage 1은 `Local-Only` 단일화)**:
    *   실제 코드의 **자체 HMAC-SHA256 세션(`api/auth-session.ts`) + `api/my-private-data.ts`(`SUPABASE_SERVICE_ROLE_KEY`, 허용 테이블: `fishing_spots`, `catch_logs`, `spot_memos`)**를 비공개 중개 계층으로 재사용합니다. `cloudDb.ts`의 미로그인 직접 anon 쓰기 및 빈 테이블 자동 시딩을 차단(`{ ok: false, reason: 'auth_required' }`)하고, KR 공용/관리자 낚시점 함수(`fishing_shops`/`shop_memos`)에는 `isLocalDataMode()` 가드를 추가해 `Local-Only` 외부 요청을 차단합니다. Stage 1은 DB DDL 마이그레이션을 수행하지 않으며, `toDbSpotRecord`는 기존 Supabase 테이블 허용 컬럼만 직렬화합니다.

#### 3. SI 전용 환경 어댑터 (`src/core/environment/`)
*   **`TideProvider` & 순수 커서 갱신**:
    *   `KhoaTideProvider`와 `JmaHarmonicTideProvider` 모두 **관측소 평균해면 오프셋($Z_0$)이 이미 반영된 기준면 조위(`cm`)**를 반환하도록 계약을 통일하고, UI 계층의 `datumZ0` 분기를 제거합니다.
    *   `JmaHarmonicTideProvider`: JMA 공개 60분조 조화상수(`amplitude`, `phaseLag`, 관측소별 `z0Cm`)의 지역 자오선($135^\circ\text{E}$) 위상차를 그리니치(UTC) 위상($G$)으로 변환하고 천문인자($V_0$) 및 18.6년 교점 주기 보정($f, u$)을 적용해 목표 정확도(천문조 기준 `RMSE < 5cm`)로 로컬 합성합니다. 일본 25개 시드는 `station_id` 명시 바인딩, `Quick Pin`은 최근접 관측소를 사용하며 일본 5단계 `潮名`(`大潮 / 中潮 / 小潮 / 長潮 / 若潮`)은 구력 월령 룩업으로 산출합니다(`KOREAN_NEW_MOON_DATES`는 `kr_mul` 전용).
    *   `updateTideCursor(cachedTideDay, nowMs, spotUtcOffsetSec)`: `App.tsx`의 10초 타이머가 `calculateTideDay`를 재호출해 `KOREA_HARBORS`로 덮어쓰던 경로를 제거하고 캐시된 당일 조위 시계열의 커서만 갱신(지점 현지 자정 경과 시 재조회 트리거).
*   **통합 `openMeteoClient` & Vercel Proxy/CDN (`api/openmeteo-proxy.ts`) 정비**:
    *   `weatherApi.ts`의 5개 URL 모두 `timezone=auto`로 교체하고 응답의 `utc_offset_seconds`(누락 시 `0`)를 보관해 모든 `hourly.time` 인덱싱과 DST(23/25시간)·`UTC±14h` 날짜 경계를 지점 현지 시각으로 통일하며, 기존 한국어 출력 함수 5종을 다국어화합니다.
    *   `tideService.ts`의 Capacitor `localhost` 우회와 `0.01°` 스냅을 제거하고, 기존 `weatherApi.ts`의 `getOpenMeteoEndpointUrl('marine')`(`/api-openmeteo/marine`) 및 **`0.02°`(~2.2km) 스냅(`snapOpenMeteoCoord`)**을 `Quick Pin`·상세·리스트·조위 전 경로에 통일 적용합니다.
    *   프록시 정비: 공용 시드 비교·바람 피하기 비교 및 Stage 2 비용 절감을 위해 **Vercel Proxy + Edge CDN을 기본 경로로 유지**합니다(기존 SWR 헤더: 과거 `s-maxage=86400, swr=604800` / 예보 `s-maxage=1800, swr=3600` 유지). 허용 Origin(프리뷰 프로젝트 정규식 포함, 위반 `403`) + 파라미터 화이트리스트(위반 `400`) + `SpotListModal` 조회 캡(`50km` 상위 15개, `forecast_days=1`)을 적용하고, **Stage 1에서 Vercel 공유 IP가 `429/5xx`를 반환할 때만 네이티브 단말이 직접 호출로 빠지는 회로차단기(연속 3회 실패 시 5분 쿨다운, Stage 2 유료 키 활성 시 비활성화)**를 둡니다.
    *   `catchSync.ts`: 90일 과거 환경 복원 시 `isOverseasCoordinate` 가드로 해외 좌표의 한국 부이 덮어쓰기 차단.
*   **`BathymetryProvider` & `Countdown Depth Calibrator`**:
    *   좌표 파생 `SpotGeoContext`가 `KR`(`!isOverseasCoordinate`)일 때만 KHOA 150m 수심을 조회하고, 위도·경도 거리 계수를 `111320` 및 `111320 * Math.cos(lat * Math.PI / 180)`로 교정.
    *   **`Countdown Depth Calibrator` (RK4 역산)**: `Quick Pin` 초기 수심은 중립 기본값(`5m ± 2m`, 지형 선택 시 기존 아키타입 값 반영)으로 표시합니다. `[착수 탭]` → `[라인 슬랙 착저 탭]` 낙하 초($t_{\text{fall}}$)로 `simulateSink3D` 이분법 탐색(탐색 구간 `[0.5m, 40m]`, ~9회 반복, `0.2m` 수치 수렴 허용 오차)을 수행하고, **상대 조위차** $D(t) = D_{\text{solved}} + (h(t) - h(t_0))$로 기준면 오프셋을 소거합니다. 사전값 대비 `±50%` 하드 거부는 사용하지 않고 **물리 유효 범위(`[0.5m, 40m]`, `1.5s <= t_fall <= 90s`, `reached === true`) 단일 가드 + `sampleCount >= 2`부터 해당 포인트 누적 중앙값 대비 `±40%` 이상치 경고/거부 + 1탭 초기화(Reset)**를 적용합니다(`getLineSpec` 반영 선행 필수).

#### 4. 지도 · 벡터 타일 레이캐스트 `Auto Casting Arc` & `風裏` (`src/core/geometry/`, `src/components/`)
*   **데이터 소스**: 이미 로드된 OpenFreeMap MapLibre 벡터 타일(`source-layer: 'water'`, `visibility: 'none'` + `querySourceFeatures`로 불필요한 WebGL 오버드로우 제거, `pond`/`swimming_pool`만 제외해 항만 `dock`·하구 `river` 포함). `HYBRID` 위성 모드에서도 `openmaptiles` 타일 페치가 중단되지 않도록 최소 1개 가시 레이어(지명 라벨)를 유지합니다.
*   **알고리즘 (`zoom >= 13`, 메모리 내 연산 목표 `p95 < 5ms`)**:
    1. 기준점 $P(\text{lat}, \text{lng})$에서 `0°..345°` **24방위(`15°` 간격)** 레이를 캐스팅 구간(`30m, 60m, 100m`)과 메모리에 로드된 타일 경계 기준 **대칭 상한 반경 `min(600m, loadedTileEdgeDist)`**으로 투사(고줌 뷰포트 클리핑 방향성 편향 방지).
    2. 연속 수역 섹터 병합: 단일 섹터는 fetch 가중 이등분선 중심 `90°~140°`; 다중 섹터(L자 방파제·피어)는 최대 fetch 외해 섹터 기본 + 보조 섹터 고스트 아크 + **1탭 `Flip Side / 反対側` 버튼**; 전방향 수역(`>240°`)은 `120°` + 드래그 미세조정.
    3. **`風裏` 참고 배지 (안전 분리)**: 외부 기상 응답의 `windDirection` 수신 후 풍상 방위 육지 폴리곤 존재 여부를 판별해 **풍향 차폐 참고 배지**로만 표시합니다. **2D 폴리곤 차폐로 외해 파고/너울 `No-Go`(`isHazardOverride`)를 하향 완화하지 않습니다.**
*   **3단계 폴백(비-OSM `KR` 지도·래스터 폴백·타일 미로드 시)**: ① 시드 포인트 사전 지정 아크 → ② (`KR` 수심 보유 시) 심수심 기울기 방향 → ③ 등바람(무풍/미수신 시 `0°` 정북 기준) `120°` 아크 + 드래그 핸들.
*   **지도 지연 로딩 및 상업 안전 타일**: `KakaoBaseMap`/`VWorldBaseMap` 지연 로딩(`useKakaoLoader` 로딩·에러 분기를 `KakaoBaseMap` 내부로 격리), Google Maps 프리워밍을 `KR` Google 지도 선택 시점으로 한정, 금지구역 조회를 `!isOverseasCoordinate`로 한정. 일본 `HYBRID` 위성은 GSI `seamlessphoto`(출처·가공 표기 준수, 일본 bbox 제한), 일본 래스터 폴백은 모바일 WebView 403 위험이 있는 `tile.openstreetmap.org` 대신 **GSI 표준지도(`std`)**를 사용합니다. `ConfigModal`에서 전 국가 공통 `Basic / Expert` 전환을 유지합니다.

#### 5. Canonical-ID 어종 · Reason-Code 엔진 · 기존 유틸 재사용 (`src/core/ecology/`)
*   어종 키를 학명/Canonical ID(기존 `speciesDatabase.ts`의 `scientificName` 재활용 + 한국어 38종 별칭 맵)로 전환하고, 미등록 어종 폴백 시 `'우럭'` 하드코딩을 제거하고 권역 대표/중립 프로필 사용.
*   `biteScore.ts`: 북반구/한국 권역 하드코딩 및 한국어 정규식 제거, 권역별 `regionalTempRange` 오버라이드 + 최적 수온 이탈 시 비선형 감쇠(`ratio^1.35`, 경험적 보정값) 및 총점 74점 상한 캡(생존 한계 초과 시 25점).
*   엔진 출력 계약: `biteScore`, `fishingCondition`, `postMortemEngine`는 구조화 코드 `{ code, params }`를 반환하고 UI 계층 `i18n`(`ko/ja/en`)이 평문 번역(`꽝` / `ボウズ` / `Blank`). 기존 유틸(`fishingCondition.ts`, `windShadowPivot.ts`, `spotComparison.ts`, `weatherApi.ts`, `tackleCalibration.ts`, `poiSearch.ts`, `tideAlertSound.ts`) 재사용.

#### 6. 물리 엔진 보강 및 2계층 1탭 태클 (`src/utils/physicsEngine.ts`, `tacklePresets.ts`)
*   **원줄 재질·스풀 직경 반영**: `PE`/`MONO`/`FLUORO` 밀도(`970 / 1140 / 1780 kg/m³`) 및 직경표를 캐스팅·침강 물리 엔진에 반영하고, 선택 인자 `spoolDiaMm`(미전달 시 기존 고정값 유지 → 기존 99개 테스트 출력 유지)으로 스풀 마찰을 보정합니다.
*   **제한 완화**: `MINNOW` 웜 강제 치환 제거, `SURF` 생미끼/한국 길이 제한 해제, 서프·메탈 무게 상한 `250g` 상향(구멍찌/던질찌 `40g` 상한 유지), 드리프트 계산에 사용자 로드 스펙 전달.
*   **2계층 1탭 UI**: `Layer 1 (ComboPreset, 최대 8슬롯, 국가별 기본 3개, v1→v2 마이그레이션)` + `Layer 2 (TerminalRigQuickPick: 무게 g/oz/号·00·B·3B + 공통 3종/국가 특수 채비 1탭 교체)`.

#### 7. GPS 마스킹 텔레메트리 공유카드 및 iOS 검증 경로
*   **GPS 마스킹 공유카드 (`src/utils/telemetryShareCard.ts`)**: 기존 `SpotDetailPanel` 인라인 Canvas 2D PNG 생성기를 추출·확장합니다. 비공개 스팟(`!spot.is_public`)에서는 GPS 마스킹을 기본 활성화해 포인트명·위경도·딥링크·파일명 내 포인트 ID를 제거하고 선택적 `권역명 숨김` 토글을 제공합니다(`KR` 공개 스팟은 기존 딥링크 유지). 현지화 평문 렌더링 후 OS 공유 시트(데스크톱 PNG 다운로드 폴백)를 호출합니다.
*   **iOS 검증 경로**: Stage 1 `Vercel PWA` 3주 선검증 → 수요 확인(`Q4`) 시 로그인 숨김 `Local-Only` 네이티브 iOS 빌드(Guideline 4.8·5.1.1(v) Stage 2 이연). Capacitor 8.5 운영 보안 설정 및 Android 전용 API 플랫폼 가드, Phase 0 수동 트리거 iOS 컴파일 스파이크를 수행합니다. Stage 1에는 별도 `Founder` 인증 서버를 두지 않으며 초기 사용자 혜택 정책은 Stage 2에서 확정합니다.

--------------------------------------------------------------------------------

## Alternatives Considered

### Alternative A: Stage 1에서 6개국(20권역·5조석·4수심 COG·96시드) 동시 구축

*   **장점**: 6개국을 한 번에 열어 다국가 초기 트래픽을 동시에 시험할 수 있습니다.
*   **단점**: NOAA/Kartverket/JMA/TICON-4/FES2022 조석 5종, 수심 COG 4종, CMEMS 크론, GBIF ETL, 160~240종 어종 및 규제 큐레이션을 모두 마쳐야 출시 가능해 1인 개발 기준 출시가 장기 지연되며, 권역당 소수 시드로는 기존 현지 앱(`TideGraph BI` 등) 대비 초기 커버리지가 부족합니다.
*   **기각 사유**: 인터페이스는 다국가 확장 호환으로 설계하되 Stage 1 출시는 한국·일본(`KR + JP`)으로 좁혀 일본 시장 검증을 먼저 확보하고, 검증 게이트 통과 후 서구권 데이터 파이프라인을 순차 편입합니다.

### Alternative B: `ConfigModal` 내 `Basic / Expert` 토글 제거(단일 3계층 점진 공개)

*   **장점**: 설정 화면의 이중 모드 상태를 없애 상태 조합과 QA 매트릭스를 줄일 수 있습니다.
*   **단점**: 초보 앵글러(단순 출조 판정 선호)와 정밀 루어 앵글러(상시 3D RK4 파라미터·슬라이더 고정 선호)가 매 세션마다 인라인 아코디언을 반복 개폐해야 하며, 명시적 정보 밀도 고정 요구를 충족하지 못합니다.
*   **기각 사유**: 전 국가 공통으로 `ConfigModal` 내 `Basic / Expert` 전환을 유지해 정보 밀도를 사용자 선택에 맡깁니다. 모드 명칭은 `Pro` 대신 `Expert`를 사용해 Stage 1 무료 약관 충돌을 회피하고, `Basic`에서도 `Auto Casting Arc`와 바닥 도달 표시를 유지합니다.

### Alternative C: 별도 유료 패키지(`exfish.pro`) 분리 출시

*   **장점**: 무료 앱과 유료 앱의 API 키·인프라 계정을 패키지 단위로 분리할 수 있습니다.
*   **단점**: ① Google Play 반복 콘텐츠 정책 제재 위험, ② 무료 앱에서 별도 유료 앱을 홍보할 경우 Open-Meteo 무료 약관의 상업 제품 홍보 제한에 저촉될 수 있음, ③ 기존 무료 앱의 다운로드·평점·리뷰·ASO 자산이 새 패키지로 승계되지 않음, ④ 선결제 앱(Paid Upfront)은 무료 대비 설치 전환율이 크게 하락하고 한국 지역 영구 무료(`₩0`) 설정이 불가합니다.
*   **기각 사유**: 단일 패키지(`com.tlogger.exfish`)를 유지하고 Stage 1(인프라 비용 `$0` 무료) → Stage 2(동일 앱 하이브리드 IAP/구독 + 상업 API 키 전환) 구조로 진행합니다.

### Alternative D: 일본 연안 수심에 GEBCO 2024 (450m) COG 직접 투입

*   **장점**: 추가 사용자 탭 없이 전 해역 좌표를 자동 커버하며 무료 상업 이용이 가능합니다.
*   **단점**: 450m 격자는 연안 25~85m 캐스팅 구간에서 육지 고도와 심해 수심을 하나의 셀로 혼합해 부정확한 수심을 `simulateSink3D`에 전달하고, 오탐 `"바닥 미도달"` 안내를 유발합니다.
*   **기각 사유**: 지형 유형별 사전 수심 + 불확실성 범위로 초기값을 제공하고, `Countdown Depth Calibrator`(착수→착저 탭, RK4 이분법 역산 + 상대 조위차, 3~5회 중앙값)로 현장 수심을 로컬 보정하는 방식이 연안 50m 구간 실용성과 비용(`$0`) 면에서 적합합니다.

### Alternative E: `Auto Casting Arc`에 실시간 Overpass API 또는 GEBCO 기울기 단독 사용

*   **장점**: Overpass API는 OSM 원시 해안선 태그를 직접 조회할 수 있고, GEBCO 기울기는 벡터 타일 스타일 의존도가 없습니다.
*   **단점**: Overpass는 공개 서버 레이트 리밋·지연·오프라인 불가 문제가 크고, GEBCO 450m 기울기는 L자 방파제·피어·내외항을 구분하지 못합니다.
*   **기각 사유**: 이미 클라이언트에 로드된 OpenFreeMap MapLibre 벡터 타일(`source-layer: 'water'`, `visibility: 'none'` + `querySourceFeatures`)로 로컬 레이캐스트를 수행하고 미로드/래스터 환경에서 3단계 폴백을 제공하는 편이 비용·지연·내외항 판별 측면에서 유리합니다.

### Alternative F: Stage 1에서 `Pro · Early Access` 배지 및 API 키 미설정 `Esri` 위성 타일 유지

*   **장점**: Stage 2 유료화 예정 기능을 미리 알리고 기존 `osmBilingualStyle.ts` 수정량을 줄일 수 있습니다.
*   **단점**: `Pro` 업셀 배지는 Open-Meteo 무료 티어의 상업 제품 홍보 제한에 저촉될 수 있습니다. 또한 코드 점검 결과 관리자 전용 레이어는 `해로드 ENC`(`OsmBaseMap.tsx`)뿐이며 `Esri World Imagery`/`CARTO Dark`/`tile.openstreetmap.org`는 일반 해외 사용자에게도 노출됩니다.
*   **기각 사유**: Stage 1은 광고·결제·`Pro` 문구 없는 무료(`$0`)로 출시하고(`SpotListModal` 조회 캡 + 제공처별 출처 표기), 일본 `HYBRID` 위성 타일은 GSI 항공타일로 교체하며 Stage 2 전 `Esri`/`CARTO`/`tile.openstreetmap.org`를 제거합니다.

### Alternative G: `localStorage` 플래그, Supabase 로그인 필수화, 또는 교차 OS 16자 해시 복구키로 `Founder` 자격 보존

*   **장점**: `localStorage`는 구현이 단순하고, 로그인 필수화는 교차 OS 복원이 쉬우며, 16자 해시 복구키는 미로그인 상태의 Android ↔ iOS 전환까지 커버할 수 있습니다.
*   **단점**: `localStorage`는 iOS WKWebView 7일 ITP 정리·재설치 시 소실되고 DevTools에서 변조됩니다. 로그인 필수화는 `Local-Only` 비공개 저장 원칙 및 무로그인 진입 경험과 충돌합니다. 16자 해시 복구키는 무상태 설계를 훼손하고 해시 저장 테이블·남용 방지·발급 UI 공수를 추가합니다.
*   **기각 사유**: Stage 1에는 별도 인증 서버·복구키를 두지 않고, 초기 사용자 혜택 정책은 Stage 2 전환 시점에 확정합니다.

### Alternative H: Stage 1에서 네이티브 iOS 빌드·인증(Guideline 4.8·5.1.1(v)) 일괄 출시

*   **장점**: 일본 iOS 사용자에게 출시 첫날부터 App Store 설치와 클라우드 동기화를 제공할 수 있습니다.
*   **단점**: 현재 `api/auth-session.ts`는 Apple 로그인을 거부(HTTP 400)하며 Apple JWKS 검증·토큰 철회·계정 삭제까지 구현해야 합니다. Windows 환경에서 Capacitor 8.5 + SPM 플러그인을 검증 없이 출시 직전에 집중 배치하면 일정 리스크가 높습니다.
*   **기각 사유**: Phase 0에 `.github/workflows/ios-spike.yml` 컴파일 스파이크만 선행하고, 초기 일본 iOS 수요는 `Vercel PWA`(3주)로 선검증한 뒤 수요 확인 시 로그인을 숨긴 `Local-Only` 네이티브 iOS로 출시해 Guideline 4.8·5.1.1(v) 부담을 Stage 2로 이연합니다.

### Alternative I: 해외 갯바위 침수 탈출 타이머 및 무제한 `Lifetime` IAP 유지

*   **장점**: 해외 연안에서도 갯바위 안전 기능이 관심 요소가 될 수 있고, `Lifetime` 상품은 경쟁 6개사(Fishbrain, ANGLERS, Fishing Points, TideGraph BI, Nautide, WillyWeather) 대비 차별화된 결제 옵션입니다.
*   **단점**: 개별 갯바위 고도와 국지 너울 런업 데이터 없이 탈출 타이머를 제공하면 오경보와 인명 안전 위험이 큽니다. 무제한 `Lifetime`은 `KR` 무료·`Founder`와 함께 장기 비과금 사용자를 누적시켜 상업 API 비용 적자 위험을 만듭니다.
*   **기각 사유**: 해외 갯바위 탈출 타이머는 제외(`KR` 한정)하고 일반 기상/파주기 주의로 대체합니다. Stage 2의 `Lifetime` IAP는 기간 또는 좌석 한정으로 제한합니다.

### Alternative J: 신규 `decisionLayer.ts` 중복 신설

*   **장점**: 새로운 디렉터리 구조를 처음부터 독립 설계할 수 있습니다.
*   **단점**: 기존 `fishingCondition.ts`(`isHazardOverride`), `windShadowPivot.ts`, `spotComparison.ts`와 판정·풍향·차폐 로직이 중복되어 회귀 위험과 유지보수 비용이 증가합니다.
*   **기각 사유**: 기존 단위 테스트가 있는 유틸을 확장하고 `{ code, params }` 구조화 코드만 반환하도록 리팩터링합니다.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Security & Privacy**:
    *   기본 `Local-Only` 모드에서 저장된 개인 포인트·`Sweet Spot`·메모·사진의 외부 DB 업로드 **0바이트**(날씨·해양 조회용 프록시 좌표 전송 제외).
    *   기존 `KR` 클라우드 동기화는 HMAC 세션 + `api/my-private-data.ts` 서버 소유자 검증 및 `is_public = false` 강제. Stage 2 Apple 로그인 도입 시 `api/auth-session.ts` JWKS 검증 + 토큰 철회 + 앱 내 계정 삭제(Guideline 5.1.1(v)) 구현.
    *   `api/openmeteo-proxy.ts`의 와일드카드 허용(`*`) 제거 — 허용 Origin 검증, 파라미터 화이트리스트, 기존 SWR 캐시 헤더 유지.
*   **Performance & Latency**:
    *   `Auto Casting Arc` 벡터 타일 메모리 내 레이캐스트 목표: 중급 모바일(Snapdragon 7 / Apple A14급, `zoom >= 13`) 기준 **`p95 < 5ms`**.
    *   `Countdown Depth Calibrator` 이분법 역산 목표: 9회 이하 RK4 반복 **`p95 < 15ms`**.
    *   `Kakao`/`VWorld` SDK 지연 로딩으로 해외/OSM 초기 번들에서 한국 지도 청크 분리(목표: 초기 JS 번들 ≥ 30KB 절감).
*   **Data Integrity & Licensing**:
    *   Stage 1은 광고·결제·`Pro` 문구 0개, 제공처별 출처 표기(Open-Meteo `CC BY 4.0`, JMA/GSI `PDL 1.0`, KMA/KHOA `공공누리`), `SpotListModal` 조회 캡(`50km` 상위 15개)으로 무료 호출량 증가 완화.
    *   `FishBase`(`CC BY-NC 4.0`), API 키 미설정 `Esri`, `CARTO Dark`, `tile.openstreetmap.org`를 상업 Stage 2에서 배제.
    *   해외 갯바위 침수 탈출 타이머 비활성화로 미검증 경보에 의한 오경보 위험 제거.
*   **Rollout & Rollback**:
    *   기존 한국 `localStorage` 키 보유 사용자는 `KR` 매니페스트로 1회성 마이그레이션(국가 온보딩 스킵, 기존 로그인 토큰 보유 시 `cloud_sync` 유지).
    *   `LocalPrivateStore`는 `schema_version: 2` + 알 수 없는 필드 보존(forward-compatible) 정책 및 `.bak` 직전 정상본으로 롤백·`.exfish` 복원 지원.
    *   `enableRockEvacTimer`, `tideProviderKey`, `authMode`는 `CountryManifest` 플래그로 제어(빌드타임 설정 변경 시 재배포로 적용).

--------------------------------------------------------------------------------

## Risks & Limits

| 리스크 / 실패 모드 | 영향 | 완화책 |
| :--- | :--- | :--- |
| **OpenFreeMap 장애 또는 광고차단기(Brave Shields)** | 벡터 스타일 전체가 래스터 폴백으로 전환되어 `water` 레이어 소멸 | `waterRaycaster`가 3단계 폴백(① 시드 사전 각도 → ② KR 심수심 기울기 → ③ 등바람/정북 `120°` 드래그 핸들)으로 전환하고 일본 래스터 폴백은 GSI 표준지도(`std`) 사용 |
| **Vercel 공유 아웃바운드 IP의 Open-Meteo `429` 차단** | 무료 일 1만 콜/IP 한도 조기 소진 | 기존 SWR 캐시(과거 24h / 예보 30m) + 전 경로 `0.02°` 스냅 + `SpotListModal` 15개/`forecast_days=1` + Stage 1 `429/5xx` 시 네이티브 단말 직접 호출 회로차단기(연속 3회 실패 시 5분 쿨다운, Stage 2 유료 키 활성 시 비활성화) + `Q5` 상업 전환 |
| **iOS Safari 일반 웹 탭 7일 ITP 정리** | 홈화면 미설치 PWA/일반 탭의 IndexedDB가 7일 미방문 후 삭제 가능 | 설정 화면에 웹 저장 한계 고지 및 `.exfish` 수동 백업 유도; 네이티브 iOS/Android는 `Directory.Data` 사용으로 ITP 비대상 |
| **현장 수심 역산(`Countdown Depth Calibrator`) 오측정** | 탭 반응 지연(`±0.5~1.5s`)·국지 유속 편차·비착저(`reached === false`)로 수심 오염 | 물리 유효 범위(`[0.5m, 40m]`, `1.5s..90s`, `reached === true`) 가드 + `sampleCount >= 2`부터 누적 중앙값 대비 `±40%` 이상치 거부 + 1탭 Reset, UI에 `±1~1.5m` 추정 오차 표기 |
| **2D `風裏` 판정의 장주기 너울/월파 간과** | 차폐 표기를 안전 보장으로 오인 시 연안 사고 위험 | `風裏`로 파고/너울 `No-Go`(`isHazardOverride`) 하향 금지; 바람 차폐 참고 배지로만 표시 |
| **GSI `seamlessphoto` 일본 외 404·가공 표기·제3자 권리 예외** | 국경 해역 빈 타일 및 약관·권리 위반 | 일본 bbox `bounds` 제한 + 출처/가공 표기(`© 国土地理院 / 地理院タイル`) 강제; 일본 외 영역은 `Q6` 대체 타일 적용, Stage 2 전 제3자 권리 예외 검토 |
| **일본 APPI / `特定商取引法` 및 Stage 2 유료 전환 심사** | Stage 2 과금·개인정보 수집 시 현지 법규·스토어 심사 대응 필요 | 일본 Stage 1은 무로그인·`Local-Only`(개인정보 미수집·무결제)로 법적 노출 최소화; Stage 2 진입 전 `特定商取引法` 표기 및 Apple Guideline 3.1.1/4.8/5.1.1(v) 적용 |

--------------------------------------------------------------------------------

## Future Improvements

*   **Stage 2 & 서구권 확장 (`AU`, `NO`, `GB`, `US`)**: 일본 검증 게이트(`Q1`) 통과 후 `NOAA CO-OPS`(US), `Kartverket` + `MET Norway Oceanforecast 2.0`(NO), `@neaps/tide-predictor` + `openwatersio/tide-database`(TICON-4) + `FES2022` 해면고(AU/GB MVP), `CMEMS` GitHub Actions 크론, `GBIF`(`CC0`/`CC_BY` 전용, `FishBase` 배제) 배치 ETL, 권역별 정적 어업 규제 테이블(`official_url` 딥링크), 5종 `SURF_RIG_PROFILES`를 순차 편입합니다. 대용량 정적 지역 데이터는 기존 `/zones/:ver/:cell.json` 1년 불변 CDN 캐시 패턴을 확장 재사용합니다.
*   **Stage 2 상업 전환, 초기 사용자 혜택(`Founder`) 및 통합 인증**: `OPEN_METEO_API_KEY`(`€29/월` Commercial Standard, `customer-api.open-meteo.com` / `customer-marine-api.open-meteo.com` 자동 라우팅 및 Stage 1 직접 호출 폴백 비활성화) 활성화, `Esri`/`CARTO`/`tile.openstreetmap.org` 전면 제거, `api/exfish-master.ts` `country_code` 파티셔닝, `JP` `Opt-In Cloud Sync`·`api/my-private-data.ts` LWW/페이지네이션·DB DDL 마이그레이션, RevenueCat(`@revenuecat/purchases-capacitor`) 기반 기간/좌석 한정 `Lifetime` 포함 3티어 하이브리드 과금, 초기 사용자 혜택(iOS StoreKit 2 `AppTransaction.originalPurchaseDate` 소급 판별 및 Android 전환 프로모션), Apple Sign-In JWKS 검증 + 토큰 철회 + 앱 내 계정 삭제(Guideline 5.1.1(v))를 도입합니다.
*   **공개 웹 SEO 계산기 분리 번들**: `/calc/cast`, `/calc/sink`, `/shelter/:port`를 Capacitor 앱 셸과 분리된 별도 Vite 엔트리로 구성해 초기 웹 번들 비대화 없이 유입을 확보합니다.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

모든 작업은 **단일 통합 목록**으로 순서대로 수행하며, 실제 구현 코드는 본 설계 승인 후 별도 실행 단계에서 작성합니다. Stage 1 범위(`KR + JP`, 인프라 비용 `$0`, `Basic / Expert`)에 속하는 파일만 아래에 나열합니다.

### Target Files to Create / Modify / Delete

#### Phase 0 — 글로벌화 선행 리팩터링 및 차단 결함 수정

*(Phase 0 종료 체크포인트: Phase 1 착수 전 `node ./node_modules/typescript/bin/tsc -b`, `node ./node_modules/vite/bin/vite.js build`, `node ./node_modules/vitest/vitest.mjs run` 통과 필수.)*

##### 1. `src/core/config/countryManifest.ts` (Create)
*   **Type / Scope**: TypeScript Configuration Registry
*   **Proposed Changes**: `RegionCode`(`'KR' | 'JP'`), `UnitPreset`(명명 필드 `windUnit`/`currentUnit`/`weightUnit`/`depthUnit`/`tempUnit`), `RigId`, `SurfProfileId`, `AppConfigV2`, `SpotGeoContext`, `CountryManifest` 단일 레지스트리 및 좌표 기반 `resolveRegionByCoord(lat, lng)`(기존 `src/utils/tideService.ts:109-111` `isOverseasCoordinate` 재사용)를 정의합니다.

##### 2. `src/core/config/appConfigStore.ts` (Create)
*   **Type / Scope**: TypeScript State & Migration Module
*   **Proposed Changes**: `exfish_app_config_v2` 저장/복원(네이티브는 `@capacitor/preferences` 단일 소스, 웹은 `localStorage`; `ComboPreset` 8슬롯 포함). 기존 국내 키(`exfish_map_provider`, `exfish_map_mode`, `exfish_map_secondary_lang`, `exfish_wind_unit`, `exfish_sun_mode`, `exfish_favorite_spot_ids`, `exfish_tackle_*` 18개 키, `exfish_tackle_presets_v1`, `exfish_compare_spot_ids_v1`) 중 하나라도 감지 시 기존 키를 삭제하지 않는 1회성 마이그레이션으로 `{ onboarded: true, homeRegion: 'KR', uiLocale: 'ko', uiMode: 'basic', storageMode: hasSessionToken ? 'cloud_sync' : 'local_only', mapProvider: existingProvider ?? 'kakao', mapSecondaryLang: 'ko' }`를 생성합니다(`hasSessionToken`: `exfish_user_session_token` 존재 여부). `enforceMapProviderForRegion` 함수로 `JP` 선택 시 `mapProvider = 'osm'`을 강제합니다.

##### 3. `src/types/index.ts` (Modify)
*   **Type / Scope**: TypeScript Domain Types
*   **Proposed Changes**:
    *   `WindUnit`(`L3`)에 `'mph'` 추가(`'ms' | 'knot' | 'kmh' | 'mph'`), `CurrentUnit`(`L4`) 유지(`'knot' | 'ms' | 'cms'`).
    *   `MapSecondaryLang`(`L6`)에 `'ja'` 추가.
    *   `FishingSpot`: `is_deleted`(`L41`)·`updated_at`(`L42`) 기선언 유지, 선택 필드(`is_reference?: boolean`, `country_code?: string`, `ecoregion_id?: string`, `depth_calibration?: { depthM: number; refTideM: number; samples: Array<{ depthM: number; refTideM: number; measuredAt: string }>; sampleCount: number; sigmaM: number; updatedAt: string }`, `official_source_url?: string`) 추가.
    *   `CatchLog`: 기선언 `is_public`(`L64`) JSDoc 기본값을 `false`로 갱신(`is_deleted` `L65` 유지).
    *   `WeatherData`/`MarineData`에 `utcOffsetSeconds?: number` 추가.
    *   `ConditionGrade = 'GO' | 'CAUTION' | 'NO_GO'`, `BiteScoreBreakdown.windRelation`(`L302`) 및 Reason-Code `{ code: string; params?: Record<string, string | number> }` 타입 확장.

##### 4. `src/core/storage/repositories.ts` (Create)
*   **Type / Scope**: TypeScript Storage Port & Facade
*   **Proposed Changes**: `SpotRepository`, `CatchLogRepository`, `MemoRepository` 인터페이스(명시적 CRUD 메서드 및 반환 타입 `{ ok: boolean; reason?: string }`)와 단일 런타임 파사드를 정의합니다(`Preset`은 `appConfigStore`로 흡수, KR 공용 낚시점은 기존 `cloudDb` 경로에 `isLocalDataMode()` 가드 적용). `storageMode === 'local_only'`에서는 `LocalPrivateStore`만 호출(저장소 어댑터 발 외부 네트워크 요청 0건)합니다.

##### 5. `src/core/storage/localPrivateStore.ts` (Create) & `src/utils/localDataAdapter.ts` (Delete) & `src/utils/storage.ts` (Modify)
*   **Type / Scope**: TypeScript Local Persistence Adapter (Native + Web)
*   **Proposed Changes**:
    *   Native(Android/iOS): `@capacitor/filesystem` `Directory.Data` 내 `exfish_store_v2.json`에 인메모리 직렬 쓰기 큐(`enqueueWrite`) + 유니크 임시 파일(`exfish_store_v2.${uuid}.tmp` → `rename`) + `.bak` 1세대 백업 적용 및 `photos/` 하위 폴더 분리 저장(`CatchLog.photo_url`에 상대 파일명 참조).
    *   Web/PWA: `IndexedDB`(`exfish_private_db`, 기존 `zoneCache.ts:16` `exfish_zones_db`와 분리).
    *   기존 미로그인 `KR` 사용자의 `localStorage` 스팟·조과·메모 1회성 무손실 이관, UUIDv4 생성, `updated_at`, soft-delete tombstone(`is_deleted: true`), `.exfish` JSON 내보내기/가져오기(`schema_version: 2`, 최대 `10MB`, `id` 기준 최신 `updated_at` 병합, 메타데이터 전용·사진 미포함) API 제공.
    *   기존 `src/utils/localDataAdapter.ts`를 흡수·삭제하고 `src/utils/storage.ts`의 한국 샘플(`INITIAL_SPOTS`/`INITIAL_CATCH_LOGS`) 자동 시딩에 `KR` 조건 가드 추가.

##### 6. `src/utils/cloudDb.ts` (Modify) & `api/my-private-data.ts` (Modify — Verify/Guard)
*   **Type / Scope**: TypeScript Cloud Sync Adapter & Private Data Server Proxy
*   **Proposed Changes**:
    *   `cloudDb.ts`: `saveCloudSpot`, `saveCloudCatchLog` 기본값을 `is_public: false`로 변경하고, 미로그인(`user_id: 'user-me'`) 쓰기 차단(`{ ok: false, reason: 'auth_required' }`). `saveCloudMemo`/`deleteCloudMemo`는 `isLocalDataMode()` 가드 및 `/api/my-private-data` 경로로 이관. KR 공용/관리자 낚시점 함수(`saveCloudShop`, `deleteCloudShop`, `fetchShopMemos`, `saveShopMemo`, `deleteShopMemo`)에는 `isLocalDataMode()` 가드를 추가해 `Local-Only` 외부 요청을 차단하고 기존 `/api/admin/shops`·공용 경로를 유지(`api/my-private-data.ts:5` `WRITABLE_TABLES` 3종 유지). `L662` Edge CDN 폴백 `is_public !== false` 필터 추가, `L682-690`/`L781-789` 빈 테이블 자동 시딩 차단, `L413` `is_public ?? false` 수정. `toDbSpotRecord`는 Stage 1 DB DDL 미수행 원칙에 따라 기존 테이블 허용 컬럼만 직렬화(신규 로컬 전용 필드는 제외해 `PGRST204` 방지).

##### 7. `src/utils/apiBase.ts` (Modify)
*   **Type / Scope**: TypeScript Runtime Mode Helper
*   **Proposed Changes**: `isLocalDataMode()` 우선순위를 `VITE_DATA_MODE === 'local'`(빌드 강제) > 런타임 `AppConfigV2.storageMode === 'local_only'` 순으로 명시해 기존 테스트 호환성과 사용자 선택형 저장소를 모두 지원합니다.

##### 8. `src/utils/weatherApi.ts` (Modify)
*   **Type / Scope**: TypeScript Open-Meteo Client
*   **Proposed Changes**: 5개 URL(`L235, L241, L375, L586, L587`)의 `timezone=Asia%2FSeoul`을 `timezone=auto`로 교체하고, 응답의 `utc_offset_seconds`(누락 시 `0`)를 `WeatherData`/`MarineData`에 보관합니다. 모델 지정(`models=ecmwf_ifs`)을 `best_match`로 통일하고, `fetchWeatherData`/`fetchMarineData`에 선택 옵션 `forecastDays?: number`(기본 `4`, `SpotListModal` 요약 시 `1`, 캐시 키에 `d${forecastDays}` 포함) 및 Stage 1 `429/5xx` 네이티브 직접 호출 회로차단기(연속 3회 실패 시 5분 쿨다운, Stage 2 유료 키 활성 시 비활성화)를 추가합니다. 기존 `0.02°` 스냅(`snapOpenMeteoCoord`)을 export해 `tideService.ts`와 공유합니다. 기존 한국어 출력 함수 5종(`getWeatherText`, `getCompassDirection`, `getWindDirectionKor`, `getWindFlowDescKor`, `getCurrentDirectionKor`)을 다국어(locale/i18n) 지원으로 전환하고, `fetchHistoricalWeatherAndMarine`에 DST(23/25시간)·`UTC±14h` 현지 일자 매칭을 적용하며, `formatWindSpeed`/`formatCurrentVelocity`는 `src/utils/unitFormatter.ts`에 위임합니다.

##### 9. `api/openmeteo-proxy.ts` (Modify) & `api/_lib/auth.ts` (Modify)
*   **Type / Scope**: Vercel Serverless Proxy & Shared CORS Helper
*   **Proposed Changes**: `api/_lib/auth.ts`의 `setCorsHeaders(res, methods, req?)`에 선택 `req?` 인자를 추가(기존 7개 호출처 하위 호환 유지)해 허용 Origin(`https://exfish.vercel.app`, `https://localhost`, `capacitor://localhost`, `^https://exfish-[a-z0-9-]+\.vercel\.app$`) 검증 헬퍼로 통합합니다(Origin 미허용 → `403`, 쿼리 파라미터 화이트리스트 위반 → `400`). 기존 SWR 캐시 헤더(`s-maxage=86400, stale-while-revalidate=604800` / `s-maxage=1800, stale-while-revalidate=3600`)를 유지합니다.

##### 10. `api/exfish-master.ts` (Modify)
*   **Type / Scope**: Vercel Serverless Endpoint
*   **Proposed Changes**: 기존 5개 테이블의 `is_public=eq.true`·`is_deleted=neq.true` 강제를 유지하고 CORS 헤더를 `api/_lib/auth.ts` 공용 허용 Origin 헬퍼(`If-None-Match`·`ETag` 노출 유지)로 통일합니다(`country_code` 파티셔닝은 Stage 2로 이연).

##### 11. `src/utils/tideService.ts` (Modify)
*   **Type / Scope**: TypeScript Tide Service
*   **Proposed Changes**: `L483-486`의 Capacitor `localhost` 우회 분기와 `L453-454`의 `0.01°` 스냅을 제거하고, 기존 `getOpenMeteoEndpointUrl('marine')`(`/api-openmeteo/marine`, `timezone=auto`) 및 `snapOpenMeteoCoord`(`0.02°`)를 재사용합니다. 기기 로컬 시계/KST/`'SOUTH'` 8물제 의존 지점을 `utcOffsetSeconds` 및 지역 `tideNameScheme` 기반으로 교체합니다.

##### 12. `src/utils/tideEngine.ts` (Modify)
*   **Type / Scope**: TypeScript Tide Engine
*   **Proposed Changes**: 로컬 시계/`+09:00` 의존 계산을 `utcOffsetSeconds` 기반으로 교체하고, `KOREAN_NEW_MOON_DATES`는 `kr_mul` 전용으로 한정합니다. `updateTideCursor(cachedTideDay, nowMs, spotUtcOffsetSec): { tideDayInfo, needsDateRefresh }` 순수 함수를 추가해 10초 타이머가 해외 좌표를 `KOREA_HARBORS`로 덮어쓰지 않고 현지 자정 경과 시에만 재조회하도록 분리합니다. 일본 5단계 `潮名`(`大潮 / 中潮 / 小潮 / 長潮 / 若潮`) 구력 월령 룩업 포맷터를 추가합니다.

##### 13. `src/utils/depthSinkEngine.ts` (Modify)
*   **Type / Scope**: TypeScript Depth & Sink Engine
*   **Proposed Changes**: `L136`의 위도·경도 계수를 `111320` 및 `111320 * Math.cos(spotLat * Math.PI / 180)`로 교정하고, `L147, L166`의 `isDeepEastOrJeju` 분기를 `!isOverseasCoordinate(spotLat, spotLng)` 내부로 한정합니다. `calculateSinkTimeToBottom`(`L240, L244`)의 `GRUB`/`peLineSize: 1.0` 하드코딩에 선택 인자 `rigInput`/`lineSpec`을 추가합니다. 역산 RK4 이분법 `solveDepthFromFallTime(fallTimeSec, rigInput, envInput)`(탐색 구간 `[0.5m, 40m]`, `0.2m` 수렴 오차, 물리 유효 가드 `1.5s..90s`·`reached === true`, `sampleCount >= 2`부터 누적 중앙값 대비 `±40%` 이상치 거부) 및 상대 조위차 $D(t) = D_{\text{solved}} + (h(t) - h(t_0))$ 계산 함수를 추가합니다.

##### 14. `src/utils/castingLanding.ts` (Modify) & `src/utils/compassDeg.ts` (Create)
*   **Type / Scope**: TypeScript Casting Landing Hook & Shared Compass Utility
*   **Proposed Changes**: `useLandingKhoaDepth`가 `resolveRegionByCoord(lat, lng) === 'KR'`일 때만 KHOA `waterDepth`를 조회하도록 가드하고, 해외 좌표에서는 `spot.depth_calibration` → 중립/지형 기본값 순으로 반환합니다. 5곳에 중복된 8방위→각도 상수(`castingLanding.ts`, `spotComparison.ts`, `MapView.tsx`, `mapCanvasTypes.ts`, `SpotDetailPanel.tsx`, `biteScore.ts:540-542`)를 신규 `src/utils/compassDeg.ts`로 통합합니다.

##### 15. `src/utils/catchSync.ts` (Modify)
*   **Type / Scope**: TypeScript Historical Environment Restore
*   **Proposed Changes**: `isOverseasCoordinate` 가드를 적용해 해외 90일 과거 조과/꽝 복원 시 한국 부이 수온·풍속으로 덮어쓰지 않도록 차단하고, 로컬 시계 처리를 `utcOffsetSeconds` 기준으로 수정합니다.

##### 16. `src/utils/osmBilingualStyle.ts` (Modify) & `src/components/OsmBaseMap.tsx` (Modify)
*   **Type / Scope**: MapLibre Style Builder & OSM Map Component
*   **Proposed Changes**:
    *   `osmBilingualStyle.ts`: `buildBilingualTextField`에 `'ja'` 보조어 분기 추가. `HYBRID` 위성 모드에서 `water` 레이어는 `visibility: 'none'` 유지(`openmaptiles` 최소 1개 가시 라벨 레이어 유지). 일본 영역(`bounds: [122.9, 20.4, 154.0, 45.6]`) `HYBRID` 위성 소스를 GSI `seamlessphoto`(`https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg`, `maxzoom: 18`)로, 일본 래스터 폴백은 모바일 WebView 403 위험이 있는 `tile.openstreetmap.org` 대신 GSI 표준지도(`std`, `https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png`)로 교체하고 `buildOsmRasterFallbackStyle`에 attribution 필드를 추가. 타일 URL 템플릿을 단일 어댑터 상수로 격리(Stage 2 전 `Esri`/`CARTO` 교체 용이화).
    *   `OsmBaseMap.tsx`: 활성 지역 인자 전달 및 고정 크레딧을 일본 GSI 출처·가공 표기(`© 国土地理院 / 地理院タイル`) 동적 전환으로 수정.

##### 17. `src/components/MapView.tsx` (Modify), `src/components/KakaoBaseMap.tsx` (Modify), `src/components/VWorldBaseMap.tsx` (Modify), `src/components/GoogleBaseMap.tsx` (Modify), `src/components/mapCanvasTypes.ts` (Modify), `src/utils/poiSearch.ts` (Modify)
*   **Type / Scope**: React Map Components & Search
*   **Proposed Changes**:
    *   `MapView.tsx`: 정적 import 제거 → `KakaoBaseMap`/`VWorldBaseMap`(named export `.then(m => ({ default: m.KakaoBaseMap }))` `React.lazy` + `<Suspense>` 폴백) 지연 로딩. `useKakaoLoader()`와 `L807-830`의 `if (loading)`·`if (error)` 분기를 함께 `KakaoBaseMap.tsx` 내부로 이전. `loadZonesForBounds`를 `!isOverseasCoordinate`로 한정하고 `L795` 위도·경도 계수를 `111320` / `111320 * Math.cos(lat * Math.PI / 180)`로 교정. 초기 뷰포트를 `CountryManifest.defaultViewport`로 설정.
    *   `GoogleBaseMap.tsx`, `mapCanvasTypes.ts`, `poiSearch.ts`(국내 전용 Kakao 검색 분기 가드): `MapSecondaryLang` `'ja'` 지원 및 `compassDeg.ts` 통합.

##### 18. `src/main.tsx` (Modify), `capacitor.config.ts` (Modify), `src/utils/nativeBridge.ts` (Modify), `vercel.json` (Modify), `src/utils/tideAlertSound.ts` (Modify)
*   **Type / Scope**: App Entry, Native Config & Deployment Config
*   **Proposed Changes**:
    *   `src/main.tsx`: `prewarmGoogleMapsApi('ko')`를 `homeRegion === 'KR' && mapProvider === 'google'` 시점으로 지연.
    *   `capacitor.config.ts`: `ios: { scheme: 'capacitor' }` 추가, 운영 빌드 `webContentsDebuggingEnabled: false` 및 `allowMixedContent: false` 적용.
    *   `src/utils/nativeBridge.ts`: Android 전용 API(`createChannel`, `exitApp`, `smallIcon`, `backButton`)를 `Capacitor.getPlatform() === 'android'`로 가드.
    *   `src/utils/tideAlertSound.ts`: 첫 `pointerdown` 사용자 제스처에서 iOS WebKit `AudioContext` 잠금 해제.
    *   `vercel.json`: `regions`를 `["icn1", "hnd1"]`로 확정(한국·일본 RTT 개선).

##### 19. `src/App.tsx` (Modify)
*   **Type / Scope**: Root App Orchestrator
*   **Proposed Changes**: 10초 조석 갱신 타이머(`activeSwtcWeeklyRef` 포함)를 `updateTideCursor` 호출로 교체. `handleSaveSpot`(UUIDv4 생성) 및 모든 직접 `cloudDb` 호출처를 `Repository` 파사드로 전환. `SpotListModal` 요약 조회에 `50km` 반경 상위 `15`개 캡 + `forecastDays: 1` 적용.

##### 20. `src/components/SpotDetailPanel.tsx` (Modify), `src/components/ShopDetailPanel.tsx` (Modify) & 탭 분리 모듈 `src/components/SpotWeatherTideTab.tsx` (Create), `src/components/SpotLogsTab.tsx` (Create), `src/components/SpotDirectionsTab.tsx` (Create), `src/components/SpotMemosTab.tsx` (Create)
*   **Type / Scope**: React Detail Panel Decomposition & Globalization
*   **Proposed Changes**:
    *   `SpotDetailPanel.tsx`: 4개 탭 컴포넌트(`'DIRECTIONS'` 탭명 일치)로 분리. `hourly.time`·`marineIdx` 인덱싱을 `utcOffsetSeconds`로 교체하고, 해외(`enableRockEvacTimer === false`)에서는 25초 탈출 비프 타이머 비활성화. UI 내 한국 `datumZ0` 분기 제거(`TideProvider` 내부 $Z_0$ 통합). 메모 직접 `cloudDb` 호출을 `MemoRepository`로 전환하고 `'user-me'` 제거·`'익명 조사'` i18n 키 치환·`confirm()` 인앱 확인 모달 교체, 소유자 하드코딩 및 꽝 더미 기상 주입 제거. 카카오 내비/로드뷰를 `CountryManifest.navigationApps`로 대체(일본 로드뷰 버튼 숨김 확정), 우럭 폴백 제거(미상 시 `"어종 미지정"`). 인라인 공유 핸들러를 `src/utils/telemetryShareCard.ts` 호출로 교체.
    *   `ShopDetailPanel.tsx`: 직접 `cloudDb` 메모 호출 가드, 카카오 내비/로드뷰(`L64-68`)를 `CountryManifest.navigationApps`로 대체, `TAG_LABELS`(`L15-21`) i18n 전환.

##### 21. `package.json` (Modify) & `.github/workflows/ios-spike.yml` (Create)
*   **Type / Scope**: Dependencies & CI Verification Spike
*   **Proposed Changes**: `@capacitor/ios: ^8.5.3`, `@capacitor/filesystem`, `@capacitor/preferences` 추가 및 중복 `exif-js` 제거(`exifr` 단일화). `.github/workflows/ios-spike.yml`(`macos-latest`, **`workflow_dispatch` 수동 트리거 한정**)로 `TS 7 + Vite 8 + Capacitor 8.5 + maplibre-gl@6.19.0` iOS 빌드 호환성을 사전 검증합니다.

#### Phase 1 — `KR + JP` 수직 슬라이스 (Stage 1 인프라 비용 `$0` 무료 출시)

##### 22. `src/core/environment/tideProvider.ts` (Create), `src/core/environment/khoaTideProvider.ts` (Create), `src/core/environment/jmaTideProvider.ts` (Create), `src/data/jmaHarmonics.json` (Create)
*   **Type / Scope**: TypeScript Tide Providers & Static Harmonic Table
*   **Proposed Changes**: `TideProvider` 인터페이스(관측소 $Z_0$ 반영 기준면 조위 `cm` 반환) 및 `KhoaTideProvider` 분리. JMA 공개 조화상수(`PDL 1.0`, 동적 `import()` 청크, 목표 `gzip ≤ 150KB`, 스키마 `{ stationId, nameJa, nameEn, lat, lng, region, z0Cm, constituents }`)에 지역 자오선($135^\circ\text{E}$) → 그리니치(UTC) 위상($G$) 변환, 천문인자($V_0$)·18.6년 교점 주기 보정($f, u$)을 적용해 목표 정확도(천문조 기준 `RMSE < 5cm`)로 로컬 조석 곡선·만간조·5단계 `潮名`을 계산합니다.

##### 23. `src/core/geometry/waterRaycaster.ts` (Create)
*   **Type / Scope**: TypeScript Spatial Raycast Module
*   **Proposed Changes**: `computeAutoCastingArc(map, lat, lng, windDirDeg?)`를 export합니다. OpenFreeMap MapLibre 벡터 타일(`source-layer: 'water'`, `visibility: 'none'` + `querySourceFeatures`, `pond`/`swimming_pool`만 제외)에서 `zoom >= 13` 기준 자체 Ray-Casting PIP로 **24방위(`15°`)** 캐스팅 구간(`30/60/100m`) + 대칭 반경 `min(600m, loadedTileEdgeDist)` 레이캐스트를 수행합니다. 연속 수역 섹터 병합, 보조 섹터 고스트 아크, `isWindShelteredByLand`(참고 배지 전용), 3단계 폴백 결과를 반환합니다.

##### 24. `src/core/ecology/speciesRegistry.ts` (Create), `src/data/jpSpeciesDatabase.ts` (Create), `src/utils/speciesDatabase.ts` (Modify), `src/utils/speciesRigs.ts` (Modify), `src/components/SpeciesQuickModal.tsx` (Modify)
*   **Type / Scope**: Canonical-ID Ecology Registry & Japan Species Data
*   **Proposed Changes**: `speciesDatabase.ts` 기존 38종의 `scientificName`을 정규화해 Canonical ID 레지스트리와 별칭 맵(`'풀치(갈치)'`/`'갈치'` 포함)을 제공합니다. 동적 `import()` 청크 `jpSpeciesDatabase.ts`에 일본 4개 생태권역(`JP_NORTH ≥38°N`, `JP_CENTRAL 34.5~38°N`, `JP_WEST 30~34.5°N`, `JP_OKINAWA <30°N`) 대표 연안 루어 어종 **25종** 및 중립 폴백 프로필(`tempRange: { min: 10, optMin: 15, optMax: 23, max: 28 }`)을 추가하고 `speciesRigs.ts`·`SpeciesQuickModal.tsx`를 Canonical ID와 연동합니다.

##### 25. `src/utils/biteScore.ts` (Modify), `src/utils/fishingCondition.ts` (Modify), `src/utils/spotComparison.ts` (Modify), `src/utils/postMortemEngine.ts` (Modify), `src/utils/windShadowPivot.ts` (Modify), `src/components/CompactEnvHud.tsx` (Modify), `src/components/MultiSpotCompareModal.tsx` (Modify)
*   **Type / Scope**: Existing Domain Engines & Consumers
*   **Proposed Changes**:
    *   한국어 문장 반환 및 문자열 결합(`fishingCondition.ts` `grade` → `ConditionGrade`)을 구조화 Reason-Code(`TEMP_OPT`, `TEMP_OUT`, `WIND_TAIL`, `WIND_CROSS`, `WIND_HEAD`, `WAVE_HAZARD`, `TIDE_FLOW_OPT`, `NO_CAST_DIR`, `SINK_OK`, `SINK_DRIFT`)로 전환하고 소비자를 `i18n`에 연결합니다.
    *   `biteScore.ts`: 북반구/`JEJU`/`WEST` 하드코딩, 로컬 시계, `'우럭'` 폴백 제거; 좌표 권역 자동 어종 풀(`resolveSpotSpeciesPool`) + `spot.target_species` Pin 전용 분리; 최적 수온 이탈 시 `Math.pow(ratio, 1.35)` 감쇠 + 총점 74점 상한 캡 적용.
    *   `fishingCondition.ts` & `spotComparison.ts`: 로컬 시계 교정, `isWindShelteredByLand`는 풍향 차폐 참고 배지 전용(`isHazardOverride` 파고/너울 `No-Go` 원값 유지).
    *   `postMortemEngine.ts`: `utcOffsetSeconds`·Canonical ID 기반 수정, 대상어 사진 없는 꽝 출조(풍경/채비 EXIF 또는 수동 시각/GPS 폴백) 복기 지원.

##### 26. `src/utils/physicsEngine.ts` (Modify), `src/utils/tackleCalibration.ts` (Modify), `src/utils/tacklePresets.ts` (Modify)
*   **Type / Scope**: Physics Engine & 2-Layer 1-Tap Tackle
*   **Proposed Changes**:
    *   `physicsEngine.ts`: `getLineSpec(lineType: 'PE' | 'MONO' | 'FLUORO', spec)`(밀도 `970 / 1140 / 1780 kg/m³`, `号/lb→mm` 직경표) 추가, `simulateSink3D`의 고정 `RHO_PE`를 `lineSpec.densityKgM3`로 교체, `simulateCast3D`에 선택 인자 `spoolDiaMm` 추가(`T0_spool *= (46.0 / (input.spoolDiaMm ?? 46.0))` — 미전달 시 기존 출력 동일 유지, `reelSize→spoolDiaMm` 표: `1000:39, 2000:43, 2500:46, 3000:48, 4000:52, 5000:54, 6000:57, 8000:61, 10000:66, 14000:69, multiplier:34`).
    *   `tackleCalibration.ts`: `MINNOW → GRUB` 강제 치환 제거(`MINNOW` 유지), `SURF`의 `LIVE`/한국 길이 제한 해제, `250g` 상향 대상(SURF·메탈: `metalWeightGrams` `80g→250g`, `SURF.maxWeightG`/`surf-40` `150g→250g`, `safeWeight`/`sinkingWeightG` `160g·200g→250g`)과 유지 대상(`castingBallWeightGrams` `40g` 유지)을 구분 반영, `calculateAerodynamicCastingDrift`에 사용자 로드 스펙 전달.
    *   `tacklePresets.ts`: 기존 `exfish_tackle_presets_v1`(18개 키)에서 Layer 1 `ComboPreset`(최대 8개, 국가별 기본 3개: Light/Medium/Heavy) + Layer 2 `TerminalRigQuickPick`(공통 3종 + 국가 활성 특수 채비, 일본 `00·B·3B` 환산표: `00:0g, B:0.55g, 2B:0.75g, 3B:0.95g, 5B:1.85g, 1号:3.75g`)로 하위 호환 마이그레이션.

##### 27. `src/data/jpReferenceSpots.json` (Create)
*   **Type / Scope**: Curated Public Landmark Seed Data
*   **Proposed Changes**: 동적 `import()` 청크로 일본 4개 생태권역의 공공 항만·방파제·피어 랜드마크 **25개**(각 권역 6~7개, 낚시 허용 공공 시설 기준 선정, `is_reference: true`, `station_id` 명시 바인딩, 사전 검증 `casting_start_deg`/`casting_end_deg`, `official_source_url`)를 번들링합니다.

##### 28. `src/i18n/index.ts` (Create), `src/i18n/ko.ts` (Create), `src/i18n/ja.ts` (Create), `src/i18n/en.ts` (Create), `src/utils/unitFormatter.ts` (Create)
*   **Type / Scope**: Lightweight Type-Safe i18n & Unit Formatter
*   **Proposed Changes**: `t(key, params?, locale?)` 및 `useI18n()` 훅을 제공하고, Reason-Code·`weatherApi.ts` 5개 출력 함수·UI 라벨을 `ko / ja / en` 평문으로 번역(`꽝 / ボウズ / Blank`; 공학 기호 및 영문 `"Lee Shore"` 금지 → `"Wind-Shelter / Tailwind"`). 단위 변환(`g/oz/号`, `m/ft`, `°C/°F`, `m/s·knot·kmh·mph·cms` 소수 1자리)을 단일 포맷터로 통합합니다.

##### 29. `src/components/CountryOnboardingModal.tsx` (Create), `src/components/ConfigModal.tsx` (Create), `src/components/DepthCalibratorModal.tsx` (Create), `src/components/LoginModal.tsx` (Modify)
*   **Type / Scope**: React UI Modals
*   **Proposed Changes**:
    *   `CountryOnboardingModal.tsx`: 신규 설치 시 국가 선택(`KR/JP` 활성, 타 국가는 출시 예정 안내), 저장 모드(`Local-Only` 기본, 일반 Safari 탭 7일 ITP 한계 고지) 노출.
    *   `ConfigModal.tsx`: `LoginModal.tsx` 기존 설정 UI 이관 통합. 국가/언어/단위, **전 국가 공통 `Basic / Expert` 전환**, 저장소 모드 + `.exfish` 백업/복원, 지도 선택(해외 `OSM` 잠금), NFR 기준 제공처별 출처/크레딧 영역 제공.
    *   `DepthCalibratorModal.tsx`: `Countdown Depth Calibrator` 2탭 UX(`[착수 탭]` → `[라인 슬랙 착저 탭]` + 1탭 초기화)로 `solveDepthFromFallTime` 중앙값 결과를 포인트별 `depth_calibration`에 저장.

##### 30. `src/components/SpotFormModal.tsx` (Modify), `src/components/CatchLogModal.tsx` (Modify), `src/components/UnifiedMapOverlay.tsx` (Modify), `src/components/SpotDashboardTab.tsx` (Modify), `src/components/BiteScoreHelpModal.tsx` (Modify), `src/components/SpotListModal.tsx` (Modify), `src/App.tsx` (Phase 1 Wiring)
*   **Type / Scope**: React UI Components & Phase 1 Modal Wiring
*   **Proposed Changes**:
    *   `SpotFormModal.tsx`: `is_public` 기본값 `false`, `target_species`를 `"주요 확인 어종 (선택 · 상단 Pin 전용)"` 칩 UI로 전환, 자동 감지된 권역/수역 방향 표시.
    *   `CatchLogModal.tsx`: `is_public: false` 명시, 한국어 초기값 i18n 전환, 날짜 현지 오프셋 교정, `Hit` / `꽝(ボウズ/Blank)` `1:1` 분할 버튼(`≥ 48px`) + 2계층 채비 칩 + 대상어 사진 없을 때 풍경/채비 EXIF·수동 시각 복기 지원.
    *   `UnifiedMapOverlay.tsx` & `SpotDashboardTab.tsx`: 한국어 레이블 i18n 전환, 로컬 시계 및 해외 `datumZ0` 분기 제거. 임의 해안선 1탭 `Quick Pin`, `Auto Casting Arc` 고스트 아크 + **`Flip Side / 反対側` 칩** + 드래그 핸들, `Basic` 모드에서도 `Auto Casting Arc`·바닥 도달/부유 표시 유지, `Expert` 모드에서 전체 RK4 슬라이더 개방.
    *   `SpotListModal.tsx`: 활성 국가 필터 + `50km` 반경 상위 `15`개 조회 캡 적용.
    *   `BiteScoreHelpModal.tsx`: 권역 자동 어종 풀, 74점 상한 캡, `Countdown Depth Calibrator` 보정 규칙 동기화.
    *   `App.tsx`: Phase 1 신규 모달(`CountryOnboardingModal`, `ConfigModal`, `DepthCalibratorModal`) 및 `waterRaycaster` 연결.

##### 31. `src/utils/telemetryShareCard.ts` (Create)
*   **Type / Scope**: GPS-Masked Telemetry Share Card Renderer & Share Adapter
*   **Proposed Changes**: 기존 `SpotDetailPanel.tsx` 인라인 공유 핸들러(`buildDashboardCardFile`, Canvas 2D `720×420` PNG)를 추출·확장합니다. 비공개 포인트(`!spot.is_public`)에서는 GPS 마스킹 기본 활성화: `spot.name`·위경도·`?spot=` 딥링크·`dialogTitle` 내 포인트명 제거, 파일명 난수화(`exfish-card-${crypto.randomUUID()}.png`), 선택적 `권역명 숨김` 토글 제공(`KR` 공개 스팟은 기존 `?spot=` 딥링크 유지). 현지화된(`ko/ja/en`, CJK 시스템 폰트 스택) 평문과 앱 워터마크를 렌더링하며, 웹은 `navigator.share({ files })`(미지원 데스크톱 PNG 다운로드 폴백), 네이티브는 `@capacitor/filesystem`(`Directory.Cache` 임시 PNG 생성 및 공유 후 삭제) + `Share.share({ files })`로 OS 공유 시트를 호출합니다.

##### 32. `public/manifest.json` (Modify) & `index.html` (Modify)
*   **Type / Scope**: PWA Configuration & Document Entry
*   **Proposed Changes**: 기존 `index.html`이 참조하는 `public/manifest.json`의 아이콘 규격(`192x192`, `512x512`, `maskable`)·`name`/`short_name`/`theme_color`를 일본 iOS `Vercel PWA` 3주 선검증에 맞게 갱신하고, `index.html`에 다국어 메타/타이틀 및 일본어 시스템 폰트 폴백을 추가합니다.

#### Target Test Files (Create / Modify)
*   **Modify (계약 갱신 7개)**: `src/utils/weatherApi.test.ts`, `src/utils/osmBilingualStyle.test.ts`, `src/utils/fishingCondition.test.ts`, `src/utils/postMortemEngine.test.ts`, `src/utils/tideEngine.test.ts`, `src/utils/tackleCalibration.test.ts`, `src/utils/biteScore.test.ts`
*   **Create (신규 8개)**: `src/core/config/countryManifest.test.ts`, `src/core/storage/localPrivateStore.test.ts`, `src/core/environment/jmaTideProvider.test.ts`, `src/core/geometry/waterRaycaster.test.ts`, `src/utils/depthCalibrator.test.ts`, `api/openmeteo-proxy.test.ts`, `src/utils/physicsEngine.test.ts`, `src/utils/telemetryShareCard.test.ts`

### Verification Plan

*   **Compilation / Build**:
    *   `npm run build` (`package.json:9`: `tsc -b && vite build`, 타입 오류 0건; `dist/assets/` 내 `KakaoBaseMap`/`VWorldBaseMap`/일본 데이터 팩 별도 청크 분리 확인)
*   **Unit Tests (`node ./node_modules/vitest/vitest.mjs run`)**:
    *   기존 19개 테스트 파일(99개 테스트) 통과(`physicsEngine.ts` 미전달 `spoolDiaMm` `===` 출력 유지; 위 7개 기존 테스트 단언 갱신 포함).
    *   신규 8개 테스트 통과:
        *   `countryManifest.test.ts`: `AppConfigV2` + `resolveRegionByCoord`(`isOverseasCoordinate`, 하카타·규슈·대마도 `'JP'` 판정 확인), `KR` 기존 키 마이그레이션(로그인 토큰 유무 분기), 해외 `OSM` 강제, `enableRockEvacTimer` KR 한정.
        *   `localPrivateStore.test.ts`: `Local-Only` 모드 저장소 어댑터 발 `fetch` 0콜 보장, 직렬 쓰기 큐 동시성·원자적 쓰기/복구, 기존 `KR` 미로그인 데이터 이관, tombstone, `.exfish` 백업/병합, `cloudDb` 미로그인 쓰기 차단(`auth_required`).
        *   `jmaTideProvider.test.ts`: JMA 60분조(`V0`, `f, u`, 관측소별 `z0Cm`) 천문조 결과 vs 공식 JMA 2026 4개 항만(도쿄·오사카·하카타·오타루, `RMSE < 5cm`, 만·간조 시각 오차 `5분 미만`), 5단계 `潮名`, `updateTideCursor` 현지 자정 경과.
        *   `waterRaycaster.test.ts`: 직선 해안/L자 방파제(`Flip Side`)/전방향 피어/풍상 육지 `風裏`(파고 `No-Go` 미하향 확인)/대칭 반경/래스터·저줌 폴백 3단계.
        *   `depthCalibrator.test.ts`: `simulateSink3D` → `solveDepthFromFallTime` 왕복 검증, 물리 유효 가드(`1.5s..90s`, `reached === false`), `12~20m` 급심 방파제 수용, `sampleCount >= 2` 이상치 거부, 상대 조위차 $D(t)$ 검증.
        *   `weatherApi.test.ts` & `api/openmeteo-proxy.test.ts`: `weatherApi.ts` 5개 URL `timezone=auto`·`utc_offset_seconds`(`±14h`/DST)·`forecastDays`·`0.02°` 스냅·한국어 5개 함수 다국어화·`429/5xx` 회로차단기·`catchSync` 해외 가드, 프록시 `Origin 403 / 파라미터 400`·기존 SWR 헤더 유지.
        *   `biteScore.test.ts` & `postMortemEngine.test.ts`: 비최적 수온 74점 캡, 일본 4권역 어종 풀 & `target_species` Pin 전용, Reason-Code 출력(`우럭` 폴백 0건), 대상어 사진 없는 꽝 복기.
        *   `physicsEngine.test.ts`: `MONO`/`FLUORO` 밀도 및 `spoolDiaMm` 반영 검증.
        *   `telemetryShareCard.test.ts` (순수 페이로드 빌더 Node 단위 테스트): 비공개 스팟 마스킹 시 출력 텍스트·파일명·다이얼로그 제목에 `spot.name`, `spot.id`, 위경도, `?spot=`, `U_crit`/`shear`/`Lee Shore` 0건 검증.
*   **Static Analysis & Linting**:
    *   `npm run lint` (`oxlint`) 통과.
    *   정적 검색(PowerShell 5.1 재귀 안전): `Get-ChildItem -Path src,api -Recurse -File -Exclude *.test.ts | Select-String -Pattern "Lee Shore|Asia%2FSeoul|88800"` 결과 0건 및 Presentational JSX(`src/components/*.tsx`) 내 직접 국가 분기(`=== 'KR'`/`=== 'JP'`) 0건 확인.
*   **E2E / Integration Verification**:
    *   **Playwright WebKit (권장 E2E, `playwright` 별도 설치 시)**: iPhone 15/16 뷰포트·Safe Area·터치·세션 재시작 후 IndexedDB 유지·`Quick Pin`·`Auto Casting Arc` 스모크 테스트(실제 iOS 7일 ITP는 실기기 수동 QA 체크리스트로 분리).
    *   **`ego-browser` (필수 출시 게이트)**: 신규 설치(`JP`) → `OSM`/GSI 위성(출처 표기 포함), `ja` 이중언어, `Basic ↔ Expert`, `Flip Side`, `DepthCalibratorModal`, NFR 기준 출처 표기, `Pro`/결제/`Founder` 예고 UI 0건 확인; 기존 `KR` 키 유지 상태에서 회귀 없음 확인.
    *   **Network Inspection (DevTools Network, 필수)**: `Local-Only` 모드에서 스팟·`Sweet Spot`·꽝 로그·메모 저장 시 `supabase.co` 및 `/api/my-private-data` 요청 **0건** 확인.
    *   **Phase 0 iOS 컴파일 스파이크 (수동 트리거)**: `.github/workflows/ios-spike.yml`(`macos-latest`, `workflow_dispatch`)에서 `Capacitor 8.5` + `@capacitor/ios` + `@capacitor/filesystem` + `@capacitor/preferences` + `maplibre-gl@6.19.0` 빌드 통과 확인.
