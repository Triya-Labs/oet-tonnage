import { useEffect, useSyncExternalStore } from 'react';
import { resolveTheme, useUiStore, type ResolvedTheme } from '../store/ui';

const QUERY = '(prefers-color-scheme: dark)';

function subscribe(onChange: () => void): () => void {
  const mql = window.matchMedia(QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

/** Whether the OS asks for dark; re-renders when it changes. */
export function useSystemPrefersDark(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}

/** Resolves the theme preference and writes it to <html data-theme> (tokens.css keys off it). */
export function useApplyTheme(): ResolvedTheme {
  const pref = useUiStore((s) => s.theme);
  const systemDark = useSystemPrefersDark();
  const theme = resolveTheme(pref, systemDark);
  useEffect(() => {
    document.documentElement.dataset['theme'] = theme;
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg || '#ffffff');
  }, [theme]);
  return theme;
}
