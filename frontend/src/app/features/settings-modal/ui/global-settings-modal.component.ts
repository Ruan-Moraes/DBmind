import { Component, EventEmitter, Input, OnInit, Output, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ModalComponent } from '../../../shared/ui/modal/modal.component';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { ThemeService } from '../../../shared/theme/theme.service';
import { DbMindApiService } from '../../../shared/api/dbmind-api.service';
import { AiQuotaStore } from '../../../entities/ai-quota/model/ai-quota.store';
import {
  AiAuthMode,
  AiConnectivityTestResult,
  AiModelOptionDto,
  AiProviderStatusResponse,
  AiProviderType,
} from '../../../shared/api/dbmind-api.models';

@Component({
  selector: 'app-global-settings-modal',
  standalone: true,
  imports: [CommonModule, ModalComponent, TranslatePipe],
  template: `
    <app-modal
      [isOpen]="isOpen"
      [title]="'settings.title' | t"
      [subtitle]="'settings.subtitle' | t"
      icon="⚙️"
      size="lg"
      (close)="close.emit()"
    >
      <!-- Internal Settings Section Tabs -->
      <div class="mb-5 flex gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <button
          type="button"
          (click)="activeSection.set('general')"
          class="rounded-xl px-3.5 py-2 text-xs font-semibold transition"
          [ngClass]="
            activeSection() === 'general'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
          "
        >
          🎨 {{ 'settings.tabGeneral' | t }}
        </button>

        <button
          type="button"
          (click)="activeSection.set('ai')"
          class="rounded-xl px-3.5 py-2 text-xs font-semibold transition"
          [ngClass]="
            activeSection() === 'ai'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
          "
        >
          ✨ {{ 'settings.tabAi' | t }}
        </button>
      </div>

      <!-- SECTION 1: APPEARANCE (DARK/LIGHT) & LANGUAGE (i18n) -->
      @if (activeSection() === 'general') {
        <div class="space-y-6">
          <!-- Theme Selector -->
          <div>
            <h3 class="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ 'settings.themeTitle' | t }}
            </h3>
            <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {{ 'settings.themeDesc' | t }}
            </p>

            <div class="mt-3 grid grid-cols-2 gap-3">
              <button
                type="button"
                (click)="themeService.setTheme('light')"
                class="flex items-center gap-3 rounded-xl border p-3.5 text-left transition"
                [ngClass]="
                  themeService.theme() === 'light'
                    ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950/40 dark:text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                "
              >
                <span class="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/10 text-lg">
                  ☀️
                </span>
                <div>
                  <div class="text-xs font-semibold">{{ 'settings.themeLight' | t }}</div>
                  <div class="text-[11px] opacity-75">Clean & High Contrast</div>
                </div>
              </button>

              <button
                type="button"
                (click)="themeService.setTheme('dark')"
                class="flex items-center gap-3 rounded-xl border p-3.5 text-left transition"
                [ngClass]="
                  themeService.theme() === 'dark'
                    ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950/40 dark:text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                "
              >
                <span class="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/10 text-lg">
                  🌙
                </span>
                <div>
                  <div class="text-xs font-semibold">{{ 'settings.themeDark' | t }}</div>
                  <div class="text-[11px] opacity-75">Low-Light Workspace</div>
                </div>
              </button>
            </div>
          </div>

          <!-- Language Selector (pt-BR, en-US, es-ES) -->
          <div>
            <h3 class="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ 'settings.languageTitle' | t }}
            </h3>
            <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {{ 'settings.languageDesc' | t }}
            </p>

            <div class="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              @for (loc of i18n.locales; track loc.code) {
                <button
                  type="button"
                  (click)="i18n.setLocale(loc.code)"
                  class="flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition"
                  [ngClass]="
                    i18n.locale() === loc.code
                      ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950/40 dark:text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                  "
                >
                  <div>
                    <div class="text-xs font-semibold">{{ loc.label }}</div>
                    <div class="text-[11px] opacity-70">{{ loc.code }}</div>
                  </div>
                  <span class="rounded-md bg-slate-200/70 px-2 py-0.5 font-mono text-[10px] font-bold dark:bg-slate-800">
                    {{ loc.shortLabel }}
                  </span>
                </button>
              }
            </div>
          </div>
        </div>
      }

      <!-- SECTION 2: ARTIFICIAL INTELLIGENCE CONFIGURATION -->
      @if (activeSection() === 'ai') {
        <div class="space-y-4">
          <!-- Provider Selection -->
          <div>
            <label class="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              {{ 'settings.aiProviderTitle' | t }}
            </label>
            <div class="grid grid-cols-2 gap-3">
              <button
                type="button"
                (click)="selectProvider('OpenAiCodex')"
                class="rounded-xl border p-3 text-left text-xs transition"
                [ngClass]="
                  provider() === 'OpenAiCodex'
                    ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950/40 dark:text-white'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                "
              >
                <div class="font-semibold">OpenAI / Codex</div>
                <div class="mt-0.5 text-[11px] opacity-75">GPT-6.1-Sol, GPT-6-Astra, 5.6-Sol, 5.6-Terra</div>
              </button>

              <button
                type="button"
                (click)="selectProvider('GoogleGemini')"
                class="rounded-xl border p-3 text-left text-xs transition"
                [ngClass]="
                  provider() === 'GoogleGemini'
                    ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950/40 dark:text-white'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                "
              >
                <div class="font-semibold">Google Gemini & Antigravity</div>
                <div class="mt-0.5 text-[11px] opacity-75">Gemini 3.1 Pro/Flash, Claude 3.8 & Haiku</div>
              </button>
            </div>
          </div>

          <!-- Auth Mode -->
          <div>
            <label class="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              {{ 'settings.aiAuthModeTitle' | t }}
            </label>
            <div class="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                (click)="authMode.set('SubscriptionCli')"
                class="rounded-lg py-1.5 text-xs font-medium transition"
                [ngClass]="
                  authMode() === 'SubscriptionCli'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                "
              >
                {{ 'settings.aiSubscriptionMode' | t }}
              </button>
              <button
                type="button"
                (click)="authMode.set('ApiKey')"
                class="rounded-lg py-1.5 text-xs font-medium transition"
                [ngClass]="
                  authMode() === 'ApiKey'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                "
              >
                {{ 'settings.aiApiKeyMode' | t }}
              </button>
            </div>
          </div>

          <!-- Model Selector -->
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              {{ 'settings.aiModelLabel' | t }}
            </label>
            <select
              [value]="modelName()"
              (change)="modelName.set($any($event.target).value)"
              class="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              @for (m of availableModels(); track m.id) {
                <option [value]="m.id">{{ m.displayName }} — {{ m.description }}</option>
              }
            </select>
          </div>

          @if (authMode() === 'SubscriptionCli') {
            @if (currentSubscriptionStatus(); as sub) {
              <div class="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                <div>
                  <div
                    class="font-semibold"
                    [ngClass]="sub.isAuthenticated ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-300'"
                  >
                    {{ sub.isAuthenticated ? '✅ Sessão Conectada' : '⚠️ Aguardando Autenticação' }}
                  </div>
                  <div class="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {{ sub.statusMessage }}
                  </div>
                </div>
                <button
                  type="button"
                  (click)="triggerSubscriptionLogin()"
                  [disabled]="isLoggingIn()"
                  class="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {{ 'settings.aiLoginBtn' | t }}
                </button>
              </div>
            }
          }

          @if (authMode() === 'ApiKey') {
            <div>
              <div class="mb-1 flex items-center justify-between text-xs">
                <span class="font-medium text-slate-700 dark:text-slate-300">API Key</span>
                @if (status()?.hasSavedApiKey && status()?.maskedApiKey) {
                  <span class="text-emerald-600 dark:text-emerald-400">
                    Salva: {{ status()?.maskedApiKey }}
                  </span>
                }
              </div>
              <input
                type="password"
                autocomplete="off"
                placeholder="sk-... / AIza..."
                [value]="apiKey()"
                (input)="apiKey.set($any($event.target).value)"
                class="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          }

          @if (testResult(); as tr) {
            <div
              class="rounded-xl border p-3 text-xs"
              [ngClass]="
                tr.isSuccess
                  ? 'border-emerald-500/40 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-amber-500/40 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
              "
            >
              <div class="font-semibold">{{ tr.message }}</div>
            </div>
          }

          @if (saveMessage()) {
            <div class="rounded-xl border border-emerald-500/40 bg-emerald-50 p-2.5 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
              {{ saveMessage() }}
            </div>
          }

          <div class="flex justify-end gap-2 pt-2">
            <button
              type="button"
              (click)="testAi()"
              [disabled]="isTesting() || isSaving()"
              class="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {{ 'settings.aiTestBtn' | t }}
            </button>
            <button
              type="button"
              (click)="saveAiConfig()"
              [disabled]="isSaving() || isTesting()"
              class="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              {{ 'settings.aiSaveBtn' | t }}
            </button>
          </div>
        </div>
      }

      <ng-container modal-footer>
        <button
          type="button"
          (click)="close.emit()"
          class="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
        >
          {{ 'settings.closeBtn' | t }}
        </button>
      </ng-container>
    </app-modal>
  `,
})
export class GlobalSettingsModalComponent implements OnInit {
  @Input() isOpen = false;
  @Output() close = new EventEmitter<void>();

