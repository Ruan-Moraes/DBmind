import { Injectable, effect, signal } from '@angular/core';
import { SUPPORTED_LOCALES, SupportedLocale } from './i18n.models';
import { TRANSLATIONS } from './translations';

const LOCALE_STORAGE_KEY = 'dbmind.locale';

@Injectable({ providedIn: 'root' })
export class I18nService {
  readonly locales = SUPPORTED_LOCALES;
  readonly locale = signal<SupportedLocale>(this.loadInitialLocale());

  constructor() {
    effect(() => {
      const current = this.locale();
      try {
        localStorage.setItem(LOCALE_STORAGE_KEY, current);
      } catch {
        // Ignore storage errors
      }
      if (typeof document !== 'undefined') {
        document.documentElement.lang = current;
      }
    });
  }

  setLocale(locale: SupportedLocale): void {
    this.locale.set(locale);
  }

  t(key: string): string {
    const active = this.locale();
    return TRANSLATIONS[active]?.[key] ?? TRANSLATIONS['pt-BR']?.[key] ?? key;
  }

  private loadInitialLocale(): SupportedLocale {
    try {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY) as SupportedLocale | null;
      if (saved === 'pt-BR' || saved === 'en-US' || saved === 'es-ES') {
        return saved;
      }
    } catch {
      // Fallback to pt-BR
    }
    return 'pt-BR';
  }
}
