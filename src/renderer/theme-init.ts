import type { ResolvedTheme } from '../shared/types';
import { isNightTime } from '../shared/utils';

const THEME_STORAGE_KEY = 'tiktato.theme';
const LANG_STORAGE_KEY = 'tiktato.lang';

export function resolveInitialTheme(
  preference: string | null | undefined,
  date: Date = new Date()
): ResolvedTheme {
  if (preference === 'light' || preference === 'dark') {
    return preference;
  }
  return isNightTime(date) ? 'dark' : 'light';
}

if (typeof document !== 'undefined') {
  let preference = '';
  let savedLang = '';
  try {
    preference = localStorage.getItem(THEME_STORAGE_KEY) || '';
    savedLang = localStorage.getItem(LANG_STORAGE_KEY) || '';
  } catch {
    preference = '';
    savedLang = '';
  }
  document.documentElement.dataset.theme = resolveInitialTheme(preference);
  if (savedLang === 'es' || savedLang === 'en' || savedLang === 'pt') {
    document.documentElement.lang = savedLang;
  }
}
