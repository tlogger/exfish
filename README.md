# 🎣 ExFish - 글로벌 바다낚시 & 물리 기반 비거리/물때 인텔리전스 플랫폼

> **슬로건**: *"ex-gf, ex-wife, and ex-fish. 떠나버린 물고기를 기리며..."*  
> **현재 버전**: `2.00.00-20261230` (`versionCode 27`)  
> **라이브 서비스**: [https://exfish.vercel.app](https://exfish.vercel.app)

ExFish는 한국(KR)·일본(JP)을 비롯한 글로벌 연안 앵글러를 위해 **4대 지도 엔진**, **3D RK4 비거리/침강 물리 엔진**, **국가별 조석·기상 라우터**, **어종 생태 기반 입질 지수**, **'꽝(Skunk)' 과학적 복기 기록**을 제공하는 반응형 웹·Android(Capacitor 8) 하이브리드 플랫폼입니다.

---

## 🌟 주요 기능 요약

- **4대 통합 지도 엔진 & 디지털 슈퍼 줌**: Kakao / VWorld(KR) · Google · OSM(MapLibre) 전환, 주간/위성/야간 다크 모드, `2x`/`3x` 디지털 줌, 마커 클러스터링, Windy 스타일 바람 오버레이(`+24h` 슬라이더), 단일 MVT 타일 기반 바다 방향 자동 캐스팅 아크.
- **3D RK4 비거리 & 침강 물리 엔진**: 공기/해수 밀도, 맞바람/횡풍 라인 배부름, 에기 활공 양력, 임계유속(`uCrit`), 1-Tap 채비 프리셋 콤보(최대 8개), 카운트다운 수심 보정(Expert).
- **국가별 조석·해양 기상 라우터**: 한국(KHOA 53개 관측소·SWTC·7/8물제), 일본(JMA 42개 항구 프록시·5단계 `潮回り`), 해외/글로벌(Open-Meteo `0.02°` 스냅 프록시 + 서킷 브레이커).
- **글로벌 다국어 & UI 모드 분리**: `KR / JP` 멀티리전 + `ko / ja / en` 3개 언어 + SI 단위 경계(`siBoundary.ts`), **Easy / Expert** 정보 밀도 모드, **Local (Private) / Cloud (Share)** 저장소 모드.
- **조과 · '꽝' 사후 복기 & 안전 경보**: 다채비 세션 기록, EXIF/XMP GPS 자동 추출, '꽝' 물리 복기, 지형별 조건부 고립 경보(KR).

자세한 문서:
- **사용자 기능 안내**: [docs/FEATURES_USER.md](./docs/FEATURES_USER.md)
- **개발자 기능/모듈 명세**: [docs/FEATURES_DEV.md](./docs/FEATURES_DEV.md)
- **세부 설계 사양서**: [DESIGN_SPEC.md](./DESIGN_SPEC.md)
- **변경 이력**: [CHANGELOG.md](./CHANGELOG.md)

---

## 🚀 개발 및 버전 관리

```bash
# 의존성 설치
npm install

# 로컬 개발 서버 실행
npm run dev

# 버전 자동 동기화 및 검증 (package.json 기준 -> src/version.ts, android/app/build.gradle, version.properties)
npm run version:sync
npm run version:check
npm run version:bump         # patch +1 & versionCode +1
npm run version:bump:minor   # minor +1 & versionCode +1
npm run version:bump:major   # major +1 & versionCode +1

# 단위 테스트 / 타입 체크 / 빌드 / 린트
npm test
npm run build                # prebuild 훅으로 version:sync 자동 실행
npm run lint

# Vercel 프로덕션 자동 배포 (GitHub origin/main 연동)
git push origin main
```

- **버전 단일 진실 공급원(SSOT)**: `package.json`의 `"version"` 필드를 기준으로 `scripts/sync-version.mjs`가 `src/version.ts`, `android/app/build.gradle`, `android/app/version.properties`를 자동 동기화합니다.
- **수동 배포**: `npx vercel link` 연결 후 `npm run deploy` (`npx vercel --prod --yes`).
- **Android 빌드**: `npm run cap:sync` (`version:sync` 자동 포함), `npm run build:apk`, `npm run build:release`.
