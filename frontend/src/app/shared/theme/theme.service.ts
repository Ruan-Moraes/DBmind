import { Injectable, effect, signal } from '@angular/core';

export type AppTheme = 'light' | 'dark';

const STORAGE_KEY = 'dbmind.theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly theme = signal<AppTheme>(this.loadInitialTheme());

  constructor() {
    effect(() => {
      const current = this.theme();
      this.applyThemeToDom(current);
      try {
        localStorage.setItem(STORAGE_KEY, current);
      } catch {
        // Ignore storage errors in restricted environments
      }
    });
  }

  setTheme(theme: AppTheme): void {
    this.theme.set(theme);
  }

  toggleTheme(): void {
    this.theme.update((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }

  private loadInitialTheme(): AppTheme {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') {
        return saved;
      }
    } catch {
      // Fallback to dark
    }
    return 'dark';
  }

  private applyThemeToDom(theme: AppTheme): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }
}
