import type { ResolvedTheme } from '../shared/types';
import { isNightTime } from '../shared/utils';

const THEME_STORAGE_KEY = 'tiktato.theme';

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
  try {
    preference = localStorage.getItem(THEME_STORAGE_KEY) || '';
  } catch {
    preference = '';
  }
  document.documentElement.dataset.theme = resolveInitialTheme(preference);
}
