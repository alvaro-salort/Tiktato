import { en } from './i18n/en';
import { es, type TranslationKey, type Translations } from './i18n/es';
import { pt } from './i18n/pt';

export type { TranslationKey, Translations };

export type LanguagePreference = 'auto' | 'es' | 'en' | 'pt';
export type AppLocale = 'es' | 'en' | 'pt';

export const SUPPORTED_LOCALES: readonly AppLocale[] = ['es', 'en', 'pt'] as const;

export const DICTIONARIES: Readonly<Record<AppLocale, Translations>> = {
  es,
  en,
  pt
};

export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  const clean = String(value ?? '').trim().toLowerCase();
  if (clean === 'es' || clean === 'en' || clean === 'pt' || clean === 'auto') {
    return clean;
  }
  return 'auto';
}

export function resolveLanguagePreference(
  pref: LanguagePreference | string | null | undefined,
  systemLocale?: string
): AppLocale {
  const clean = String(pref ?? '').trim().toLowerCase();
  if (clean === 'es' || clean === 'en' || clean === 'pt') {
    return clean;
  }
  let raw = '';
  try {
    raw = String(systemLocale || Intl.DateTimeFormat().resolvedOptions().locale || '').trim();
  } catch {
    raw = '';
  }
  if (/^es(?:[-_]|$)/i.test(raw)) return 'es';
  if (/^pt(?:[-_]|$)/i.test(raw)) return 'pt';
  return 'en';
}

export function toBcp47Locale(locale: AppLocale | string | undefined): string {
  const clean = String(locale || '').trim().toLowerCase();
  if (clean === 'es' || clean.startsWith('es-') || clean.startsWith('es_')) return 'es-ES';
  if (clean === 'pt' || clean.startsWith('pt-') || clean.startsWith('pt_')) return 'pt-BR';
  if (clean === 'en' || clean.startsWith('en-') || clean.startsWith('en_')) return 'en-US';
  return clean || 'es-ES';
}

export function localeFromVoiceLanguage(
  voiceLanguage: string | undefined,
  fallback: AppLocale = 'es'
): AppLocale {
  const raw = String(voiceLanguage || '').trim().toLowerCase();
  if (raw.startsWith('es')) return 'es';
  if (raw.startsWith('pt')) return 'pt';
  if (raw.startsWith('en')) return 'en';
  return fallback;
}

export function t(
  locale: AppLocale | undefined,
  key: TranslationKey,
  params?: Readonly<Record<string, string | number>>
): string {
  const dict = (locale && DICTIONARIES[locale]) || es;
  let template = dict[key] ?? es[key] ?? key;
  if (!params) return template;
  for (const [paramKey, paramValue] of Object.entries(params)) {
    template = template.replaceAll(`{${paramKey}}`, String(paramValue ?? ''));
  }
  return template;
}

export interface LocalizedBuiltinSound {
  id:
    | 'builtin:coin'
    | 'builtin:chime'
    | 'builtin:pop'
    | 'builtin:sparkle'
    | 'builtin:horn'
    | 'builtin:drum';
  name: string;
  description: string;
}

const BUILTIN_KEYS: readonly {
  id: LocalizedBuiltinSound['id'];
  nameKey: TranslationKey;
  descKey: TranslationKey;
}[] = [
  { id: 'builtin:coin', nameKey: 'sound.coin.name', descKey: 'sound.coin.desc' },
  { id: 'builtin:chime', nameKey: 'sound.chime.name', descKey: 'sound.chime.desc' },
  { id: 'builtin:pop', nameKey: 'sound.pop.name', descKey: 'sound.pop.desc' },
  { id: 'builtin:sparkle', nameKey: 'sound.sparkle.name', descKey: 'sound.sparkle.desc' },
  { id: 'builtin:horn', nameKey: 'sound.horn.name', descKey: 'sound.horn.desc' },
  { id: 'builtin:drum', nameKey: 'sound.drum.name', descKey: 'sound.drum.desc' }
];

export function getLocalizedBuiltinSounds(locale: AppLocale = 'es'): LocalizedBuiltinSound[] {
  return BUILTIN_KEYS.map((item) => ({
    id: item.id,
    name: t(locale, item.nameKey),
    description: t(locale, item.descKey)
  }));
}

export function getBuiltinSoundMeta(
  id: string,
  locale: AppLocale = 'es'
): LocalizedBuiltinSound | null {
  const entry = BUILTIN_KEYS.find((item) => item.id === id);
  if (!entry) return null;
  return {
    id: entry.id,
    name: t(locale, entry.nameKey),
    description: t(locale, entry.descKey)
  };
}
