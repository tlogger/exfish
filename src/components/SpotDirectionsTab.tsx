import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { FishingSpot } from '../types';
import type { UiLocale } from '../core/config/countryManifest';
import { localizeSpeciesName } from '../core/ecology/speciesRegistry';
import { isOverseasCoordinate } from '../utils/tideService';
import { APP_VERSION } from '../version';

interface SpotDirectionsTabProps {
  spot: FishingSpot;
  uiLocale: UiLocale;
  kakaoNaviUrl: string;
  destinationName: string;
  openExternalUrl: (url: string) => void;
  onOpenSpeciesInfo: () => void;
  onOpenTideGuide: () => void;
  onOpenBeginnerGuide: () => void;
  onOpenFishingPhysics: () => void;
  onOpenRockfishBait: () => void;
  onOpenBiteScoreHelp: () => void;
  onOpenChecklist: () => void;
}

export const SpotDirectionsTab: React.FC<SpotDirectionsTabProps> = ({
  spot,
  uiLocale,
  kakaoNaviUrl,
  destinationName,
  openExternalUrl,
  onOpenSpeciesInfo,
  onOpenTideGuide,
  onOpenBeginnerGuide,
  onOpenFishingPhysics,
  onOpenRockfishBait,
  onOpenBiteScoreHelp,
  onOpenChecklist,
}) => {
  const isOverseas = isOverseasCoordinate(spot.lat, spot.lng);
  const googleDirUrl = `https://www.google.com/maps/dir/?api=1&destination=${spot.lat},${spot.lng}`;
  const googleStreetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${spot.lat},${spot.lng}`;
  const primaryNavUrl = isOverseas ? googleDirUrl : kakaoNaviUrl;
  const primaryNavLabel = isOverseas
    ? uiLocale === 'ja' ? 'Googleマップ' : 'Google Maps'
    : '카카오맵';
  const streetViewUrl = isOverseas
    ? googleStreetViewUrl
    : `https://map.kakao.com/link/roadview/${spot.lat},${spot.lng}`;
  const streetViewLabel = isOverseas
    ? uiLocale === 'ja' ? 'ストリートビュー' : 'Street View'
    : '로드뷰';

  const infoL =
    uiLocale === 'ja'
      ? {
          dest: '目的地', naviLabel: 'ナビ検索:', related: '関連URL', access: 'アクセス・駐車情報',
          noAccess: '登録されたアクセス情報はありません。', castDir: 'キャスト方向', allDir: '全方位',
          info: '情報・ガイド', speciesInfo: '魚種図鑑', tideGuide: '潮汐ガイド', beginner: '初心者ルアーガイド',
          physics: 'キャスティング物理学', scoreHelp: '釣り指数基準', checklist: '釣行チェックリスト',
          ytBtn: 'YouTube検索', playBtn: 'Google Playアプリ', version: 'システムバージョン',
        }
      : uiLocale === 'en'
      ? {
          dest: 'Destination', naviLabel: 'Navigation:', related: 'Link', access: 'Access & Parking',
          noAccess: 'No access notes recorded.', castDir: 'Casting Direction', allDir: 'All directions',
          info: 'Guides & Info', speciesInfo: 'Species Guide', tideGuide: 'Tide Guide', beginner: 'Beginner Lure Guide',
          physics: 'Casting Physics', scoreHelp: 'Score Formula', checklist: 'Pre-Trip Checklist',
          ytBtn: 'YouTube Search', playBtn: 'Google Play App', version: 'App Version',
        }
      : {
          dest: '목적지', naviLabel: '네비 검색 지명:', related: '관련 URL', access: '도보 진입로 & 주차 팁',
          noAccess: '등록된 진입로 정보가 없습니다.', castDir: '캐스팅 공략 방향', allDir: '전방위 (모든 방향 공략 가능)',
          info: '정보', speciesInfo: '어종 정보', tideGuide: '조석의 이해', beginner: '초보 루어낚시 가이드',
          physics: '낚시의 물리학', scoreHelp: '낚시 지수 기준', checklist: '낚시 전 체크 리스트',
          ytBtn: '유튜브 검색 링크', playBtn: 'Google Play 앱', version: '시스템 버전',
        };

  const searchTopicKw = uiLocale === 'ja' ? '釣り ポイント' : uiLocale === 'en' ? 'fishing spot' : '낚시';
  const localizedTargets = (spot.target_species || []).map((sp) => localizeSpeciesName(sp, uiLocale));
  const youtubeKeywords = Array.from(
    new Set(
      [spot.name, searchTopicKw, ...localizedTargets]
        .map((kw) => kw?.trim())
        .filter((kw): kw is string => Boolean(kw))
    )
  ).join(' ');
  const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(youtubeKeywords)}`;

  return (
    <div className="divide-y divide-slate-800/80 text-sm">
      <div className="py-2.5 px-1 space-y-2">
        <span className="text-xs font-bold text-slate-100">{infoL.dest}</span>
        <div className="text-xs space-y-2 pt-0.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="truncate">
              <strong className="text-slate-400">{infoL.naviLabel}</strong>{' '}
              <a
                href={primaryNavUrl}
                onClick={(e) => {
                  e.preventDefault();
                  openExternalUrl(primaryNavUrl);
                }}
                className="text-emerald-300 font-bold hover:text-emerald-200 underline decoration-emerald-500/50 hover:decoration-emerald-300 inline-flex items-center gap-1 transition"
                title={primaryNavLabel}
              >
                <span>{destinationName}</span>
                <ExternalLink size={12} className="text-emerald-400" />
              </a>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => openExternalUrl(primaryNavUrl)}
                className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold transition cursor-pointer"
              >
                {primaryNavLabel}
              </button>
              <button
                type="button"
                onClick={() => openExternalUrl(streetViewUrl)}
                className="px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-slate-800 text-slate-200 border border-slate-700/60 text-[11px] font-bold transition cursor-pointer"
              >
                {streetViewLabel}
              </button>
              {(spot.related_url || spot.official_source_url) && (
                <button
                  type="button"
                  onClick={() => openExternalUrl((spot.related_url || spot.official_source_url)!)}
                  className="px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-slate-800 text-emerald-300 border border-slate-700/60 text-[11px] font-bold transition cursor-pointer"
                  title={spot.related_url || spot.official_source_url}
                >
                  {infoL.related}
                </button>
              )}
            </div>
          </div>

          {spot.navi_url && (
            <div className="truncate">
              <strong className="text-slate-400">URL:</strong>{' '}
              <a
                href={spot.navi_url}
                onClick={(e) => {
                  e.preventDefault();
                  openExternalUrl(spot.navi_url!);
                }}
                className="text-emerald-300 underline"
              >
                {spot.navi_url}
              </a>
            </div>
          )}

          <div className="pt-1.5 space-y-1">
            <span className="text-[11px] font-bold text-slate-400">{infoL.access}</span>
            <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
              {spot.directions || infoL.noAccess}
            </p>
          </div>

          {spot.casting_directions && spot.casting_directions.length > 0 && (
            <div className="pt-1.5 space-y-0.5 text-xs text-slate-300">
              <span className="text-[11px] font-bold text-slate-400">{infoL.castDir}</span>
              <p className="text-emerald-300 font-semibold">
                {spot.casting_directions.includes('ALL') ? infoL.allDir : spot.casting_directions.join(', ')}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="py-2.5 px-1 space-y-2">
        <span className="text-xs font-bold text-slate-100">{infoL.info}</span>
        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={onOpenSpeciesInfo}
            className="p-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 text-xs font-bold transition flex items-center justify-center active:scale-98 cursor-pointer"
          >
            {infoL.speciesInfo}
          </button>
          {!isOverseas && (
            <button
              type="button"
              onClick={onOpenTideGuide}
              className="p-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 text-xs font-bold transition flex items-center justify-center active:scale-98 cursor-pointer"
            >
              {infoL.tideGuide}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenBeginnerGuide}
            className="p-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 text-xs font-bold transition flex items-center justify-center active:scale-98 cursor-pointer"
          >
            {infoL.beginner}
          </button>
          <button
            type="button"
            onClick={onOpenFishingPhysics}
            className="p-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 text-xs font-bold transition flex items-center justify-center active:scale-98 cursor-pointer"
          >
            {infoL.physics}
          </button>
          {!isOverseas && (
            <button
              type="button"
              onClick={onOpenRockfishBait}
              className="p-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 text-xs font-bold transition flex items-center justify-center active:scale-98 cursor-pointer"
            >
              우럭 낚시와 미끼
            </button>
          )}
          <button
            type="button"
            onClick={onOpenBiteScoreHelp}
            className="p-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 text-xs font-bold transition flex items-center justify-center active:scale-98 cursor-pointer"
          >
            {infoL.scoreHelp}
          </button>
          <button
            type="button"
            onClick={onOpenChecklist}
            className="p-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 text-xs font-bold transition flex items-center justify-center active:scale-98 cursor-pointer"
          >
            {infoL.checklist}
          </button>
          <a
            href={youtubeSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="p-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 text-xs font-bold transition flex items-center justify-center active:scale-98 cursor-pointer"
            title={youtubeKeywords}
          >
            {infoL.ytBtn}
          </a>
          <a
            href="https://play.google.com/store/apps/details?id=com.tlogger.exfish"
            target="_blank"
            rel="noopener noreferrer"
            className="p-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 text-xs font-bold transition flex items-center justify-center active:scale-98 cursor-pointer"
          >
            {infoL.playBtn}
          </a>
        </div>
      </div>

      <div className="py-2.5 px-1 flex items-center justify-between text-[11px] text-slate-400 font-mono">
        <span>{infoL.version}</span>
        <span className="text-emerald-300 font-bold">v{APP_VERSION}</span>
      </div>
    </div>
  );
};
