import { describe, expect, it } from 'vitest';
import { isSpotOwnedByUser, resolveSpotMarkerVariant } from './spotMarkerStyle';

describe('resolveSpotMarkerVariant', () => {
  it('renders other user cloud public spots as solid-white circle without lock', () => {
    const v = resolveSpotMarkerVariant(
      { user_id: 'other-user', is_public: true, storage_origin: 'cloud' },
      'google_me',
      false
    );
    expect(v).toEqual({
      shape: 'circle',
      borderStyle: 'solid-white',
      showLockBadge: false,
      category: 'other_cloud_public',
    });
  });

  it('renders my cloud public spots as solid-white hexagon without lock', () => {
    const v = resolveSpotMarkerVariant(
      { user_id: 'google_me', is_public: true, storage_origin: 'cloud' },
      'google_me',
      false
    );
    expect(v).toEqual({
      shape: 'hexagon',
      borderStyle: 'solid-white',
      showLockBadge: false,
      category: 'my_cloud_public',
    });
  });

  it('renders my cloud private spots as solid-white hexagon with lock badge', () => {
    const v = resolveSpotMarkerVariant(
      { user_id: 'google_me', is_public: false, storage_origin: 'cloud' },
      'google_me',
      false
    );
    expect(v).toEqual({
      shape: 'hexagon',
      borderStyle: 'solid-white',
      showLockBadge: true,
      category: 'my_cloud_private',
    });
  });

  it('renders my local public spots as solid-white square without lock', () => {
    const v = resolveSpotMarkerVariant(
      { user_id: 'user-me', is_public: true, storage_origin: 'local' },
      null,
      false
    );
    expect(v).toEqual({
      shape: 'square',
      borderStyle: 'solid-white',
      showLockBadge: false,
      category: 'my_local_public',
    });
  });

  it('renders my local private spots as dashed-white square with lock badge', () => {
    const v = resolveSpotMarkerVariant(
      { user_id: 'google_me', is_public: false, storage_origin: 'local' },
      'google_me',
      false
    );
    expect(v).toEqual({
      shape: 'square',
      borderStyle: 'dashed-white',
      showLockBadge: true,
      category: 'my_local_private',
    });
  });

  it('renders other user cloud private spots for admin as solid-purple square with lock badge', () => {
    const v = resolveSpotMarkerVariant(
      { user_id: 'kakao_other', is_public: false, storage_origin: 'cloud' },
      'google_admin',
      true
    );
    expect(v).toEqual({
      shape: 'square',
      borderStyle: 'solid-purple',
      showLockBadge: true,
      category: 'admin_other_cloud_private',
    });
  });

  it('treats user-me as owned even when logged out', () => {
    expect(isSpotOwnedByUser({ user_id: 'user-me', storage_origin: 'cloud' }, null)).toBe(true);
    expect(isSpotOwnedByUser({ user_id: 'other', storage_origin: 'cloud' }, null)).toBe(false);
    expect(isSpotOwnedByUser({ user_id: 'other', storage_origin: 'local' }, null)).toBe(true);
  });
});
