import React from 'react';
import type { FishingMethod, FishingSpot, SpotType, SweetSpot } from '../types';
import { compressImageFile } from '../utils/exifExtractor';
import { getCachedAppConfig } from '../core/config/appConfigStore';

interface SpotFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (spotData: {
    name: string;
    spot_type: SpotType;
    lat: number;
    lng: number;
    navi_name?: string;
    navi_url?: string;
    related_url?: string;
    directions: string;
    photo_urls: string[];
    fishing_methods: FishingMethod[];
    target_species: string[];
    best_tides: string[];
    best_times: string[];
    description: string;
    casting_start_deg?: number;
    casting_end_deg?: number;
    casting_directions?: string[];
    is_public: boolean;
    use_sweet_spot?: boolean;
    sweet_spots?: SweetSpot[];
  }) => void;
  editingSpot?: FishingSpot | null;
  initialLat?: number;
  initialLng?: number;
  extractExifFromImage: (file: File) => Promise<{ lat?: number; lng?: number; dateTime?: string }>;
}

export const SpotFormModal: React.FC<SpotFormModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  editingSpot,
  initialLat,
  initialLng,
  extractExifFromImage,
}) => {
  const [name, setName] = React.useState('');
  const [spotType, setSpotType] = React.useState<SpotType>('BREAKWATER');
  const [lat, setLat] = React.useState<number>(37.2541);
  const [lng, setLng] = React.useState<number>(126.4982);
  const [naviName, setNaviName] = React.useState('');
  const [relatedUrl, setRelatedUrl] = React.useState('');
  const [directions, setDirections] = React.useState('');
  const [photoUrls, setPhotoUrls] = React.useState<string[]>([]);
  const [selectedMethods, setSelectedMethods] = React.useState<FishingMethod[]>(['LURE']);
  const [targetSpeciesText, setTargetSpeciesText] = React.useState('');
  const [bestTidesText, setBestTidesText] = React.useState('');
  const [bestTimesText, setBestTimesText] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [isPublic, setIsPublic] = React.useState(true);

  const [isExtracting, setIsExtracting] = React.useState(false);
  const [exifSuccessMsg, setExifSuccessMsg] = React.useState('');

  // GPS 추출 확인 프롬프트 상태
  const [pendingGps, setPendingGps] = React.useState<{ lat: number; lng: number } | null>(null);

  React.useEffect(() => {
    if (editingSpot) {
      setName(editingSpot.name);
      setSpotType(editingSpot.spot_type);
      setLat(editingSpot.lat);
      setLng(editingSpot.lng);
      setNaviName(editingSpot.navi_name || '');
      setRelatedUrl(editingSpot.related_url || '');
      setDirections(editingSpot.directions || '');
      // Unsplash 기본 샘플 이미지 필터링 (사용자가 직접 올리지 않은 기본 사진 제외)
      setPhotoUrls(
        (editingSpot.photo_urls || []).filter((u) => !u.includes('images.unsplash.com'))
      );
      setSelectedMethods(editingSpot.fishing_methods || ['LURE']);
      setTargetSpeciesText(editingSpot.target_species?.join(', ') || '');
      setBestTidesText(editingSpot.best_tides?.join(', ') || '');
      setBestTimesText(editingSpot.best_times?.join(', ') || '');
      setDescription(editingSpot.description || '');
      setIsPublic(editingSpot.is_public ?? true);
      setExifSuccessMsg('');
      setPendingGps(null);
    } else {
      if (initialLat) setLat(initialLat);
      if (initialLng) setLng(initialLng);
      setName('');
      setSpotType('BREAKWATER');
      setNaviName('');
      setRelatedUrl('');
      setDirections('');
      setPhotoUrls([]);
      setSelectedMethods(['LURE']);
      const curLoc = getCachedAppConfig().uiLocale ?? 'ko';
      setTargetSpeciesText(curLoc === 'ja' ? 'シーバス, アジ' : curLoc === 'en' ? 'Sea Bass, Rockfish' : '우럭, 광어');
      setBestTidesText(curLoc === 'ja' ? '大潮, 中潮, 上げ潮' : curLoc === 'en' ? 'Spring Tide, Incoming' : '7물, 8물 (사리), 중들물');
      setBestTimesText(curLoc === 'ja' ? '朝マズメ, 夕マズメ' : curLoc === 'en' ? 'Dawn, Dusk' : '새벽 해창, 일몰 피딩');
      setDescription('');
      setIsPublic(true);
      setExifSuccessMsg('');
      setPendingGps(null);
    }
  }, [editingSpot, initialLat, initialLng, isOpen]);

  if (!isOpen) return null;

  const uiLocale = getCachedAppConfig().uiLocale ?? 'ko';
  const L =
    uiLocale === 'ja'
      ? {
          editTitle: 'ポイント編集',
          addTitle: '新規ポイント登録',
          photoTitle: '📸 現地写真アップロード (GPS自動解析)',
          analyzing: 'EXIF解析中...',
          photoDesc: '写真のEXIFからGPS座標を自動抽出します。(ギャラリー選択でGPSが消える場合は「原本ファイル選択」を使用)',
          pickGallery: '🖼️ ギャラリー/カメラ選択',
          pickOrig: '📁 原本ファイル選択 (GPS保持)',
          pickOrigTitle: 'ギャラリーでGPSが消去される場合、DCIM原本を直接選択します',
          gpsPrompt: '📍 写真のGPS位置でポイント座標を更新しますか？',
          latLbl: '緯度(Lat)',
          lngLbl: '経度(Lng)',
          keepCoord: '現在を維持',
          applyCoord: '座標を適用',
          spotName: 'ポイント名 *',
          spotNamePh: '例: 若洲海浜公園 防波堤',
          spotType: '地形区分 *',
          typeRock: '磯 (Rock)',
          typeSeawall: '護岸 (Seawall)',
          typeBreakwater: '防波堤 (Breakwater)',
          typeBeach: 'サーフ・砂浜 (Beach)',
          typePier: '桟橋・漁港 (Pier)',
          latReq: '緯度 (Lat) *',
          lngReq: '経度 (Lng) *',
          naviTitle: 'アクセス・ナビ',
          naviName: 'ナビ検索名 (任意)',
          naviNamePh: '例: 若洲海浜公園 駐車場 (未入力時はポイント名)',
          accessLbl: '徒歩ルート・進入注意点',
          accessPh: '例: 駐車場から南へ徒歩5分、テトラ帯は滑りやすいので注意',
          methodLbl: '主な釣法 (複数選択可)',
          mLure: 'ルアー',
          mSurf: '投げ釣り',
          mFloat: 'フカセ・ウキ',
          speciesLbl: '対象魚種 (カンマ区切り)',
          speciesPh: 'シーバス, アジ, メバル, アオリイカ',
          tidesLbl: '好条件の潮回り',
          tidesPh: '大潮, 中潮, 上げ潮',
          timesLbl: '時合・攻略メモ',
          timesPh: '朝マズメ(05:00~07:00), 夕マズメ',
          descPh: '水深5~8m、30m先のブレイク沿いが実績あり',
          urlLbl: '関連URL (任意)',
          urlPh: 'https://... (紹介動画・ブログなど)',
          pubLbl: '公開',
          cancel: 'キャンセル',
          save: '保存',
          alertName: 'ポイント名を入力してください。',
        }
      : uiLocale === 'en'
        ? {
            editTitle: 'Edit Fishing Spot',
            addTitle: 'Add New Fishing Spot',
            photoTitle: '📸 Field Photo Upload (Auto GPS EXIF)',
            analyzing: 'Reading EXIF...',
            photoDesc: 'Extracts GPS coordinates from photo EXIF. Use Original File if your gallery strips GPS metadata.',
            pickGallery: '🖼️ Gallery / Camera',
            pickOrig: '📁 Original File (Keep GPS)',
            pickOrigTitle: 'Select original camera file directly to preserve GPS tags',
            gpsPrompt: '📍 Update spot coordinates with photo GPS?',
            latLbl: 'Lat',
            lngLbl: 'Lng',
            keepCoord: 'Keep Current',
            applyCoord: 'Apply Coords',
            spotName: 'Spot Name *',
            spotNamePh: 'e.g. Wakasu Park Breakwater',
            spotType: 'Terrain Type *',
            typeRock: 'Rocky Shore (Rock)',
            typeSeawall: 'Seawall',
            typeBreakwater: 'Breakwater',
            typeBeach: 'Beach / Surf',
            typePier: 'Pier / Harbor',
            latReq: 'Latitude (Lat) *',
            lngReq: 'Longitude (Lng) *',
            naviTitle: 'Directions & Access',
            naviName: 'Navigation Name (Optional)',
            naviNamePh: 'e.g. Public Parking Lot (defaults to spot name)',
            accessLbl: 'Walking Access & Safety Notes',
            accessPh: 'e.g. 5 min walk from parking lot; wet rocks can be slippery',
            methodLbl: 'Primary Fishing Methods',
            mLure: 'Lure',
            mSurf: 'Surf',
            mFloat: 'Float',
            speciesLbl: 'Target Species (comma-separated)',
            speciesPh: 'Sea Bass, Horse Mackerel, Rockfish, Squid',
            tidesLbl: 'Best Tides',
            tidesPh: 'Spring Tide, Incoming Tide',
            timesLbl: 'Best Hours & Strategy Notes',
            timesPh: 'Dawn (05:00-07:00), Dusk Golden Hour',
            descPh: 'Depth 5-8m, target structure around 30m out',
            urlLbl: 'Related URL (Optional)',
            urlPh: 'https://... (video, blog, report)',
            pubLbl: 'Public',
            cancel: 'Cancel',
            save: 'Save',
            alertName: 'Please enter a spot name.',
          }
        : {
            editTitle: '낚시 포인트 수정',
            addTitle: '새 낚시 포인트 등록',
            photoTitle: '📸 현장 사진 업로드 (스마트폰 GPS 자동 분석)',
            analyzing: 'EXIF 분석 중...',
            photoDesc: '사진의 EXIF로부터 GPS 좌표를 자동 추출합니다. (갤러리 선택 시 GPS가 제거되면 원본 파일로 선택을 이용해 주세요)',
            pickGallery: '🖼️ 갤러리/카메라 선택',
            pickOrig: '📁 원본 파일로 선택 (GPS 보존)',
            pickOrigTitle: '안드로이드 포토피커가 GPS를 지우는 경우 내 파일(DCIM/Camera)에서 원본을 직접 선택합니다',
            gpsPrompt: '📍 사진의 GPS 위치로 포인트 좌표를 업데이트할까요?',
            latLbl: '위도(Lat)',
            lngLbl: '경도(Lng)',
            keepCoord: '현재 유지',
            applyCoord: '좌표 적용',
            spotName: '포인트 이름 *',
            spotNamePh: '예: 영흥도 진두선착장 우측 갯바위',
            spotType: '지형 구분 *',
            typeRock: '갯바위 (Rock)',
            typeSeawall: '석축 (Seawall)',
            typeBreakwater: '방파제 (Breakwater)',
            typeBeach: '해변 / 백사장 (Beach)',
            typePier: '선착장 / 기타 (Pier)',
            latReq: '위도 (Lat) *',
            lngReq: '경도 (Lng) *',
            naviTitle: '길찾기',
            naviName: '길찾기 지명(선택)',
            naviNamePh: '예: 진두선착장 공영주차장 (미입력시 포인트명 사용)',
            accessLbl: '도보 진입로 & 진입 주의구간',
            accessPh: '예: 공영주차장 주차 후 붉은 등대 방면 테트라포드 도보 5분 진입 (장화 착용 요망)',
            methodLbl: '주요 낚시 방법 (복수 선택 가능)',
            mLure: '루어',
            mSurf: '원투',
            mFloat: '찌낚시',
            speciesLbl: '대상 어종 (쉼표 구분)',
            speciesPh: '우럭, 감성돔, 농어, 무늬오징어',
            tidesLbl: '잘 잡히는 물때 (선호 물때)',
            tidesPh: '7물~9물 (사리), 초들물~중들물',
            timesLbl: '잘 잡히는 시간대 & 공략 메모',
            timesPh: '새벽 해창(05:00~07:00), 해질녘 골든타임',
            descPh: '수심 7~9m, 30m 전방 수중여 넘겨서 호핑 액션에 반응 좋음',
            urlLbl: '관련 URL (선택)',
            urlPh: 'https://... (포인트 소개 영상, 블로그 조행기 등)',
            pubLbl: '공개',
            cancel: '취소',
            save: 'Ok',
            alertName: '포인트 이름을 입력해주세요.',
          };

  const handleMethodToggle = (method: FishingMethod) => {
    if (selectedMethods.includes(method)) {
      if (selectedMethods.length > 1) {
        setSelectedMethods(selectedMethods.filter((m) => m !== method));
      }
    } else {
      setSelectedMethods([...selectedMethods, method]);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // 동일 파일 재선택 허용을 위해 input 값 초기화
    e.target.value = '';

    const isImageFile =
      (file.type && file.type.startsWith('image/')) ||
      /\.(jpe?g|png|heic|heif|webp|dng|bmp|tiff?)$/i.test(file.name);
    if (!isImageFile) {
      setExifSuccessMsg(
        uiLocale === 'ja'
          ? '画像ファイル（JPG/PNG/HEIC/WebP）を選択してください。'
          : uiLocale === 'en'
          ? 'Please select an image file (JPG/PNG/HEIC/WebP).'
          : '이미지 파일(JPG/PNG/HEIC/WebP)을 선택해 주세요.'
      );
      return;
    }

    setIsExtracting(true);
    setExifSuccessMsg('');
    setPendingGps(null);

    try {
      // 1. 스트림 소실 방지를 위해 EXIF GPS 분석을 가장 먼저 수행하고 즉시 UI 상태에 반영
      //    (후속 이미지 압축/스토리지 업로드 실패나 지연으로 GPS 좌표가 유실되는 문제 원천 차단)
      const res = await extractExifFromImage(file);
      const hasGps = res.lat != null && res.lng != null && !isNaN(res.lat) && !isNaN(res.lng);

      if (hasGps) {
        setPendingGps({ lat: res.lat!, lng: res.lng! });
        setExifSuccessMsg(`📍 사진에서 GPS 좌표(위도 ${res.lat!.toFixed(5)}, 경도 ${res.lng!.toFixed(5)})가 감지되었습니다!`);
      } else {
        const sizeLabel = file.size >= 1024 * 1024 ? `${(file.size / 1048576).toFixed(1)}MB` : `${Math.round(file.size / 1024)}KB`;
        const diag = `[${file.name || 'file'} · ${sizeLabel} · ${file.type || 'no-mime'} · dt:${res.dateTime ? 'O' : 'X'}]`;
        setExifSuccessMsg(
          'ℹ️ 선택된 사진에 GPS 태그가 없습니다. (안드로이드 갤러리 위치보호·구글포토 클라우드 축소본·카톡 전송본인 경우 우측 [📁 원본 파일로 선택]에서 내 파일(DCIM/Camera)의 원본을 선택해 주세요.) ' + diag
        );
      }

      // 2. 고화질 압축 후 Supabase Storage(exfish-photos) 업로드 (압축/업로드 실패해도 추출된 GPS는 유지)
      try {
        const dataUrl = await compressImageFile(file);
        if (dataUrl) {
          const { uploadPhotoToStorage } = await import('../utils/cloudDb');
          const uploadedUrl = await uploadPhotoToStorage(dataUrl, 'fishing_spots');
          setPhotoUrls((prev) => [...prev, uploadedUrl]);
        }
      } catch (uploadErr) {
        console.warn('[SpotFormModal] Photo compress/upload failed (GPS preserved):', uploadErr);
      }
    } catch {
      setExifSuccessMsg('사진을 분석하는 중 오류가 발생했습니다.');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleApplyPendingGps = (apply: boolean) => {
    if (apply && pendingGps) {
      setLat(pendingGps.lat);
      setLng(pendingGps.lng);
      setExifSuccessMsg(`✅ 포인트 좌표가 사진의 GPS(${pendingGps.lat.toFixed(5)}, ${pendingGps.lng.toFixed(5)})로 업데이트되었습니다.`);
    } else {
      setExifSuccessMsg('기존 좌표를 그대로 유지합니다.');
    }
    setPendingGps(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      alert(L.alertName);
      return;
    }

    const species = targetSpeciesText
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const tides = bestTidesText
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    const times = bestTimesText
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    onSubmit({
      name,
      spot_type: spotType,
      lat: Number(lat),
      lng: Number(lng),
      navi_name: naviName.trim() || undefined,
      related_url: relatedUrl.trim() || undefined,
      directions,
      photo_urls: photoUrls, // 파일 미선택 시 빈 배열 유지 (5-1 버그 수정)
      fishing_methods: selectedMethods,
      target_species: species,
      best_tides: tides,
      best_times: times,
      description,
      // 캐스팅/스윗스팟은 맵에서 직접 설정하므로 기존 편집 값이 있다면 보존
      casting_start_deg: editingSpot?.casting_start_deg,
      casting_end_deg: editingSpot?.casting_end_deg,
      casting_directions: editingSpot?.casting_directions,
      is_public: isPublic,
      use_sweet_spot: editingSpot?.use_sweet_spot,
      sweet_spots: editingSpot?.sweet_spots,
    });
    onClose();
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-xl text-white shadow-2xl p-6 my-8 max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-5 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <span className="text-2xl">🎣</span>
            <h2 className="text-xl font-bold text-cyan-400">
              {editingSpot ? L.editTitle : L.addTitle}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          {/* 현장 사진 업로드 & EXIF GPS 감지 및 사용자 확인 */}
          <div className="p-3.5 bg-cyan-950/40 border border-cyan-800/60 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-cyan-300 flex items-center gap-1.5">
                {L.photoTitle}
              </span>
              {isExtracting && <span className="text-xs text-cyan-400 animate-pulse font-bold">{L.analyzing}</span>}
            </div>
            <p className="text-xs text-slate-300">
              {L.photoDesc}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer transition shadow">
                <span>{L.pickGallery}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
              <label
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-cyan-500/50 text-cyan-300 text-xs font-semibold cursor-pointer transition"
                title={L.pickOrigTitle}
              >
                <span>{L.pickOrig}</span>
                <input
                  type="file"
                  accept="*/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>

            {/* GPS 추출 성공 시 사용자 승인 질문 박스 */}
            {pendingGps && (
              <div className="p-3 bg-amber-950/80 border border-amber-500/70 rounded-xl space-y-2 text-amber-200">
                <div className="font-bold flex items-center gap-1.5 text-xs text-amber-300">
                  <span>{L.gpsPrompt}</span>
                </div>
                <div className="flex flex-col gap-0.5 text-xs font-mono bg-black/40 p-2 rounded text-slate-200">
                  <div>{L.latLbl}: {pendingGps.lat.toFixed(6)}</div>
                  <div>{L.lngLbl}: {pendingGps.lng.toFixed(6)}</div>
                </div>
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => handleApplyPendingGps(false)}
                    className="whitespace-nowrap px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium"
                  >
                    {L.keepCoord}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPendingGps(true)}
                    className="whitespace-nowrap px-3 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
                  >
                    {L.applyCoord}
                  </button>
                </div>
              </div>
            )}

            {exifSuccessMsg && !pendingGps && (
              <div className="text-xs text-emerald-400 font-medium bg-emerald-950/50 p-2 rounded border border-emerald-800/60">
                {exifSuccessMsg}
              </div>
            )}

            {/* 업로드된 사진 미리보기 */}
            {photoUrls.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pt-1">
                {photoUrls.map((url, i) => (
                  <div key={i} className="relative w-16 h-16 rounded-lg overflow-hidden shrink-0 border border-slate-700">
                    <img src={url} alt="upload" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPhotoUrls(photoUrls.filter((_, idx) => idx !== i))}
                      className="absolute top-0.5 right-0.5 bg-black/70 text-white rounded-full w-4 h-4 text-[10px] flex items-center justify-center hover:bg-rose-600"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 포인트 명칭 및 지형 구분 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1 font-medium">{L.spotName}</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={L.spotNamePh}
                className="w-full bg-slate-800/90 border border-slate-700 rounded-lg px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1 font-medium">{L.spotType}</label>
              <select
                value={spotType}
                onChange={(e) => setSpotType(e.target.value as SpotType)}
                className="w-full bg-slate-800/90 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
              >
                <option value="ROCK">{L.typeRock}</option>
                <option value="SEAWALL">{L.typeSeawall}</option>
                <option value="BREAKWATER">{L.typeBreakwater}</option>
                <option value="BEACH">{L.typeBeach}</option>
                <option value="PIER">{L.typePier}</option>
              </select>
            </div>
          </div>

          {/* 위경도 좌표 */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1 font-medium">{L.latReq}</label>
              <input
                type="number"
                step="any"
                required
                value={lat}
                onChange={(e) => setLat(parseFloat(e.target.value))}
                className="w-full bg-slate-800/90 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1 font-medium">{L.lngReq}</label>
              <input
                type="number"
                step="any"
                required
                value={lng}
                onChange={(e) => setLng(parseFloat(e.target.value))}
                className="w-full bg-slate-800/90 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* 길찾기 & 도보 진입로/주차 안내 통합 (요구사항 5-3, 5-4) */}
          <div className="p-3.5 bg-slate-800/60 border border-slate-700 rounded-xl space-y-2.5">
            <div className="text-xs font-bold text-amber-300">
              <span>{L.naviTitle}</span>
            </div>
            <div>
              <label className="block text-slate-300 text-xs mb-1 font-medium">
                {L.naviName}
              </label>
              <input
                type="text"
                value={naviName}
                onChange={(e) => setNaviName(e.target.value)}
                placeholder={L.naviNamePh}
                className="w-full bg-slate-850 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-slate-300 text-xs mb-1 font-medium">
                {L.accessLbl}
              </label>
              <textarea
                rows={5}
                value={directions}
                onChange={(e) => setDirections(e.target.value)}
                placeholder={L.accessPh}
                className="w-full bg-slate-850 border border-slate-700 rounded-lg p-2.5 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 text-xs min-h-[110px] leading-relaxed"
              />
            </div>
          </div>

          {/* 낚시 방법 선택 */}
          <div>
            <label className="block text-slate-300 mb-1.5 font-medium">{L.methodLbl}</label>
            <div className="flex gap-2">
              {[
                { id: 'LURE', label: L.mLure },
                { id: 'SURF', label: L.mSurf },
                { id: 'FLOAT', label: L.mFloat },
              ].map((m) => {
                const isSelected = selectedMethods.includes(m.id as FishingMethod);
                return (
                  <button
                    type="button"
                    key={m.id}
                    onClick={() => handleMethodToggle(m.id as FishingMethod)}
                    className={`flex-1 py-1.5 px-3 rounded-lg border text-xs font-semibold transition ${
                      isSelected
                        ? 'bg-cyan-600/30 border-cyan-400 text-cyan-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    {isSelected ? '✓ ' : ''}{m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 대상어종 & 선호 물때 & 시간대 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1 font-medium">{L.speciesLbl}</label>
              <input
                type="text"
                value={targetSpeciesText}
                onChange={(e) => setTargetSpeciesText(e.target.value)}
                placeholder={L.speciesPh}
                className="w-full bg-slate-800/90 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1 font-medium">{L.tidesLbl}</label>
              <input
                type="text"
                value={bestTidesText}
                onChange={(e) => setBestTidesText(e.target.value)}
                placeholder={L.tidesPh}
                className="w-full bg-slate-800/90 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-300 mb-1 font-medium">{L.timesLbl}</label>
            <input
              type="text"
              value={bestTimesText}
              onChange={(e) => setBestTimesText(e.target.value)}
              placeholder={L.timesPh}
              className="w-full bg-slate-800/90 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-cyan-400 mb-2"
            />
            <textarea
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={L.descPh}
              className="w-full bg-slate-800/90 border border-slate-700 rounded-lg p-2.5 text-white focus:outline-none focus:border-cyan-400 text-xs min-h-[110px] leading-relaxed"
            />
          </div>

          {/* 관련 URL 입력 (평범한 슬레이트 외곽선 적용) */}
          <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-1.5">
            <label className="block text-slate-300 text-xs font-semibold">
              {L.urlLbl}
            </label>
            <input
              type="url"
              value={relatedUrl}
              onChange={(e) => setRelatedUrl(e.target.value)}
              placeholder={L.urlPh}
              className="w-full bg-slate-850 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400 font-mono"
            />
          </div>

          {/* 공개 여부 설정 */}
          <div className="flex items-center justify-between p-3 bg-slate-800/50 rounded-lg border border-slate-700">
            <div>
              <span className="font-medium text-slate-200">{L.pubLbl}</span>
              {typeof window !== 'undefined' && (() => {
                try {
                  const raw = localStorage.getItem('exfish_app_config_v2');
                  const parsed = raw ? JSON.parse(raw) : null;
                  const isLocal = !parsed || parsed.storageMode !== 'cloud_sync';
                  return isLocal ? (
                    <p className="text-[11px] text-amber-300 mt-0.5">
                      {uiLocale === 'ja'
                        ? '現在 Local (Private) モードです。この端末にのみ保存されます。'
                        : uiLocale === 'en'
                        ? 'Local (Private) mode is active. Saved on this device only.'
                        : '현재 Local (Private) 모드입니다. 이 기기에만 저장되며 클라우드에 업로드되지 않습니다.'}
                    </p>
                  ) : null;
                } catch {
                  return null;
                }
              })()}
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-cyan-600"></div>
            </label>
          </div>

          {/* 버튼 */}
          <div className="pt-4 border-t border-slate-800 flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium transition cursor-pointer"
            >
              {L.cancel}
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-bold shadow-lg shadow-cyan-500/20 transition active:scale-95 cursor-pointer"
            >
              {L.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
