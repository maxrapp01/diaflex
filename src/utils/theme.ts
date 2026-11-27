export type ColorSchemePreference = 'light dark' | 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';

function getMeta(): HTMLMetaElement | null {
  return document.querySelector('meta[name="color-scheme"]');
}

export function getStoredScheme(): 'light' | 'dark' | null {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

export function getSystemScheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getEffectiveScheme(): 'light' | 'dark' {
  return getStoredScheme() ?? getSystemScheme();
}

export function applyMetaScheme(stored: 'light' | 'dark' | null): void {
  const meta = getMeta();
  if (meta) {
    meta.content = stored ?? 'light dark';
  }
  if (stored === 'light' || stored === 'dark') {
    document.documentElement.dataset.theme = stored;
  } else {
    delete document.documentElement.dataset.theme;
  }
}

const THEME_EVENT = 'diaflex-theme-change';

/**
 * Two-state dark mode toggle following modern-web-guidance:
 * Switches to the opposite of the currently rendered scheme.
 * Stores literal override when diverging from OS preference;
 * removes stored value when reverting back to match OS preference.
 */
export function toggleColorScheme(): 'light' | 'dark' {
  const rendered = getEffectiveScheme();
  const target: 'light' | 'dark' = rendered === 'dark' ? 'light' : 'dark';
  const system = getSystemScheme();

  try {
    if (target !== system) {
      localStorage.setItem(STORAGE_KEY, target);
      applyMetaScheme(target);
    } else {
      localStorage.removeItem(STORAGE_KEY);
      applyMetaScheme(null);
    }
  } catch {
    applyMetaScheme(target !== system ? target : null);
  }
  window.dispatchEvent(new Event(THEME_EVENT));
  return target;
}

export function subscribeColorScheme(onChange: () => void): () => void {
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      applyMetaScheme(getStoredScheme());
      onChange();
    }
  };
  const onLocal = () => onChange();
  const onMedia = () => onChange();
  window.addEventListener('storage', onStorage);
  window.addEventListener(THEME_EVENT, onLocal);
  mql.addEventListener('change', onMedia);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(THEME_EVENT, onLocal);
    mql.removeEventListener('change', onMedia);
  };
}
