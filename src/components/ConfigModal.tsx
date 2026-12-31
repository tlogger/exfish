import React from 'react';
import { X, Download, Upload, Sliders, Globe, HardDrive, User as UserIcon, LogOut, Heart, Check, Trash2, Bug, Copy } from 'lucide-react';
import {
  COUNTRY_MANIFESTS,
  DEFAULT_FAVORITE_SPECIES_BY_REGION,
  DEFAULT_LOCALE_BY_REGION,
  enforceMapProviderForRegion,
  type AppConfigV2,
  type DepthUnit,
  type DirectionConvention,
  type HeatmapReachOption,
  type MapHudButtonId,
  type MlDisplayMode,
  type RegionCode,
  type StartupLocationMode,
  type StorageMode,
  type TempUnit,
  type UiLocale,
  type UiMode,
  type WeightUnit,
} from '../core/config/countryManifest';
import { getActiveFavoriteSpecies, normalizeMapHudConfig } from '../core/config/appConfigStore';
import {
  clearAllLocalPrivateData,
  exportExFishBackup,
  importExFishBackup,
  parseExFishBackup,
} from '../core/storage/localPrivateStore';
import {
  canWriteCloudRecord,
  saveCloudCatchLog,
  saveCloudMemo,
  saveCloudSpot,
} from '../utils/cloudDb';
import { pickLocaleText } from '../utils/i18nDialog';
import { isStrictPaedrosAdmin } from '../services/oauthService';
import {
  clearRemoteDebugLogs,
  formatDebugLogsForCopy,
  getDebugWebhookUrl,
  getErudaEnabled,
  postDebugWebhook,
  readRemoteDebugLogs,
  recordRemoteDebugLog,
  setDebugWebhookUrl,
  setErudaEnabled,
} from '../utils/remoteDebugLog';
import type { CurrentUnit, MapProvider, WindUnit } from '../types';
import { t } from '../i18n';
import {
  clearAuthUser,
  saveAuthUser,
  saveUserPreferences,
  type AuthUser,
} from './LoginModal';
import { startSocialAuth, type AuthProvider } from '../services/oauthService';
import { SPECIES_ENCYCLOPEDIA } from '../utils/speciesDatabase';
import { JP_SPECIES_DATABASE } from '../data/jpSpeciesDatabase';
import { localizeSpeciesName } from '../core/ecology/speciesRegistry';
import { APP_VERSION } from '../version';

interface ConfigModalProps {
  isOpen: boolean;
  config: AppConfigV2;
  onChangeConfig: (next: AppConfigV2) => void;
  onClose: () => void;
  currentUser?: AuthUser | null;
  onLogin?: (user: AuthUser) => void;
  onLogout?: () => void;
  onUpdateFavorites?: (favorites: string[]) => void;
}

