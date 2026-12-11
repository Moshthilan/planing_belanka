import { useSyncExternalStore } from 'react';

/** True while the media query matches, e.g. useMediaQuery('(max-width: 760px)'). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Phone-sized screens: matches the 760px breakpoint in styles.css. */
export const useIsNarrow = () => useMediaQuery('(max-width: 760px)');
