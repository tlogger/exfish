import type { I18nKey } from './ko';

export const ja: Record<I18nKey, string> = {
  // Common
  'common.close': '閉じる',
  'common.save': '保存',
  'common.cancel': 'キャンセル',
  'common.reset': 'リセット',
  'common.confirm': '確認',
  'common.anonymousAngler': '匿名アングラー',
  'common.speciesUnspecified': '魚種未指定',
  'common.loadingMap': '地図エンジンを読み込み中...',

  // Condition Grades
  'grade.GO': '釣行おすすめ',
  'grade.CAUTION': '注意して釣行',
  'grade.NO_GO': '釣行非推奨',

  // Reason Codes
  'reason.TEMP_OPT': '適水温帯 ({temp})',
  'reason.TEMP_OUT': '適水温外 ({temp})',
  'reason.WIND_TAIL': '追い風・風裏良好 ({wind})',
  'reason.WIND_CROSS': '横風の影響 ({wind})',
  'reason.WIND_HEAD': '向かい風注意 ({wind})',
  'reason.WAVE_HAZARD': '高波・うねり注意 ({wave})',
  'reason.TIDE_FLOW_OPT': '良好な潮流',
  'reason.NO_CAST_DIR': 'キャスト方向未設定',
  'reason.SINK_OK': '着底可能 ({sec}秒)',
  'reason.SINK_DRIFT': '潮流強め・底取り困難',

  // Catch Log Hit / Blank
  'catch.hit': '釣果あり (Hit)',
  'catch.blank': 'ボウズ (釣果なし)',

  // Auto Casting Arc
  'arc.flipSide': '反対側',
  'arc.windShelterBadge': '風裏 (参考)',

  // Onboarding
  'onboarding.title': 'ExFish をはじめる',
  'onboarding.subtitle': '釣行エリアとデータ保存方式を選択してください。',
  'onboarding.regionLabel': 'メイン釣行エリア',
  'onboarding.regionKr': '韓国 (KR)',
  'onboarding.regionJp': '日本 (JP)',
  'onboarding.comingSoon': '米国・豪州・英国・ノルウェー 順次対応予定',
  'onboarding.storageLabel': 'データ保存方式',
  'onboarding.storageLocal': '端末内のみ保存 (Local-Only・標準)',
  'onboarding.storageLocalDesc': 'マイポイントや釣果を外部サーバーへ送信せず、端末内だけで安全に管理します。',
  'onboarding.storageCloud': 'クラウド同期 (任意)',
  'onboarding.storageCloudDesc': 'ログインして端末間で非公開同期を行います。',
  'onboarding.itpNotice': 'ブラウザ(特にiOS Safari通常タブ)は7日間未訪問でローカル保存が消去される場合があります。設定画面から .exfish バックアップをおすすめします。',
  'onboarding.start': 'はじめる',

  // Config Modal
  'config.title': '設定',
  'config.region': '国・エリア',
  'config.language': '表示言語',
  'config.uiMode': '情報密度モード',
  'config.uiModeBasic': 'Basic (シンプル判定)',
  'config.uiModeExpert': 'Expert (詳細物理・スライダー)',
  'config.mapProvider': '地図エンジン',
  'config.mapLockedOsm': '日本エリアでは OpenStreetMap / 国土地理院航空写真が使用されます。',
  'config.units': '表示単位',
  'config.storage': 'データ保存・バックアップ',
  'config.exportBackup': '.exfish バックアップ出力',
  'config.importBackup': '.exfish バックアップ読込',
  'config.backupDone': 'バックアップファイルを保存しました。',
  'config.importDone': '復元完了: ポイント {spots}件、釣果 {logs}件',
  'config.credits': 'データ出典・ライセンス',
  'config.creditsBody': '気象・海象: Open-Meteo (CC BY 4.0) / 地図・潮位: © 国土地理院 (地理院タイル)・気象庁 (PDL 1.0) / 韓国海域: KHOA・KMA',

  // Depth Calibrator Modal
  'calibrator.title': 'カウントダウン水深補正',
  'calibrator.subtitle': '着水した瞬間と、着底してラインが緩んだ瞬間をタップしてください。',
  'calibrator.tapSplash': '1. 着水タップ (開始)',
  'calibrator.tapBottom': '2. 着底タップ (ラインスラック)',
  'calibrator.elapsed': '経過時間: {sec}秒',
  'calibrator.currentCalib': '現在の補正水深: {depth} (標本 {count}回・推定誤差 ±1〜1.5m)',
  'calibrator.noCalib': 'まだ現場水深の補正履歴がありません。',
  'calibrator.rejected': '計測値が有効範囲(1.5〜90秒)または中央値(±40%)を超えたため除外しました。',
  'calibrator.saved': '水深 {depth} を保存しました。',
  'calibrator.resetCalib': '補正をリセット',

  // Share Card
  'share.privateLocation': '非公開沿岸ポイント',
  'share.watermark': 'ExFish · 沿岸ルアーコンディション',

  // App Header & Navigation
  'nav.searchPlaceholder': 'ポイント・港・エリアを検索...',
  'nav.settings': '設定',
  'nav.login': 'ログイン',
  'nav.account': 'アカウント',
  'nav.genre': '釣法',
  'nav.genreAll': 'すべて',
  'nav.genreLure': 'ルアー',
  'nav.genreSurf': '投げ釣り',
  'nav.genreFloat': 'フカセ・ウキ',
  'nav.genreFav': 'お気に入り',
  'nav.spotList': 'ポイント一覧',
  'nav.tackle': 'タックル',
  'nav.mapRoadmap': '標準地図',
  'nav.mapSatellite': '航空写真 (GSI)',
  'nav.mapDark': 'ダークモード',

  // Detail Panel Tabs
  'tab.home': 'ホーム',
  'tab.weatherTide': '気象・潮汐',
  'tab.speciesLogs': '魚種・釣果',
  'tab.info': '情報',
  'tab.memos': 'メモ',

  // Dashboard & Basic/Expert
  'dash.env': '環境',
  'dash.bite': '活性',
  'dash.now': '現在',
  'dash.backToNow': '現在時刻へ',
  'dash.calibrateDepth': 'カウントダウン水深補正',
  'dash.radarWind': '風・キャスト',
  'dash.radarWave': '波・うねり',
  'dash.radarCurrent': '潮流安定',
  'dash.radarWeather': '気象快適',
  'dash.radarTemp': '適水温',
  'dash.radarTide': '潮汐・時合',
  'dash.basicHint': 'Basicモード · 詳細レーダーは設定 → Expertで切替',

  // 2-Layer Tackle Popover
  'tackle.title': '飛距離・ワンタップタックル',
  'tackle.comboLayer': '1層 · マイコンボ (ロッド + リール + ライン)',
  'tackle.saveCombo': '現在のコンボを保存',
  'tackle.lineMaterial': 'ライン素材',
  'tackle.reelSize': 'リール番手',
  'tackle.cast': '飛距離',
  'tackle.depth': '水深',
  'tackle.current': '潮流',
  'tackle.splash': '着水',
  'tackle.bottom': '着底',
  'tackle.sinkRate': '沈下',
  'tackle.drift': '流され',
  'tackle.expertControls': 'Expert 詳細チューニング',

  // Config Units
  'unit.wind': '風速単位',
  'unit.current': '潮流単位',
  'unit.weight': '重量単位',
  'unit.depth': '水深単位',
  'unit.temp': '水温単位',
  'config.openFromAccount': '国・言語・Basic/Expert・単位・バックアップは設定画面で管理します。',
  'config.openButton': '設定画面を開く',
};