  readonly i18n = inject(I18nService);
  readonly themeService = inject(ThemeService);
  readonly quotaStore = inject(AiQuotaStore);
  private readonly api = inject(DbMindApiService);

  readonly activeSection = signal<'general' | 'ai'>('general');

  readonly status = signal<AiProviderStatusResponse | null>(null);
  readonly provider = signal<AiProviderType>('OpenAiCodex');
  readonly authMode = signal<AiAuthMode>('SubscriptionCli');
  readonly modelName = signal('gpt-6.1-sol');
  readonly apiKey = signal('');

  readonly isLoggingIn = signal(false);
  readonly isTesting = signal(false);
  readonly isSaving = signal(false);
  readonly testResult = signal<AiConnectivityTestResult | null>(null);
  readonly saveMessage = signal<string | null>(null);

  private readonly defaultCodexModels: AiModelOptionDto[] = [
    { id: 'gpt-6.1-sol', displayName: 'GPT-6.1-Sol', description: 'OpenAI Codex Flagship (Sol 6.1)' },
    { id: 'gpt-6-astra', displayName: 'GPT-6-Astra', description: 'OpenAI Codex Reasoning (Astra 6)' },
    { id: 'gpt-6-sol', displayName: 'GPT-6-Sol', description: 'OpenAI Codex High Intelligence (Sol 6)' },
    { id: 'gpt-6-luna', displayName: 'GPT-6-Luna', description: 'OpenAI Codex Fast (Luna 6)' },
    { id: 'gpt-5.6-sol', displayName: 'GPT-5.6-Sol', description: 'OpenAI Codex (5.6 Sol)' },
    { id: 'gpt-5.6-terra', displayName: 'GPT-5.6-Terra', description: 'OpenAI Codex Deep Analysis (5.6 Terra)' },
    { id: 'gpt-5.6-luna', displayName: 'GPT-5.6-Luna', description: 'OpenAI Codex Fast (5.6 Luna)' },
  ];

