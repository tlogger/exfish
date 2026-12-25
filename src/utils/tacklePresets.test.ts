import { describe, it, expect, beforeEach } from 'vitest';
import {
  deleteTacklePreset,
  formatPresetComboLabel,
  loadTacklePresetStore,
  MAX_TACKLE_PRESETS,
  resetMemoryPresetStoreForTest,
  saveCurrentRigAsPreset,
  selectTacklePreset,
  TACKLE_PRESETS_STORAGE_KEY,
} from './tacklePresets';
import { getSavedTackleConfig } from './tackleCalibration';

describe('tacklePresets (localStorage multi-preset)', () => {
  beforeEach(() => {
    resetMemoryPresetStoreForTest();
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TACKLE_PRESETS_STORAGE_KEY);
    }
  });

  it('initializes default preset, caps store at MAX_TACKLE_PRESETS (8), and supports deletion', () => {
    const initial = loadTacklePresetStore();
    expect(initial.presets.length).toBe(1);

    for (let i = 1; i <= 10; i++) {
      saveCurrentRigAsPreset(`채비 ${i}`);
    }
    const store = loadTacklePresetStore();
    expect(store.presets.length).toBeLessThanOrEqual(MAX_TACKLE_PRESETS);

    const targetId = store.presets[0].id;
    const selected = selectTacklePreset(targetId);
    expect(selected).not.toBeNull();

    const afterDelete = deleteTacklePreset(targetId);
    expect(afterDelete.presets.some((p) => p.id === targetId)).toBe(false);
  });

  it('formats preset combo labels as Rod / Length / PE across ko/ja/en', () => {
    const base = getSavedTackleConfig();
    const lureRig = { ...base, rodType: 'LURE' as const, rodPower: 'ML' as const, rodLengthM: 2.6, peLineSize: 0.8 };
    expect(formatPresetComboLabel(lureRig, 'ko')).toBe('루어 ML / 2.6m / PE 0.8호');
    expect(formatPresetComboLabel(lureRig, 'ja')).toBe('ルアー ML / 2.6m / PE 0.8号');
    expect(formatPresetComboLabel(lureRig, 'en')).toBe('Lure ML / 2.6m / PE #0.8');

    const surfRig = { ...base, rodType: 'SURF' as const, rodPower: 'SURF' as const, rodLengthM: 4.2, peLineSize: 2.0 };
    expect(formatPresetComboLabel(surfRig, 'ko')).toBe('원투 / 4.2m / PE 2.0호');
    expect(formatPresetComboLabel(surfRig, 'ja')).toBe('投げ竿 / 4.2m / PE 2.0号');
    expect(formatPresetComboLabel(surfRig, 'en')).toBe('Surf / 4.2m / PE #2.0');
  });
});
