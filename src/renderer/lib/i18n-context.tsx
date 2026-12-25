import { createContext, type ComponentChildren } from 'preact';
import { useContext, useMemo } from 'preact/hooks';
import { t as translate, type AppLocale, type TranslationKey } from '../../shared/i18n';
import { formatNumber } from '../../shared/utils';

export interface I18nContextValue {
  locale: AppLocale;
  t: (key: TranslationKey, params?: Readonly<Record<string, string | number>>) => string;
  formatNum: (value: unknown) => string;
}

const DEFAULT_VALUE: I18nContextValue = {
  locale: 'es',
  t: (key, params) => translate('es', key, params),
  formatNum: (value) => formatNumber(value, 'es')
};

const I18nContext = createContext<I18nContextValue>(DEFAULT_VALUE);

export function I18nProvider({
  locale,
  children
}: {
  locale: AppLocale;
  children: ComponentChildren;
}) {
  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      t: (key, params) => translate(locale, key, params),
      formatNum: (val) => formatNumber(val, locale)
    }),
    [locale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
