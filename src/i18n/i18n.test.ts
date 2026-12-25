import { describe, it, expect } from 'vitest';
import { t } from './index';
import { ko } from './ko';
import { ja } from './ja';
import { en } from './en';
import { formatCurrent, formatDepth, formatTemp, formatWeight, formatWind, JAPAN_SINKER_GRAMS } from '../utils/unitFormatter';

describe('i18n (ko/ja/en) & unitFormatter', () => {
  it('maintains 100% key parity across ko, ja, and en without Lee Shore jargon', () => {
    const koKeys = Object.keys(ko).sort();
    expect(Object.keys(ja).sort()).toEqual(koKeys);
    expect(Object.keys(en).sort()).toEqual(koKeys);

    const allValues = [...Object.values(ko), ...Object.values(ja), ...Object.values(en)].join(' ');
    expect(allValues).not.toContain('Lee Shore');
  });

  it('interpolates parameters cleanly in ko, ja, and en', () => {
    expect(t('reason.WIND_TAIL', { wind: '3.2 m/s' }, 'ko')).toBe('등바람 · 바람 차폐 양호 (3.2 m/s)');
    expect(t('reason.WIND_TAIL', { wind: '3.2 m/s' }, 'ja')).toBe('追い風・風裏良好 (3.2 m/s)');
    expect(t('reason.WIND_TAIL', { wind: '3.2 m/s' }, 'en')).toBe('Wind-Shelter / Tailwind (3.2 m/s)');
    expect(t('catch.blank', undefined, 'ja')).toBe('ボウズ (釣果なし)');
  });

  it('formats wind, current, weight, depth, temperature and JP sinker table', () => {
    expect(formatWind(10, 'mph')).toBe('22.4 mph');
    expect(formatWind(5, 'ms')).toBe('5.0 m/s');
    expect(formatCurrent(1, 'knot')).toBe('1.9 kt');
    expect(formatWeight(28.3495, 'oz')).toBe('1.00 oz');
    expect(formatDepth(10, 'ft')).toBe('32.8 ft');
    expect(formatTemp(20, 'F')).toBe('68.0°F');
    expect(JAPAN_SINKER_GRAMS['3B']).toBe(0.95);
    expect(JAPAN_SINKER_GRAMS['1号']).toBe(3.75);
  });
});
