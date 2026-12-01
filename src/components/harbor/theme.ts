'use client';

// Light and dark. The theme is `data-theme` on <html> (app/globals.css), kept in localStorage and
// set before first paint by THEME_BOOT in app/layout.tsx.

import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

const KEY = 'hb-theme';

/** Runs in <head>, before anything is painted. */
export const THEME_BOOT = `try{if(localStorage.getItem('${KEY}')==='dark')document.documentElement.setAttribute('data-theme','dark')}catch(e){}`;

const read = (): Theme => (typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

/** The current theme, following changes made anywhere. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>('light');

  useEffect(() => {
    setTheme(read());
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  const toggle = useCallback(() => {
    const next: Theme = read() === 'dark' ? 'light' : 'dark';
    if (next === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem(KEY, next); } catch { /* private mode */ }
  }, []);

  return [theme, toggle];
}
