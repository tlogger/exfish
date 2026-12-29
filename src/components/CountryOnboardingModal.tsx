import React from 'react';
import { Globe, ShieldCheck, HardDrive, Cloud } from 'lucide-react';
import {
  COUNTRY_MANIFESTS,
  DEFAULT_LOCALE_BY_REGION,
  enforceMapProviderForRegion,
  type AppConfigV2,
  type RegionCode,
  type StorageMode,
} from '../core/config/countryManifest';
import { t, type I18nKey } from '../i18n';

const REGION_LABEL_KEY: Record<RegionCode, I18nKey> = {
  KR: 'onboarding.regionKr',
  JP: 'onboarding.regionJp',
};

interface CountryOnboardingModalProps {
  isOpen: boolean;
  initialConfig: AppConfigV2;
  onComplete: (nextConfig: AppConfigV2) => void;
}

export const CountryOnboardingModal: React.FC<CountryOnboardingModalProps> = ({
  isOpen,
  initialConfig,
  onComplete,
}) => {
  const [region, setRegion] = React.useState<RegionCode>(initialConfig.homeRegion);
  const [storageMode, setStorageMode] = React.useState<StorageMode>(initialConfig.storageMode);

  if (!isOpen) return null;

  const manifest = COUNTRY_MANIFESTS[region];
  const locale = DEFAULT_LOCALE_BY_REGION[region];

  const handleConfirm = () => {
    onComplete({
      ...initialConfig,
      onboarded: true,
      homeRegion: region,
      uiLocale: locale,
      mapSecondaryLang: locale,
      mapProvider: enforceMapProviderForRegion(manifest.allowedMapProviders[0], region),
      storageMode,
      unitOverrides: { ...manifest.unitPreset },
    });
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-700/80 bg-slate-900 p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
            <Globe className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">{t('onboarding.title', undefined, locale)}</h2>
            <p className="text-xs text-slate-400">{t('onboarding.subtitle', undefined, locale)}</p>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-300">
            {t('onboarding.regionLabel', undefined, locale)}
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            {(['KR', 'JP'] as RegionCode[]).map((code) => {
              const active = region === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setRegion(code)}
                  className={`rounded-xl border px-3 py-3 text-left transition ${
                    active
                      ? 'border-cyan-400 bg-cyan-500/15 text-white'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <div className="text-sm font-bold">
                    {t(REGION_LABEL_KEY[code], undefined, locale)}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500">{t('onboarding.comingSoon', undefined, locale)}</p>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-300">
            {t('onboarding.storageLabel', undefined, locale)}
          </label>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setStorageMode('local_only')}
              className={`w-full rounded-xl border p-3 text-left transition ${
                storageMode === 'local_only'
                  ? 'border-emerald-400 bg-emerald-500/10 text-white'
                  : 'border-slate-700 bg-slate-800/50 text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <HardDrive className="w-4 h-4 text-emerald-400" />
                {t('onboarding.storageLocal', undefined, locale)}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                {t('onboarding.storageLocalDesc', undefined, locale)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setStorageMode('cloud_sync')}
              className={`w-full rounded-xl border p-3 text-left transition ${
                storageMode === 'cloud_sync'
                  ? 'border-cyan-400 bg-cyan-500/10 text-white'
                  : 'border-slate-700 bg-slate-800/50 text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <Cloud className="w-4 h-4 text-cyan-400" />
                {t('onboarding.storageCloud', undefined, locale)}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                {t('onboarding.storageCloudDesc', undefined, locale)}
              </p>
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200/90 flex gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 text-amber-300 mt-0.5" />
          <span>{t('onboarding.itpNotice', undefined, locale)}</span>
        </div>

        <button
          type="button"
          onClick={handleConfirm}
          className="w-full rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold py-3 text-sm transition shadow-lg shadow-cyan-500/20"
        >
          {t('onboarding.start', undefined, locale)}
        </button>
      </div>
    </div>
  );
};
