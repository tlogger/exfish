import React from 'react';
import { X, Download, Upload, Sliders, Globe, HardDrive } from 'lucide-react';
import {
  COUNTRY_MANIFESTS,
  DEFAULT_LOCALE_BY_REGION,
  enforceMapProviderForRegion,
  type AppConfigV2,
  type DepthUnit,
  type DirectionConvention,
  type RegionCode,
  type StorageMode,
  type TempUnit,
  type UiLocale,
  type UiMode,
  type WeightUnit,
} from '../core/config/countryManifest';
import { exportExFishBackup, importExFishBackup } from '../core/storage/localPrivateStore';
import type { CurrentUnit, MapProvider, WindUnit } from '../types';
import { t } from '../i18n';

interface ConfigModalProps {
  isOpen: boolean;
  config: AppConfigV2;
  onChangeConfig: (next: AppConfigV2) => void;
  onClose: () => void;
}

export const ConfigModal: React.FC<ConfigModalProps> = ({
  isOpen,
  config,
  onChangeConfig,
  onClose,
}) => {
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const locale = config.uiLocale;
  const manifest = COUNTRY_MANIFESTS[config.homeRegion];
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

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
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
    <div className="fixed inset-0 z-[180] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2 text-white font-bold text-base">
            <Sliders className="w-4 h-4 text-cyan-400" />
            {t('config.title', undefined, locale)}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label={t('common.close', undefined, locale)}
          >
            <X className="w-4 h-4" />
          </button>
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
                update({
                  homeRegion: nextRegion,
                  uiLocale: nextLocale,
                  mapSecondaryLang: nextLocale,
                  mapProvider: nextManifest.allowedMapProviders[0],
                  unitOverrides: { ...nextManifest.unitPreset },
                });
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

        {/* Basic / Expert Mode (All Regions) */}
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

        {/* Map Provider */}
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
          {allowedMaps.length === 1 && (
            <p className="text-[11px] text-slate-400">{t('config.mapLockedOsm', undefined, locale)}</p>
          )}
        </div>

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
                    {u}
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
                    {u}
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
              onClick={handleExport}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 py-2 text-xs font-semibold text-slate-200"
            >
              <Download className="w-3.5 h-3.5" />
              {t('config.exportBackup', undefined, locale)}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 py-2 text-xs font-semibold text-slate-200"
            >
              <Upload className="w-3.5 h-3.5" />
              {t('config.importBackup', undefined, locale)}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".exfish,application/json"
              className="hidden"
              onChange={handleImportFile}
            />
          </div>
          {statusMsg && <p className="text-[11px] text-cyan-300">{statusMsg}</p>}
        </div>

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
  );
};