export const ConfigModal: React.FC<ConfigModalProps> = ({
  isOpen,
  config,
  onChangeConfig,
  onClose,
  currentUser = null,
  onLogin,
  onLogout,
  onUpdateFavorites,
}) => {
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [nicknameDraft, setNicknameDraft] = React.useState<string>(
    currentUser?.customNickname || currentUser?.name || ''
  );
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [erudaOn, setErudaOn] = React.useState<boolean>(() => getErudaEnabled());
  const [debugWebhook, setDebugWebhook] = React.useState<string>(() => getDebugWebhookUrl());
  const [debugLogCount, setDebugLogCount] = React.useState<number>(() => readRemoteDebugLogs().length);
  const [debugMsg, setDebugMsg] = React.useState<string | null>(null);
  const isStrictAdmin = isStrictPaedrosAdmin(currentUser);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setNicknameDraft(currentUser?.customNickname || currentUser?.name || '');
      setAuthError(null);
      setStatusMsg(null);
      setErudaOn(getErudaEnabled());
      setDebugWebhook(getDebugWebhookUrl());
      setDebugLogCount(readRemoteDebugLogs().length);
      setDebugMsg(null);
    }
  }, [isOpen, currentUser]);

  if (!isOpen) return null;

  const locale = config.uiLocale;
  const manifest = COUNTRY_MANIFESTS[config.homeRegion];
  const activeFavorites = getActiveFavoriteSpecies(config);

  const regionalSpeciesOptions: Array<{ key: string; label: string }> =
    config.homeRegion === 'JP'
      ? JP_SPECIES_DATABASE.map((sp) => ({
          key: sp.names.ja,
          label: sp.names[locale] || sp.names.ja,
        }))
      : Object.keys(SPECIES_ENCYCLOPEDIA).map((name) => ({
          key: name,
          label: localizeSpeciesName(name, locale),
        }));

  const handleToggleFavoriteSpecies = (speciesKey: string) => {
    const exists = activeFavorites.includes(speciesKey);
    const nextList = exists
      ? activeFavorites.filter((s) => s !== speciesKey)
      : [...activeFavorites, speciesKey];
    const safeList =
      nextList.length > 0
        ? nextList
        : [...(DEFAULT_FAVORITE_SPECIES_BY_REGION[config.homeRegion] ?? ['우럭'])];
    update({
      favoriteSpeciesByRegion: {
        ...(config.favoriteSpeciesByRegion ?? {}),
        [config.homeRegion]: safeList,
      },
    });
    onUpdateFavorites?.(safeList);
    if (currentUser) {
      const updatedUser: AuthUser = { ...currentUser, favoriteSpecies: safeList };
      saveAuthUser(updatedUser);
    }
  };

  const handleSaveNickname = () => {
    if (!currentUser) return;
    const clean = nicknameDraft.trim();
    if (!clean) return;
    const updatedUser: AuthUser = { ...currentUser, name: clean, customNickname: clean };
    saveAuthUser(updatedUser);
    saveUserPreferences(updatedUser.id, updatedUser.email, {
      customNickname: clean,
      favoriteSpecies: activeFavorites,
    });
    onLogin?.(updatedUser);
    setStatusMsg(
      locale === 'ja' ? 'ニックネームを保存しました。' : locale === 'en' ? 'Nickname saved.' : '닉네임이 저장되었습니다.'
    );
  };

  const handleSocialLogin = async (provider: AuthProvider) => {
    setAuthError(null);
    try {
      await startSocialAuth(provider);
    } catch (err: any) {
      setAuthError(err?.message || 'Login failed');
    }
  };

  const handleLogoutClick = () => {
    clearAuthUser();
    onLogout?.();
  };
  const allowedMaps = manifest.allowedMapProviders;
  const activeWindUnit: WindUnit = config.unitOverrides?.windUnit ?? manifest.unitPreset.windUnit;
  const activeCurrentUnit: CurrentUnit = config.unitOverrides?.currentUnit ?? manifest.unitPreset.currentUnit;
  const activeWeightUnit: WeightUnit = config.unitOverrides?.weightUnit ?? manifest.unitPreset.weightUnit;
  const activeDepthUnit: DepthUnit = config.unitOverrides?.depthUnit ?? manifest.unitPreset.depthUnit;
  const activeTempUnit: TempUnit = config.unitOverrides?.tempUnit ?? manifest.unitPreset.tempUnit;
  const activeWindDirConv: DirectionConvention =
    config.unitOverrides?.windDirectionConvention ?? manifest.unitPreset.windDirectionConvention;
  const activeCurrentDirConv: DirectionConvention =
    config.unitOverrides?.currentDirectionConvention ?? manifest.unitPreset.currentDirectionConvention;

  const update = (patch: Partial<AppConfigV2>) => {
    const nextRegion = patch.homeRegion ?? config.homeRegion;
    const nextProvider = enforceMapProviderForRegion(
      patch.mapProvider ?? config.mapProvider,
      nextRegion
    );
    onChangeConfig({
      ...config,
      ...patch,
      mapProvider: nextProvider,
    });
  };

  const handleExport = () => {
    try {
      const json = exportExFishBackup();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `exfish-backup-${new Date().toISOString().slice(0, 10)}.exfish`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(t('config.backupDone', undefined, locale));
    } catch (err: any) {
      setStatusMsg(err?.message || 'Export failed');
    }
  };

  const handleClearLocalData = async () => {
    const confirmed = window.confirm(
      pickLocaleText(
        '이 기기의 로컬 포인트·조과·메모 데이터를 모두 삭제하시겠습니까?\n삭제 전 Backup Local Data로 백업을 권장합니다.',
        'この端末のローカルポイント・釣果・メモをすべて削除しますか？\n削除前にバックアップを推奨します。',
        'Delete all local spots, catch logs, and memos on this device?\nBack up first if you want to keep them.'
      )
    );
    if (!confirmed) return;
    try {
      await clearAllLocalPrivateData();
      setStatusMsg(
        pickLocaleText(
          '로컬 데이터를 모두 삭제했습니다.',
          'ローカルデータをすべて削除しました。',
          'All local data has been cleared.'
        )
      );
    } catch (err: any) {
      setStatusMsg(err?.message || 'Clear failed');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (config.storageMode === 'cloud_sync') {
        const parsed = parseExFishBackup(text);
        const activeSpots = parsed.spots.filter((s) => !s.is_deleted);
        const publicSpotCount = activeSpots.filter((s) => s.is_public === true).length;
        const privateSpotCount = activeSpots.length - publicSpotCount;
        const activeLogs = parsed.logs.filter((l) => !l.is_deleted);
        const activeMemos = parsed.memos.filter((m) => !(m as { is_deleted?: boolean }).is_deleted);
        if (!currentUser) {
          setStatusMsg(
            pickLocaleText(
              '클라우드 업로드를 위해 먼저 로그인하세요.',
              'クラウドへアップロードするには先にログインしてください。',
              'Please log in first to upload backup data to the cloud.'
            )
          );
          return;
        }
        if (!canWriteCloudRecord(currentUser.id).ok) {
          setStatusMsg(
            pickLocaleText(
              '클라우드 인증 세션 토큰이 없거나 만료되었습니다. 설정 상단의 Logout 후 다시 로그인해 주세요.',
              'クラウド認証セッショントークンがないか期限切れです。Logout後に再ログインしてください。',
              'Cloud session token is missing or expired. Please Logout and sign in again.'
            )
          );
          return;
        }
        const confirmed = window.confirm(
          pickLocaleText(
            `클라우드 모드입니다.\n백업 파일의 포인트 ${activeSpots.length}개 (공개 ${publicSpotCount} · 비공개 ${privateSpotCount}), 조과 ${activeLogs.length}개, 메모 ${activeMemos.length}개를 클라우드에 업로드할까요?\n(공개/비공개 설정은 그대로 유지되며 로컬 저장소에는 저장하지 않습니다.)`,
            `クラウドモードです。\nバックアップのポイント${activeSpots.length}件（公開${publicSpotCount}・非公開${privateSpotCount}）・釣果${activeLogs.length}件・メモ${activeMemos.length}件をクラウドへアップロードしますか？\n(公開設定は維持され、ローカルには保存しません。)`,
            `You are in Cloud mode.\nUpload ${activeSpots.length} spot(s) (${publicSpotCount} public · ${privateSpotCount} private), ${activeLogs.length} log(s), and ${activeMemos.length} memo(s) to the cloud?\n(Visibility is preserved and nothing is saved to local storage.)`
          )
        );
        if (!confirmed) {
          setStatusMsg(
            pickLocaleText('클라우드 업로드를 취소했습니다.', 'アップロードをキャンセルしました。', 'Cloud upload canceled.')
          );
          return;
        }
        let spotsOk = 0;
        let logsOk = 0;
        let memosOk = 0;
        let failed = 0;
        for (const s of activeSpots) {
          try {
            const ok = await saveCloudSpot({
              ...s,
              is_public: s.is_public === true,
              storage_origin: 'cloud',
              user_id: currentUser.id,
              author_name: s.author_name && s.author_name !== '나의 포인트' ? s.author_name : currentUser.id,
            });
            if (ok) spotsOk += 1;
            else failed += 1;
          } catch {
            failed += 1;
          }
        }
        for (const l of activeLogs) {
          try {
            const ok = await saveCloudCatchLog({
              ...l,
              user_id: currentUser.id,
              user_name: l.user_name || currentUser.name || currentUser.id,
            });
            if (ok) logsOk += 1;
            else failed += 1;
          } catch {
            failed += 1;
          }
        }
        for (const m of activeMemos) {
          try {
            const ok = await saveCloudMemo({
              ...m,
              user_id: currentUser.id,
              user_name: m.user_name || currentUser.name || currentUser.id,
            });
            if (ok) memosOk += 1;
            else failed += 1;
          } catch {
            failed += 1;
          }
        }
        setStatusMsg(
          pickLocaleText(
            `클라우드 업로드 완료: 포인트 ${spotsOk}개, 조과 ${logsOk}개, 메모 ${memosOk}개${failed > 0 ? ` (실패 ${failed}건)` : ''}`,
            `クラウドアップロード完了: ポイント${spotsOk}件・釣果${logsOk}件・メモ${memosOk}件${failed > 0 ? ` (失敗${failed}件)` : ''}`,
            `Cloud upload complete: ${spotsOk} spot(s), ${logsOk} log(s), ${memosOk} memo(s)${failed > 0 ? ` (${failed} failed)` : ''}`
          )
        );
        return;
      }
      const summary = await importExFishBackup(text);
      setStatusMsg(
        t('config.importDone', { spots: summary.spotsMerged, logs: summary.logsMerged }, locale)
      );
    } catch (err: any) {
      setStatusMsg(err?.message || 'Import failed');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[180] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* 상단 고정 헤더: 설정 타이틀 + 저장 · Logout · 닫기 */}
        <div className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 backdrop-blur-md px-3.5 sm:px-5 py-3 shrink-0">
          <div className="flex items-center gap-1.5 text-white font-bold text-base min-w-0">
            <Sliders className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="whitespace-nowrap">{t('config.title', undefined, locale)}</span>
            <span className="text-[10px] font-mono text-slate-400 font-normal whitespace-nowrap hidden sm:inline">v{APP_VERSION}</span>
            <span className="text-[10px] font-mono text-slate-400 font-normal whitespace-nowrap sm:hidden">v{APP_VERSION.split('-')[0]}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (currentUser && nicknameDraft.trim() && nicknameDraft.trim() !== (currentUser.customNickname || currentUser.name)) {
                  handleSaveNickname();
                }
                onClose();
              }}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-cyan-500/50 bg-cyan-500/20 hover:bg-cyan-500/30 px-2.5 py-1 text-xs font-semibold text-cyan-200 transition"
            >
              <Check className="w-3.5 h-3.5" />
              {t('common.save', undefined, locale)}
            </button>
            {currentUser && (
              <button
                type="button"
                onClick={handleLogoutClick}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-rose-500/40 bg-rose-950/40 hover:bg-rose-900/50 px-2.5 py-1 text-xs font-semibold text-rose-300 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label={t('common.close', undefined, locale)}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">

        {/* Unified Account Section */}
        <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <UserIcon className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                {locale === 'ja' ? 'アカウント情報' : locale === 'en' ? 'Account' : '계정 정보'}
              </span>
            </div>
          </div>

          {currentUser ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="truncate">{currentUser.email || currentUser.id}</span>
                {currentUser.isAdmin && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                    ADMIN
                  </span>
                )}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={nicknameDraft}
                  onChange={(e) => setNicknameDraft(e.target.value)}
                  placeholder={locale === 'ja' ? 'ニックネーム' : locale === 'en' ? 'Nickname' : '별칭 (닉네임)'}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={handleSaveNickname}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/50 bg-cyan-500/15 hover:bg-cyan-500/25 px-3 py-1.5 text-xs font-semibold text-cyan-200"
                >
                  <Check className="w-3.5 h-3.5" />
                  {locale === 'ja' ? '保存' : locale === 'en' ? 'Save' : '저장'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-400">
                {locale === 'ja'
                  ? 'ログインするとクラウド同期や釣果ログの共有が使えます。'
                  : locale === 'en'
                    ? 'Sign in to sync your spots and catch logs across devices.'
                    : '로그인하면 포인트·조과 기록을 클라우드에 안전하게 동기화할 수 있습니다.'}
              </p>
              <div className={config.homeRegion === 'KR' ? 'grid grid-cols-3 gap-1.5' : 'grid grid-cols-1'}>
                <button
                  type="button"
                  onClick={() => handleSocialLogin('google')}
                  className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 py-1.5 text-[11px] font-bold text-white transition"
                >
                  {config.homeRegion === 'KR'
                    ? 'Google'
                    : locale === 'ja'
                      ? 'Googleアカウントでログイン'
                      : locale === 'en'
                        ? 'Continue with Google'
                        : 'Google 계정으로 로그인'}
                </button>
                {config.homeRegion === 'KR' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleSocialLogin('kakao')}
                      className="rounded-lg border border-yellow-500/40 bg-yellow-400/90 hover:bg-yellow-300 py-1.5 text-[11px] font-bold text-slate-950 transition"
                    >
                      Kakao
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSocialLogin('naver')}
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/90 hover:bg-emerald-400 py-1.5 text-[11px] font-bold text-slate-950 transition"
                    >
                      Naver
                    </button>
                  </>
                )}
              </div>
              {authError && <p className="text-[11px] text-rose-400">{authError}</p>}
            </div>
          )}
        </div>

        {/* Region & Language */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <Globe className="w-3.5 h-3.5 text-cyan-400" />
              {t('config.region', undefined, locale)}
            </label>
            <select
              value={config.homeRegion}
              onChange={(e) => {
                const nextRegion = e.target.value as RegionCode;
                const nextManifest = COUNTRY_MANIFESTS[nextRegion];
                const nextLocale = DEFAULT_LOCALE_BY_REGION[nextRegion];
                const nextFavs =
                  config.favoriteSpeciesByRegion?.[nextRegion] ??
                  DEFAULT_FAVORITE_SPECIES_BY_REGION[nextRegion];
                update({
                  homeRegion: nextRegion,
                  uiLocale: nextLocale,
                  mapSecondaryLang: nextLocale,
                  mapProvider: nextManifest.allowedMapProviders[0],
                  unitOverrides: { ...nextManifest.unitPreset },
                  favoriteSpeciesByRegion: {
                    ...(config.favoriteSpeciesByRegion ?? {}),
                    [nextRegion]: [...nextFavs],
                  },
                });
                onUpdateFavorites?.([...nextFavs]);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-white"
            >
              <option value="KR">{t('onboarding.regionKr', undefined, locale)}</option>
              <option value="JP">{t('onboarding.regionJp', undefined, locale)}</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">
              {t('config.language', undefined, locale)}
            </label>
            <select
              value={config.uiLocale}
              onChange={(e) => {
                const nextLoc = e.target.value as UiLocale;
                update({ uiLocale: nextLoc, mapSecondaryLang: nextLoc });
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-white"
            >
              <option value="ko">한국어 (KO)</option>
              <option value="ja">日本語 (JA)</option>
              <option value="en">English (EN)</option>
            </select>
          </div>
        </div>

        {/* Easy / Expert Mode (국가 바로 아래 배치) */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-300">
            {t('config.uiMode', undefined, locale)}
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(['basic', 'expert'] as UiMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => update({ uiMode: mode })}
                className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                  config.uiMode === mode
                    ? 'border-cyan-400 bg-cyan-500/15 text-white'
                    : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode === 'basic'
                  ? t('config.uiModeBasic', undefined, locale)
                  : t('config.uiModeExpert', undefined, locale)}
              </button>
            ))}
          </div>
        </div>

        {/* 시작 위치 (이전 위치 / 가까운 포인트) */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-300">
            {pickLocaleText('시작 위치', '起動時の位置', 'Startup Location')}
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(['last_viewed', 'nearest_gps'] as StartupLocationMode[]).map((sm) => {
              const active = (config.startupLocationMode ?? 'last_viewed') === sm;
              return (
                <button
                  key={sm}
                  type="button"
                  onClick={() => update({ startupLocationMode: sm })}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? 'border-cyan-400 bg-cyan-500/15 text-white'
                      : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sm === 'last_viewed'
                    ? pickLocaleText('이전 위치', '前回の位置', 'Last Viewed')
                    : pickLocaleText('가까운 포인트', '最寄りポイント', 'Nearest Spot')}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-400">
            {(config.startupLocationMode ?? 'last_viewed') === 'last_viewed'
              ? pickLocaleText(
                  '앱을 열면 가장 마지막에 보았던 포인트로 이동합니다. (기본)',
                  '起動時に最後に表示したポイントへ移動します。（デフォルト）',
                  'Opens to the last spot you viewed. (Default)'
                )
              : pickLocaleText(
                  'GPS가 잡히면 현재 위치에서 가장 가까운 포인트를 자동으로 선택합니다.',
                  'GPS取得時に現在地から最も近いポイントを自動選択します。',
                  'Automatically selects the nearest spot once GPS is acquired.'
                )}
          </p>
        </div>

        {/* Map Provider (한국 선택 시에만 노출, 해외는 OSM 고정) */}
        {config.homeRegion === 'KR' && (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">
              {t('config.mapProvider', undefined, locale)}
            </label>
            <div className="flex flex-wrap gap-2">
              {allowedMaps.map((prov: MapProvider) => (
                <button
                  key={prov}
                  type="button"
                  onClick={() => update({ mapProvider: prov })}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold uppercase transition ${
                    config.mapProvider === prov
                      ? 'border-cyan-400 bg-cyan-500/15 text-white'
                      : 'border-slate-700 bg-slate-800 text-slate-400'
                  }`}
                >
                  {prov}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Units (5 region-dependent units) */}
        <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
          <div className="text-xs font-semibold text-slate-300">
            {t('config.units', undefined, locale)}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <div className="text-[11px] text-slate-400">{t('unit.wind', undefined, locale)}</div>
              <div className="flex flex-wrap gap-1.5">
                {(['ms', 'knot', 'kmh', 'mph'] as WindUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => update({ unitOverrides: { ...config.unitOverrides, windUnit: u } })}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                      activeWindUnit === u
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    {u === 'ms' ? 'm/s' : u}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-slate-400">{t('unit.current', undefined, locale)}</div>
              <div className="flex flex-wrap gap-1.5">
                {(['ms', 'knot', 'cms'] as CurrentUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => update({ unitOverrides: { ...config.unitOverrides, currentUnit: u } })}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                      activeCurrentUnit === u
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    {u === 'ms' ? 'm/s' : u}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-slate-400">{t('unit.weight', undefined, locale)}</div>
              <div className="flex flex-wrap gap-1.5">
                {(['g', 'oz', 'gou'] as WeightUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => update({ unitOverrides: { ...config.unitOverrides, weightUnit: u } })}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                      activeWeightUnit === u
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    {u === 'gou' ? '号' : u}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-slate-400">
                {t('unit.depth', undefined, locale)} / {t('unit.temp', undefined, locale)}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['m', 'ft'] as DepthUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => update({ unitOverrides: { ...config.unitOverrides, depthUnit: u } })}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                      activeDepthUnit === u
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    {u}
                  </button>
                ))}
                {(['C', 'F'] as TempUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => update({ unitOverrides: { ...config.unitOverrides, tempUnit: u } })}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                      activeTempUnit === u
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    °{u}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-slate-400">
                {locale === 'ja' ? '風向表記' : locale === 'en' ? 'Wind Dir Convention' : '풍향 표기 관행'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['from', 'to'] as DirectionConvention[]).map((conv) => (
                  <button
                    key={conv}
                    type="button"
                    onClick={() =>
                      update({ unitOverrides: { ...config.unitOverrides, windDirectionConvention: conv } })
                    }
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                      activeWindDirConv === conv
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    {conv === 'from'
                      ? (locale === 'ja' ? '吹いてくる方向 (From)' : locale === 'en' ? 'From (Met)' : '오는 방향 (From)')
                      : (locale === 'ja' ? '吹いていく方向 (To)' : locale === 'en' ? 'Toward (To)' : '가는 방향 (To)')}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-slate-400">
                {locale === 'ja' ? '流向表記' : locale === 'en' ? 'Current Dir Convention' : '조류 방향 관행'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['to', 'from'] as DirectionConvention[]).map((conv) => (
                  <button
                    key={conv}
                    type="button"
                    onClick={() =>
                      update({ unitOverrides: { ...config.unitOverrides, currentDirectionConvention: conv } })
                    }
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                      activeCurrentDirConv === conv
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    {conv === 'to'
                      ? (locale === 'ja' ? '流れる方向 (To)' : locale === 'en' ? 'Toward (Ocean)' : '가는 방향 (To)')
                      : (locale === 'ja' ? '流れてくる方向 (From)' : locale === 'en' ? 'From' : '오는 방향 (From)')}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 나의 관심 대상어종 (카드 없이 플랫 전개, 데이터 저장 및 백업 위 배치) */}
        <div className="space-y-2 border-t border-slate-800 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Heart className="w-3.5 h-3.5 text-rose-400" />
              <span>
                {locale === 'ja'
                  ? 'マイターゲット魚種'
                  : locale === 'en'
                    ? 'My Target Species'
                    : '나의 관심 대상어종'}
              </span>
            </div>
            <span className="text-[10px] font-mono text-slate-400">
              {config.homeRegion} · {activeFavorites.length}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {regionalSpeciesOptions.map((sp) => {
              const selected = activeFavorites.includes(sp.key);
              return (
                <button
                  key={sp.key}
                  type="button"
                  onClick={() => handleToggleFavoriteSpecies(sp.key)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    selected
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {selected ? '✓ ' : ''}{sp.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Storage & .exfish Backup */}
        <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
            {t('config.storage', undefined, locale)}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(['local_only', 'cloud_sync'] as StorageMode[]).map((sm) => (
              <button
                key={sm}
                type="button"
                onClick={() => update({ storageMode: sm })}
                className={`rounded-lg border px-2.5 py-2 text-xs font-semibold ${
                  config.storageMode === sm
                    ? 'border-emerald-400 bg-emerald-500/15 text-white'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {sm === 'local_only'
                  ? t('onboarding.storageLocal', undefined, locale)
                  : t('onboarding.storageCloud', undefined, locale)}
              </button>
            ))}
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={config.storageMode !== 'local_only'}
              onClick={handleExport}
              className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-semibold transition ${
                config.storageMode === 'local_only'
                  ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
                  : 'border-slate-800 bg-slate-900/50 text-slate-500 opacity-50 cursor-not-allowed'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              {t('config.exportBackup', undefined, locale)}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 py-2 text-xs font-semibold text-slate-200 transition"
            >
              <Upload className="w-3.5 h-3.5" />
              {config.storageMode === 'cloud_sync'
                ? pickLocaleText('백업 → Cloud 업로드', 'バックアップをCloudへ送信', 'Import to Cloud')
                : t('config.importBackup', undefined, locale)}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".exfish,application/json"
              className="hidden"
              onChange={handleImportFile}
            />
          </div>
          {config.storageMode === 'local_only' && (
            <button
              type="button"
              onClick={handleClearLocalData}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 py-1.5 text-xs font-semibold text-rose-300 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {pickLocaleText('Clear Local Data (로컬 데이터 전체 삭제)', 'ローカルデータを全削除', 'Clear Local Data')}
            </button>
          )}
          {statusMsg && <p className="text-[11px] text-cyan-300">{statusMsg}</p>}
          <p className="text-[10px] text-slate-400 pt-0.5 leading-relaxed">
            {pickLocaleText(
              '마커 구분: 타인 공개 ○ · 내 Cloud ⬡ · 내 Local □ (비공개 🔒 / 점선)',
              'マーカー区別: 公開 ○ ・ 自分のCloud ⬡ ・ Local □ (非公開 🔒 / 点線)',
              'Markers: Others Public ○ · My Cloud ⬡ · My Local □ (Private 🔒 / dashed)'
            )}
          </p>
        </div>

        {/* 지도 HUD 버튼 · 해안선 히트맵 · ML 보정 표시 설정 */}
        {(() => {
          const hud = normalizeMapHudConfig(config.mapHudConfig);
          const toggleHudBtn = (id: MapHudButtonId) => {
            update({
              mapHudConfig: {
                ...hud,
                visibleButtons: {
                  ...hud.visibleButtons,
                  [id]: !hud.visibleButtons[id],
                },
              },
            });
          };
          const hudBtnItems: Array<{ id: MapHudButtonId; label: string }> = [
            {
              id: 'coastalHeatmap',
              label: pickLocaleText('해안선 히트맵', '沿岸ヒートマップ', 'Coastal Heatmap'),
            },
            {
              id: 'windFlow',
              label: pickLocaleText('바람 흐름', '風の流れ', 'Wind Flow'),
            },
            {
              id: 'distanceMeasure',
              label: pickLocaleText('거리 측정', '距離測定', 'Distance Measure'),
            },
            ...(config.homeRegion === 'KR'
              ? [{ id: 'prohibitedZones' as MapHudButtonId, label: pickLocaleText('금지구역 작도', '禁止区域作図', 'Zone Draw') }]
              : []),
            ...(isStrictAdmin
              ? [
                  { id: 'haeroadEnc' as MapHudButtonId, label: pickLocaleText('해로드 ENC (Admin)', 'ENC海図 (Admin)', 'ENC Chart (Admin)') },
                  { id: 'othersPrivateSpots' as MapHudButtonId, label: pickLocaleText('타인 비공개 (Admin)', '他非公開 (Admin)', 'Private Spots (Admin)') },
                ]
              : []),
          ];
          const reachChoices: HeatmapReachOption[] = [50, 100, 150, 200, 300, 'tackle_cast'];
          const mlModes: Array<{ id: MlDisplayMode; label: string }> = [
            { id: 'shadow', label: pickLocaleText('Shadow 비교', 'Shadow比較', 'Shadow Compare') },
            { id: 'ml_primary', label: pickLocaleText('ML 우선', 'ML優先', 'ML Primary') },
            { id: 'off', label: pickLocaleText('끄기', 'オフ', 'Off') },
          ];
          return (
            <div className="space-y-3 rounded-xl border border-indigo-500/35 bg-indigo-950/15 p-3.5">
              <div className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5" />
                {pickLocaleText('지도 HUD · 해안선 히트맵 · ML 보정', '地図HUD・沿岸ヒートマップ・ML補正', 'Map HUD · Coastal Heatmap · ML')}
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-300">
                  {pickLocaleText('지도 우상단 표시 버튼', '地図右上の表示ボタン', 'Visible Map Toolbar Buttons')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {hudBtnItems.map((item) => {
                    const active = hud.visibleButtons[item.id];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleHudBtn(item.id)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                          active
                            ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                            : 'border-slate-700 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {active ? '✓ ' : ''}{item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-300">
                  {pickLocaleText('해안선 히트맵 기본 도달 반경', '沿岸ヒートマップ基本到達幅', 'Default Coastal Heatmap Reach')}
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {reachChoices.map((opt) => (
                    <button
                      key={String(opt)}
                      type="button"
                      onClick={() => update({ mapHudConfig: { ...hud, heatmapReachM: opt } })}
                      className={`rounded-lg py-1 text-[11px] font-bold transition ${
                        hud.heatmapReachM === opt
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {opt === 'tackle_cast' ? pickLocaleText('채비', '飛距離', 'Cast') : `${opt}m`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-300">
                  {pickLocaleText('ML 보정 표시 모드', 'ML補正表示モード', 'ML Residual Display Mode')}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {mlModes.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => update({ mapHudConfig: { ...hud, mlDisplayMode: m.id } })}
                      className={`rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                        hud.mlDisplayMode === m.id
                          ? 'border-indigo-400 bg-indigo-500/25 text-indigo-100'
                          : 'border-slate-700 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}

        {/* 관리자(paedros@gmail.com) 전용 원격 디버그 도구 (Eruda + Tailscale/Webhook 로그 전송) */}
        {isStrictAdmin && (
          <div className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-950/20 p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <Bug className="w-3.5 h-3.5" />
                {pickLocaleText('원격 디버그 도구 (Admin · Tailscale)', 'リモートデバッグ (Admin)', 'Remote Debug Tools (Admin)')}
              </span>
              <span className="text-[10px] font-mono text-amber-200/80 whitespace-nowrap shrink-0">
                {pickLocaleText(`로그 ${debugLogCount}건`, `ログ ${debugLogCount}件`, `${debugLogCount} logs`)}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2">
              <div>
                <div className="text-xs font-semibold text-slate-200">Eruda 인앱 DevTools</div>
                <div className="text-[10px] text-slate-400">
                  {pickLocaleText('모바일 웹/APK 화면 안에서 Console · Network · Storage 확인', '端末内でConsole/Networkを確認', 'In-app Console / Network / Storage')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !erudaOn;
                  setErudaOn(next);
                  setErudaEnabled(next);
                  setDebugMsg(next ? 'Eruda 콘솔 활성화됨 (우하단 버튼 확인)' : 'Eruda 콘솔 비활성화됨');
                }}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  erudaOn
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                }`}
              >
                {erudaOn ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-semibold text-slate-300">
                {pickLocaleText('에러 자동 전송 Webhook URL (Tailscale/Discord/서버 선택)', 'エラー自動送信 Webhook URL', 'Error Webhook URL (optional)')}
              </label>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={debugWebhook}
                  onChange={(e) => setDebugWebhook(e.target.value)}
                  onBlur={() => setDebugWebhookUrl(debugWebhook)}
                  placeholder="http://100.118.113.31:9099/log"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-mono text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={async () => {
                    setDebugWebhookUrl(debugWebhook);
                    const testEntry = recordRemoteDebugLog('info', 'admin.test', 'Tailscale remote debug ping');
                    setDebugLogCount(readRemoteDebugLogs().length);
                    if (!debugWebhook.trim()) {
                      setDebugMsg('URL이 비어 있어 로컬 로그에만 기록했습니다.');
                      return;
                    }
                    const ok = await postDebugWebhook([testEntry], debugWebhook.trim());
                    setDebugMsg(ok ? 'Webhook 테스트 전송 성공' : 'Webhook 전송 실패 (Tailscale 연결·CORS 확인)');
                  }}
                  className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  {pickLocaleText('테스트', 'テスト', 'Test')}
                </button>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  const text = formatDebugLogsForCopy();
                  try {
                    await navigator.clipboard.writeText(text);
                    setDebugMsg('에러 로그를 클립보드에 복사했습니다.');
                  } catch {
                    setDebugMsg('복사 실패 — Eruda 콘솔에서 확인하세요.');
                  }
                }}
                className="flex-1 flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
              >
                <Copy className="w-3 h-3" />
                {pickLocaleText('최근 로그 복사', 'ログをコピー', 'Copy Logs')}
              </button>
              <button
                type="button"
                onClick={() => {
                  clearRemoteDebugLogs();
                  setDebugLogCount(0);
                  setDebugMsg('로컬 디버그 로그를 비웠습니다.');
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-slate-300 hover:bg-slate-700"
              >
                <Trash2 className="w-3 h-3" />
                {pickLocaleText('비우기', '消去', 'Clear')}
              </button>
            </div>
            {debugMsg && <p className="text-[11px] text-amber-200">{debugMsg}</p>}
          </div>
        )}

        {/* NFR Data Credits */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 space-y-1">
          <div className="text-[11px] font-semibold text-slate-300">
            {t('config.credits', undefined, locale)}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-400">
            {t('config.creditsBody', undefined, locale)}
          </p>
        </div>
        </div>
      </div>
    </div>
  );
};
