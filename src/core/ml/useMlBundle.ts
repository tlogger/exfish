import React from 'react';
import { loadMlModelBundle } from './modelLoader';
import type { ExFishMlBundle } from './types';

let sharedBundlePromise: Promise<ExFishMlBundle | null> | null = null;
let sharedBundleValue: ExFishMlBundle | null | undefined;

export function getSharedMlBundle(): Promise<ExFishMlBundle | null> {
  if (sharedBundleValue !== undefined) {
    return Promise.resolve(sharedBundleValue);
  }
  if (!sharedBundlePromise) {
    sharedBundlePromise = loadMlModelBundle().then((bundle) => {
      sharedBundleValue = bundle;
      return bundle;
    });
  }
  return sharedBundlePromise;
}

export function useMlBundle(enabled = true): {
  bundle: ExFishMlBundle | null;
  isLoading: boolean;
} {
  const [bundle, setBundle] = React.useState<ExFishMlBundle | null>(
    sharedBundleValue ?? null
  );
  const [isLoading, setIsLoading] = React.useState<boolean>(
    enabled && sharedBundleValue === undefined
  );

  React.useEffect(() => {
    if (!enabled) {
      setIsLoading(false);
      return;
    }
    if (sharedBundleValue !== undefined) {
      setBundle(sharedBundleValue);
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    getSharedMlBundle().then((loaded) => {
      if (cancelled) return;
      setBundle(loaded);
      setIsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { bundle, isLoading };
}
