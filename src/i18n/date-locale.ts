import { enUS } from 'date-fns/locale';
import type { Locale } from 'date-fns';

const dateLocales: Record<string, Locale> = { en: enUS };

/** Match date-fns labels to the app catalogue. */
export function getDateLocale(locale: string): Locale {
  return dateLocales[locale] ?? enUS;
}
