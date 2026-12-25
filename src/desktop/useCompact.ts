import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 820px)';
const media = () => (typeof matchMedia === 'function' ? matchMedia(QUERY) : null);

/** Phones and small tablets show one app at a time instead of overlapping windows. */
export const useCompact = (): boolean =>
  useSyncExternalStore(
    (cb) => {
      const m = media();
      m?.addEventListener('change', cb);
      return () => m?.removeEventListener('change', cb);
    },
    () => media()?.matches ?? false,
  );
