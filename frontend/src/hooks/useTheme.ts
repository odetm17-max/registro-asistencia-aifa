import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

/** Clave de persistencia (debe coincidir con el script previo al render en index.html). */
export const THEME_STORAGE_KEY = 'cargo_admin_theme';

const TRANSITION_CLASS = 'theme-transition';
const TRANSITION_MS = 260;

function readStoredTheme(): ThemeMode | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function systemTheme(): ThemeMode {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function initialTheme(): ThemeMode {
  const fromDom = document.documentElement.getAttribute('data-theme');
  if (fromDom === 'light' || fromDom === 'dark') return fromDom;
  return readStoredTheme() ?? systemTheme();
}

let transitionTimer: number | undefined;

function applyTheme(theme: ThemeMode, animate: boolean) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add(TRANSITION_CLASS);
    window.clearTimeout(transitionTimer);
    transitionTimer = window.setTimeout(
      () => root.classList.remove(TRANSITION_CLASS),
      TRANSITION_MS,
    );
  }
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
}

/**
 * Tema claro/oscuro del panel administrativo.
 * - Persiste la elección explícita en localStorage.
 * - Sin elección explícita, sigue la preferencia del sistema (y sus cambios).
 */
export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(initialTheme);

  // Solo en el montaje: sincroniza el atributo por si el script previo no corrió.
  useEffect(() => {
    applyTheme(initialTheme(), false);
  }, []);

  useEffect(() => {
    if (!window.matchMedia) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      if (readStoredTheme()) return;
      const next: ThemeMode = event.matches ? 'dark' : 'light';
      applyTheme(next, true);
      setThemeState(next);
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  // Mantiene sincronizadas varias instancias del hook (p. ej. dos toggles en pantalla).
  useEffect(() => {
    const observer = new MutationObserver(() => {
      const current = document.documentElement.getAttribute('data-theme');
      if (current === 'light' || current === 'dark') setThemeState(current);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* almacenamiento no disponible: se aplica solo en la sesión */
    }
    applyTheme(next, true);
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(
      document.documentElement.getAttribute('data-theme') === 'dark'
        ? 'light'
        : 'dark',
    );
  }, [setTheme]);

  return { theme, setTheme, toggleTheme };
}
