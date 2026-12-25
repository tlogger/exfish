export const ko = {
  // Common
  'common.close': '닫기',
  'common.save': '저장',
  'common.cancel': '취소',
  'common.reset': '초기화',
  'common.confirm': '확인',
  'common.anonymousAngler': '익명 조사',
  'common.speciesUnspecified': '어종 미지정',
  'common.loadingMap': '지도 엔진 로딩 중...',

  // Condition Grades
  'grade.GO': '출조 추천',
  'grade.CAUTION': '주의 출조',
  'grade.NO_GO': '출조 비권장',

  // Reason Codes (Plain language, no engineering jargon)
  'reason.TEMP_OPT': '활성 수온대 ({temp})',
  'reason.TEMP_OUT': '비활성 수온대 ({temp})',
  'reason.WIND_TAIL': '등바람 · 바람 차폐 양호 ({wind})',
  'reason.WIND_CROSS': '측풍 영향 ({wind})',
  'reason.WIND_HEAD': '맞바람 주의 ({wind})',
  'reason.WAVE_HAZARD': '높은 파도/너울 주의 ({wave})',
  'reason.TIDE_FLOW_OPT': '적정 조류 흐름',
  'reason.NO_CAST_DIR': '캐스팅 방향 미설정',
  'reason.SINK_OK': '바닥 안착 가능 ({sec}초)',
  'reason.SINK_DRIFT': '조류 강함 · 바닥 안착 어려움',

  // Catch Log Hit / Blank
  'catch.hit': '조과 있음 (Hit)',
  'catch.blank': '꽝 (입질 없음)',

  // Auto Casting Arc
  'arc.flipSide': '반대편',
  'arc.windShelterBadge': '바람 차폐 (참고)',

  // Onboarding
  'onboarding.title': 'ExFish 시작하기',
  'onboarding.subtitle': '출조할 국가와 데이터 저장 방식을 선택해 주세요.',
  'onboarding.regionLabel': '기본 출조 국가',
  'onboarding.regionKr': '대한민국 (KR)',
  'onboarding.regionJp': '일본 (JP)',
  'onboarding.comingSoon': '미국 · 호주 · 영국 · 노르웨이 순차 지원 예정',
  'onboarding.storageLabel': '데이터 저장 방식',
  'onboarding.storageLocal': '내 기기 전용 (Local-Only · 기본)',
  'onboarding.storageLocalDesc': '나만의 포인트와 조과를 외부 서버에 올리지 않고 기기에만 안전하게 보관합니다.',
  'onboarding.storageCloud': '클라우드 동기화 (선택)',
  'onboarding.storageCloudDesc': '로그인 후 기기 간 비공개 동기화를 사용합니다.',
  'onboarding.itpNotice': '웹 브라우저(특히 iOS Safari 일반 탭)는 7일 이상 미방문 시 로컬 저장소가 정리될 수 있습니다. 설정에서 .exfish 파일로 주기적 백업을 권장합니다.',
  'onboarding.start': '시작하기',

  // Config Modal
  'config.title': '환경 설정',
  'config.region': '국가 / 지역',
  'config.language': '표시 언어',
  'config.uiMode': '정보 밀도 모드',
  'config.uiModeBasic': 'Basic (핵심 요약)',
  'config.uiModeExpert': 'Expert (정밀 물리 · 슬라이더)',
  'config.mapProvider': '지도 엔진',
  'config.mapLockedOsm': '해외 지역은 OpenStreetMap / GSI 위성 지도가 자동 적용됩니다.',
  'config.units': '표시 단위',
  'config.storage': '데이터 저장 및 백업',
  'config.exportBackup': '.exfish 백업 내보내기',
  'config.importBackup': '.exfish 백업 가져오기',
  'config.backupDone': '백업 파일을 저장했습니다.',
  'config.importDone': '복원 완료: 포인트 {spots}건, 조과 {logs}건',
  'config.credits': '데이터 출처 및 라이선스',
  'config.creditsBody': '기상·해양: Open-Meteo (CC BY 4.0) · 한국 해양: KHOA/기상청 (공공누리) · 일본 지도/조석: 국토지리원(GSI)·기상청(JMA) (PDL 1.0)',

  // Depth Calibrator Modal
  'calibrator.title': '카운트다운 수심 보정',
  'calibrator.subtitle': '채비가 수면에 닿는 순간과 바닥에 닿아 줄이 느슨해지는 순간을 탭하세요.',
  'calibrator.tapSplash': '1. 착수 탭 (시작)',
  'calibrator.tapBottom': '2. 착저 탭 (라인 슬랙)',
  'calibrator.elapsed': '경과 시간: {sec}초',
  'calibrator.currentCalib': '현재 보정 수심: {depth} (표본 {count}회 · 추정 오차 ±1~1.5m)',
  'calibrator.noCalib': '아직 현장 보정 기록이 없습니다.',
  'calibrator.rejected': '측정값이 유효 범위(1.5~90초) 또는 기존 중앙값(±40%)을 벗어나 제외되었습니다.',
  'calibrator.saved': '수심 {depth} 보정값이 저장되었습니다.',
  'calibrator.resetCalib': '보정값 초기화',

  // Share Card
  'share.privateLocation': '비공개 연안 포인트',
  'share.watermark': 'ExFish · 정밀 바다낚시 컨디션',

  // App Header & Navigation
  'nav.searchPlaceholder': '포인트·항구·지역 검색...',
  'nav.settings': '환경 설정',
  'nav.login': '로그인',
  'nav.account': '계정 정보',
  'nav.genre': '장르',
  'nav.genreAll': '전체',
  'nav.genreLure': '루어',
  'nav.genreSurf': '원투',
  'nav.genreFloat': '찌',
  'nav.genreFav': '찜',
  'nav.spotList': '포인트 목록',
  'nav.tackle': '채비',
  'nav.mapRoadmap': '일반 지도',
  'nav.mapSatellite': '위성 지도',
  'nav.mapDark': '다크 모드',

  // Detail Panel Tabs
  'tab.home': '홈',
  'tab.weatherTide': '기상·물때',
  'tab.speciesLogs': '어종·조과',
  'tab.info': '정보',
  'tab.memos': '메모',

  // Dashboard & Basic/Expert
  'dash.env': '환경',
  'dash.bite': '입질',
  'dash.now': '현재',
  'dash.backToNow': '현재 시각으로',
  'dash.calibrateDepth': '카운트다운 수심 보정',
  'dash.radarWind': '바람·캐스팅',
  'dash.radarWave': '파고·너울',
  'dash.radarCurrent': '조류 안정',
  'dash.radarWeather': '기상 쾌적',
  'dash.radarTemp': '활성 수온',
  'dash.radarTide': '물때·시간',
  'dash.basicHint': 'Basic 모드 · 상세 레이더는 설정 → Expert에서 전환',

  // 2-Layer Tackle Popover
  'tackle.title': '채비 비거리 · 1-Tap 콤보',
  'tackle.comboLayer': '1단계 · 내 콤보 (낚싯대 + 릴 + 라인)',
  'tackle.saveCombo': '현재 콤보 저장',
  'tackle.lineMaterial': '라인 재질',
  'tackle.reelSize': '릴 번수',
  'tackle.cast': '비거리',
  'tackle.depth': '수심',
  'tackle.current': '유속',
  'tackle.splash': '착수',
  'tackle.bottom': '안착',
  'tackle.sinkRate': '하강',
  'tackle.drift': '흘림',
  'tackle.expertControls': 'Expert 상세 튜닝',

  // Config Units
  'unit.wind': '풍속 단위',
  'unit.current': '조류 단위',
  'unit.weight': '무게 단위',
  'unit.depth': '수심 단위',
  'unit.temp': '수온 단위',
  'config.openFromAccount': '국가 · 언어 · Basic/Expert · 단위 · 백업은 글로벌 환경 설정에서 관리합니다.',
  'config.openButton': '글로벌 환경 설정 열기',
} as const;

export type I18nKey = keyof typeof ko;
