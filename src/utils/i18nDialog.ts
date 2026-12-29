import { getCachedAppConfig } from '../core/config/appConfigStore';

export function pickLocaleText(ko: string, ja: string, en: string): string {
  const locale = getCachedAppConfig().uiLocale ?? 'ko';
  if (locale === 'ja') return ja;
  if (locale === 'en') return en;
  return ko;
}
