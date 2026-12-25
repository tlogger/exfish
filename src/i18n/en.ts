import type { I18nKey } from './ko';

export const en: Record<I18nKey, string> = {
  // Common
  'common.close': 'Close',
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.reset': 'Reset',
  'common.confirm': 'Confirm',
  'common.anonymousAngler': 'Anonymous Angler',
  'common.speciesUnspecified': 'Unspecified Species',
  'common.loadingMap': 'Loading map engine...',

  // Condition Grades
  'grade.GO': 'Go',
  'grade.CAUTION': 'Caution',
  'grade.NO_GO': 'No-Go',

  // Reason Codes
  'reason.TEMP_OPT': 'Optimal water temp ({temp})',
  'reason.TEMP_OUT': 'Outside optimal temp ({temp})',
  'reason.WIND_TAIL': 'Wind-Shelter / Tailwind ({wind})',
  'reason.WIND_CROSS': 'Crosswind ({wind})',
  'reason.WIND_HEAD': 'Headwind caution ({wind})',
  'reason.WAVE_HAZARD': 'High wave / swell hazard ({wave})',
  'reason.TIDE_FLOW_OPT': 'Favorable tidal flow',
  'reason.NO_CAST_DIR': 'Casting direction not set',
  'reason.SINK_OK': 'Reaches bottom ({sec}s)',
  'reason.SINK_DRIFT': 'Strong drift · hard to hold bottom',

  // Catch Log Hit / Blank
  'catch.hit': 'Hit (Caught)',
  'catch.blank': 'Blank (No Bite)',

  // Auto Casting Arc
  'arc.flipSide': 'Flip Side',
  'arc.windShelterBadge': 'Wind-Shelter (Ref)',

  // Onboarding
  'onboarding.title': 'Welcome to ExFish',
  'onboarding.subtitle': 'Choose your home region and data storage mode.',
  'onboarding.regionLabel': 'Home Region',
  'onboarding.regionKr': 'South Korea (KR)',
  'onboarding.regionJp': 'Japan (JP)',
  'onboarding.comingSoon': 'US, AU, UK & NO coming in future updates',
  'onboarding.storageLabel': 'Data Storage',
  'onboarding.storageLocal': 'Local-Only (Default)',
  'onboarding.storageLocalDesc': 'Keep your spots and logs strictly on this device with zero cloud uploads.',
  'onboarding.storageCloud': 'Cloud Sync (Optional)',
  'onboarding.storageCloudDesc': 'Sign in to privately sync across devices.',
  'onboarding.itpNotice': 'Browser storage (especially iOS Safari tabs) may be cleared after 7 days of inactivity. Periodic .exfish backups in Settings are recommended.',
  'onboarding.start': 'Get Started',

  // Config Modal
  'config.title': 'Settings',
  'config.region': 'Region',
  'config.language': 'Language',
  'config.uiMode': 'Information Density',
  'config.uiModeBasic': 'Basic (Summary)',
  'config.uiModeExpert': 'Expert (Full Physics & Sliders)',
  'config.mapProvider': 'Map Provider',
  'config.mapLockedOsm': 'OpenStreetMap / GSI aerial imagery is used outside Korea.',
  'config.units': 'Units',
  'config.storage': 'Storage & Backup',
  'config.exportBackup': 'Export .exfish Backup',
  'config.importBackup': 'Import .exfish Backup',
  'config.backupDone': 'Backup file exported.',
  'config.importDone': 'Restored: {spots} spots, {logs} logs',
  'config.credits': 'Data Attribution & Licenses',
  'config.creditsBody': 'Weather/Marine: Open-Meteo (CC BY 4.0) · Japan Map/Tide: GSI & JMA (PDL 1.0) · Korea: KHOA & KMA',

  // Depth Calibrator Modal
  'calibrator.title': 'Countdown Depth Calibrator',
  'calibrator.subtitle': 'Tap on splashdown, then tap again when the line goes slack on the bottom.',
  'calibrator.tapSplash': '1. Tap on Splashdown',
  'calibrator.tapBottom': '2. Tap on Bottom (Line Slack)',
  'calibrator.elapsed': 'Elapsed: {sec}s',
  'calibrator.currentCalib': 'Calibrated depth: {depth} ({count} samples · ±1–1.5m est.)',
  'calibrator.noCalib': 'No field depth calibration yet.',
  'calibrator.rejected': 'Sample rejected (outside 1.5–90s valid range or ±40% median guard).',
  'calibrator.saved': 'Saved calibrated depth: {depth}',
  'calibrator.resetCalib': 'Reset Calibration',

  // Share Card
  'share.privateLocation': 'Private Coastal Spot',
  'share.watermark': 'ExFish · Precision Saltwater Conditions',

  // App Header & Navigation
  'nav.searchPlaceholder': 'Search spots, ports, or areas...',
  'nav.settings': 'Settings',
  'nav.login': 'Sign In',
  'nav.account': 'Account',
  'nav.genre': 'Style',
  'nav.genreAll': 'All',
  'nav.genreLure': 'Lure',
  'nav.genreSurf': 'Surf',
  'nav.genreFloat': 'Float',
  'nav.genreFav': 'Saved',
  'nav.spotList': 'Spot List',
  'nav.tackle': 'Tackle',
  'nav.mapRoadmap': 'Standard Map',
  'nav.mapSatellite': 'Satellite',
  'nav.mapDark': 'Dark Mode',

  // Detail Panel Tabs
  'tab.home': 'Home',
  'tab.weatherTide': 'Weather & Tide',
  'tab.speciesLogs': 'Species & Logs',
  'tab.info': 'Info',
  'tab.memos': 'Memos',

  // Dashboard & Basic/Expert
  'dash.env': 'Env',
  'dash.bite': 'Bite',
  'dash.now': 'Now',
  'dash.backToNow': 'Back to Now',
  'dash.calibrateDepth': 'Countdown Depth Calibrator',
  'dash.radarWind': 'Wind & Cast',
  'dash.radarWave': 'Wave & Swell',
  'dash.radarCurrent': 'Current',
  'dash.radarWeather': 'Weather',
  'dash.radarTemp': 'Water Temp',
  'dash.radarTide': 'Tide & Time',
  'dash.basicHint': 'Basic Mode · Switch to Expert in Settings for full radar & sliders',

  // 2-Layer Tackle Popover
  'tackle.title': 'Cast Range & 1-Tap Rig',
  'tackle.comboLayer': 'Layer 1 · My Combos (Rod + Reel + Line)',
  'tackle.saveCombo': 'Save Current Combo',
  'tackle.lineMaterial': 'Line Material',
  'tackle.reelSize': 'Reel Size',
  'tackle.cast': 'Cast',
  'tackle.depth': 'Depth',
  'tackle.current': 'Flow',
  'tackle.splash': 'Flight',
  'tackle.bottom': 'Bottom',
  'tackle.sinkRate': 'Sink',
  'tackle.drift': 'Drift',
  'tackle.expertControls': 'Expert Fine-Tuning',

  // Config Units
  'unit.wind': 'Wind Unit',
  'unit.current': 'Current Unit',
  'unit.weight': 'Weight Unit',
  'unit.depth': 'Depth Unit',
  'unit.temp': 'Temp Unit',
  'config.openFromAccount': 'Region, language, Basic/Expert mode, units, and backups are managed in Settings.',
  'config.openButton': 'Open Settings',
};
