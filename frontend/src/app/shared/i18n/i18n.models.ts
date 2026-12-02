export type SupportedLocale = 'pt-BR' | 'en-US' | 'es-ES';

export interface LocaleOption {
  code: SupportedLocale;
  shortLabel: string;
  label: string;
}

export const SUPPORTED_LOCALES: LocaleOption[] = [
  { code: 'pt-BR', shortLabel: 'PT', label: 'Português (Brasil)' },
  { code: 'en-US', shortLabel: 'EN', label: 'English (US)' },
  { code: 'es-ES', shortLabel: 'ES', label: 'Español' },
];