  private readonly defaultGoogleModels: AiModelOptionDto[] = [
    { id: 'gemini-3.1-pro', displayName: 'Gemini 3.1 Pro', description: 'Google Flagship Reasoning & SQL' },
    { id: 'gemini-3.1-flash', displayName: 'Gemini 3.1 Flash', description: 'Google High-Speed Coding' },
    { id: 'claude-3.8-sonnet', displayName: 'Claude 3.8 Sonnet', description: 'Anthropic Claude 3.8 Sonnet' },
    { id: 'claude-3.8-haiku', displayName: 'Claude 3.8 Haiku', description: 'Anthropic Claude 3.8 Haiku' },
    { id: 'claude-sonnet-4.6', displayName: 'Claude Sonnet 4.6', description: 'Anthropic Claude Sonnet 4.6' },
    { id: 'claude-opus-4.6', displayName: 'Claude Opus 4.6', description: 'Anthropic Claude Opus 4.6' },
    { id: 'gemini-3.0-pro', displayName: 'Gemini 3.0 Pro', description: 'Google Gemini 3.0 Pro' },
    { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', description: 'Google Gemini 2.5 Pro' },
  ];

  readonly availableModels = computed<AiModelOptionDto[]>(() => {
    const st = this.status();
    if (this.provider() === 'OpenAiCodex') {
      return st?.codexModels && st.codexModels.length > 0 ? st.codexModels : this.defaultCodexModels;
    }
    return st?.googleModels && st.googleModels.length > 0 ? st.googleModels : this.defaultGoogleModels;
  });

  readonly currentSubscriptionStatus = computed(() => {
    const st = this.status();
    if (!st) return null;
    return this.provider() === 'OpenAiCodex' ? st.codexSubscription : st.googleSubscription;
  });

  ngOnInit(): void {
    this.loadAiConfig();
  }

  loadAiConfig(): void {
    this.api.getAiProviderConfig().subscribe({
      next: (res) => {
        this.status.set(res);
        this.provider.set(res.activeProvider);
        this.authMode.set(res.activeAuthMode);
        const models =
          res.activeProvider === 'OpenAiCodex'
            ? res.codexModels ?? this.defaultCodexModels
            : res.googleModels ?? this.defaultGoogleModels;
        const exists = models.some((m) => m.id === res.activeModelName);
        this.modelName.set(exists ? res.activeModelName : (models[0]?.id ?? 'gpt-6.1-sol'));
        this.quotaStore.syncFromExternalStatus(res);
      },
    });
  }

  selectProvider(next: AiProviderType): void {
    this.provider.set(next);
    const list = this.availableModels();
    this.modelName.set(list[0]?.id ?? (next === 'OpenAiCodex' ? 'gpt-6.1-sol' : 'gemini-3.1-pro'));
    this.testResult.set(null);
    this.saveMessage.set(null);
  }

  triggerSubscriptionLogin(): void {
    this.isLoggingIn.set(true);
    this.api.initiateSubscriptionLogin(this.provider()).subscribe({
      next: () => {
        this.quotaStore.restoreModelQuota(this.modelName());
        this.loadAiConfig();
        this.isLoggingIn.set(false);
      },
      error: () => this.isLoggingIn.set(false),
    });
  }

  testAi(): void {
    this.isTesting.set(true);
    this.testResult.set(null);
    const targetProvider = this.provider();
    this.api
      .testAiProvider({
        provider: targetProvider,
        authMode: this.authMode(),
        modelName: this.modelName(),
        apiKey: this.apiKey() || null,
      })
      .subscribe({
        next: (res) => {
          this.testResult.set(res);
          this.quotaStore.inspectConnectivityTestResult(res, targetProvider);
          this.isTesting.set(false);
        },
        error: (err) => {
          this.quotaStore.handlePotentialQuotaError(err, targetProvider);
          this.isTesting.set(false);
        },
      });
  }

  saveAiConfig(): void {
    this.isSaving.set(true);
    this.saveMessage.set(null);
    const hasNewKey = Boolean(this.apiKey().trim());
    this.api
      .saveAiProviderConfig({
        provider: this.provider(),
        authMode: this.authMode(),
        modelName: this.modelName(),
        apiKey: this.apiKey() || null,
      })
      .subscribe({
        next: (updated) => {
          this.status.set(updated);
          this.apiKey.set('');
          this.quotaStore.syncFromExternalStatus(updated);
          if (hasNewKey) {
            this.quotaStore.restoreModelQuota(updated.activeModelName);
          }
          this.saveMessage.set('✅ Configuração salva com sucesso!');
          this.isSaving.set(false);
        },
        error: () => this.isSaving.set(false),
      });
  }
}
