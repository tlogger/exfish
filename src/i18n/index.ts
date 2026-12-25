import { ko, type I18nKey } from './ko';
import { ja } from './ja';
import { en } from './en';
import { getCachedAppConfig } from '../core/config/appConfigStore';
import type { UiLocale } from '../core/config/countryManifest';

export type { I18nKey };

const DICTS: Record<UiLocale, Record<I18nKey, string>> = { ko, ja, en };

export function t(
  key: I18nKey,
  params?: Record<string, string | number>,
  localeOverride?: UiLocale
): string {
  const locale: UiLocale = localeOverride ?? getCachedAppConfig().uiLocale ?? 'ko';
  const dict = DICTS[locale] ?? ko;
  let template = dict[key] ?? ko[key] ?? key;

  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return template;
}

export function useI18n(localeOverride?: UiLocale) {
  const locale: UiLocale = localeOverride ?? getCachedAppConfig().uiLocale ?? 'ko';
  return {
    locale,
    t: (key: I18nKey, params?: Record<string, string | number>) => t(key, params, locale),
  };
}
