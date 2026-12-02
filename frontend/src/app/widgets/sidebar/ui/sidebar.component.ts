import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  DatabaseConnectionStore,
  WorkspaceTab,
} from '../../../entities/database-connection/model/connection.store';
import { AiQuotaStore, ModelQuotaItem } from '../../../entities/ai-quota/model/ai-quota.store';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { ThemeService } from '../../../shared/theme/theme.service';

interface NavTabItem {
  id: WorkspaceTab;
  labelKey: string;
  icon: string;
}

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
    <aside class="flex h-screen w-64 shrink-0 flex-col justify-between border-r border-slate-200 bg-white transition-colors dark:border-slate-800 dark:bg-slate-900">
      <!-- Top Section: Brand + 4 Primary Navigation Tabs -->
      <div>
        <!-- Clean Commercial Brand Header -->
        <div class="flex h-16 items-center gap-3 border-b border-slate-200 px-5 dark:border-slate-800">
          <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 font-bold text-white shadow-sm">
            DB
          </div>
          <div>
            <div class="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              DBMind
            </div>
            <div class="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {{ 'app.subtitle' | t }}
            </div>
          </div>
        </div>

        <!-- 4 Main Navigation Tabs -->
        <nav class="space-y-1.5 p-3.5">
          @for (item of navItems; track item.id) {
            <button
              type="button"
              (click)="store.activeTab.set(item.id)"
              class="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs font-medium transition"
              [ngClass]="
                store.activeTab() === item.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
              "
            >
              <div class="flex items-center gap-3">
                <span class="text-base">{{ item.icon }}</span>
                <span>{{ item.labelKey | t }}</span>
              </div>

              @if (item.id === 'connections' && store.connections().length > 0) {
                <span
                  class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  [ngClass]="
                    store.activeTab() === item.id
                      ? 'bg-indigo-500 text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  "
                >
                  {{ store.connections().length }}
                </span>
              }

              @if (item.id === 'schema-explorer' && store.totalTablesCount() > 0) {
                <span
                  class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  [ngClass]="
                    store.activeTab() === item.id
                      ? 'bg-indigo-500 text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  "
                >
                  {{ store.totalTablesCount() }}
                </span>
              }

              @if (item.id === 'ai-insights' && store.diagnosticCards().length > 0) {
                <span
                  class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  [ngClass]="
                    store.activeTab() === item.id
                      ? 'bg-indigo-500 text-white'
                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  "
                >
                  {{ store.diagnosticCards().length }}
                </span>
              }
            </button>
          }
        </nav>
      </div>

      <!-- Bottom-Left Section: AI Quota Consumption, Active Model & Model Selector List + Settings -->
      <div class="space-y-2.5 border-t border-slate-200 p-3.5 dark:border-slate-800">
        <!-- AI Quota & Active Model Panel -->
        <div
          class="rounded-2xl border p-3 transition"
          [ngClass]="
            quotaStore.isQuotaExhausted()
              ? 'border-rose-500/50 bg-rose-50/70 dark:border-rose-500/40 dark:bg-rose-950/30'
              : quotaStore.isQuotaLow()
                ? 'border-amber-500/40 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-950/20'
                : 'border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/80'
          "
        >
          <!-- Row 1: Quota Title + Remaining Percentage (100% = Can Consume, 0% = Exhausted) -->
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <span class="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                ⚡ {{ 'quota.title' | t }}
              </span>
              <button
                type="button"
                (click)="quotaStore.refreshRealQuota()"
                [disabled]="quotaStore.isSyncingRealQuota()"
                class="rounded p-0.5 text-[10px] text-slate-400 transition hover:bg-slate-200/70 hover:text-indigo-600 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                title="Sincronizar cota real da assinatura"
              >
                <span [class.animate-spin]="quotaStore.isSyncingRealQuota()" class="inline-block">↻</span>
              </button>
            </div>

            <span
              class="rounded-full px-2 py-0.5 font-mono text-[11px] font-bold"
              [ngClass]="
                quotaStore.isQuotaExhausted()
                  ? 'bg-rose-600 text-white'
                  : quotaStore.isQuotaLow()
                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
              "
            >
              {{ quotaStore.isSyncingRealQuota() ? '...' : quotaStore.activeModelQuota() + '%' }}
            </span>
          </div>

          <!-- Row 2: Visual Quota Progress Bar -->
          <div class="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              class="h-full rounded-full transition-all duration-300"
              [style.width.%]="quotaStore.activeModelQuota()"
              [ngClass]="
                quotaStore.isQuotaExhausted()
                  ? 'bg-rose-600'
                  : quotaStore.isQuotaLow()
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              "
            ></div>
          </div>

          <!-- Row 3: Status Indicator & Quick Quota Controls -->
          <div class="mt-1.5 flex items-center justify-between text-[10px]">
            @if (quotaStore.isQuotaExhausted()) {
              <span class="font-semibold text-rose-600 dark:text-rose-400">
                🛑 {{ 'quota.exhaustedBadge' | t }}
                @if (quotaStore.activeProvider() === 'OpenAiCodex' && quotaStore.codexResetHint()) {
                  <span class="font-normal">({{ quotaStore.codexResetHint() }})</span>
                }
              </span>
              <button
                type="button"
                (click)="quotaStore.refreshRealQuota()"
                class="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                title="Reverificar cota no provedor"
              >
                ↻ Verificar
              </button>
            } @else if (quotaStore.isQuotaLow()) {
              <span class="font-medium text-amber-700 dark:text-amber-300">
                ⚠️ {{ 'quota.lowWarning' | t }}
              </span>
              <button
                type="button"
                (click)="quotaStore.restoreModelQuota()"
                class="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                ↻ 100%
              </button>
            } @else {
              <span class="text-emerald-700 dark:text-emerald-400">
                ● {{ 'quota.canConsume' | t }}
              </span>
              <button
                type="button"
                (click)="quotaStore.markModelQuotaExhausted()"
                class="text-slate-400 hover:text-rose-500 hover:underline dark:text-slate-500"
                title="Simular fim da cota (0%) para testar tratamento"
              >
                0%
              </button>
            }
          </div>

          <!-- Exhausted Quota Quick Recovery Action -->
          @if (quotaStore.isQuotaExhausted()) {
            @if (quotaStore.nextAvailableModel(); as nextModel) {
              <button
                type="button"
                (click)="quotaStore.switchToNextAvailableModel()"
                class="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:bg-indigo-500"
              >
                <span>⚡</span>
                <span class="truncate">Usar {{ nextModel.displayName }} ({{ nextModel.remainingPercent }}%)</span>
              </button>
            }
          }

          <!-- Row 4: Active Model Display & Expandable Model List Toggle -->
          <div class="mt-2.5 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
            <div class="mb-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
              <span>{{ 'quota.activeModel' | t }}</span>
              <span class="rounded bg-indigo-500/10 px-1.5 py-0.2 font-semibold text-indigo-600 dark:text-indigo-400">
                {{ quotaStore.activeModelItem().providerLabel }}
              </span>
            </div>

            <button
              type="button"
              (click)="isModelListOpen.set(!isModelListOpen())"
              class="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left text-xs font-semibold text-slate-800 transition hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <span class="truncate">{{ quotaStore.activeModelItem().displayName }}</span>
              <svg
                class="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform"
                [class.rotate-180]="isModelListOpen()"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                stroke-width="2"
              >
                <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            <!-- Expandable Model List in the Bottom-Left Corner -->
            @if (isModelListOpen()) {
              <div class="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-inner dark:border-slate-800 dark:bg-slate-900">
                <div class="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {{ 'quota.availableModelsTitle' | t }}
                </div>

                @for (m of quotaStore.allModelsWithQuota(); track m.id) {
                  <button
                    type="button"
                    (click)="onSelectModelFromList(m)"
                    class="flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] transition"
                    [ngClass]="
                      m.isActive
                        ? 'bg-indigo-600 font-semibold text-white'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    "
                  >
                    <div class="min-w-0 flex-1">
                      <div class="truncate">{{ m.displayName }}</div>
                      <div
                        class="truncate text-[9px]"
                        [ngClass]="m.isActive ? 'text-indigo-200' : 'text-slate-400'"
                      >
                        {{ m.providerLabel }}
                      </div>
                    </div>

                    <span
                      class="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold"
                      [ngClass]="
                        m.isActive
                          ? 'bg-white/20 text-white'
                          : m.remainingPercent <= 0
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                            : m.remainingPercent <= 25
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                      "
                    >
                      {{ m.remainingPercent }}%
                    </span>
                  </button>
                }
              </div>
            }
          </div>
        </div>

        <!-- Settings Gear Button -->
        <button
          type="button"
          (click)="store.isSettingsModalOpen.set(true)"
          class="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700 transition hover:border-indigo-400 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-indigo-500/60 dark:hover:bg-slate-800"
        >
          <div class="flex items-center gap-2.5">
            <svg
              class="h-4 w-4 text-slate-500 dark:text-slate-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
              />
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
              />
            </svg>
            <span>{{ 'sidebar.settings' | t }}</span>
          </div>

          <div class="flex items-center gap-1.5">
            <span class="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {{ i18n.locale().slice(0, 2).toUpperCase() }}
            </span>
            <span class="text-xs">
              {{ themeService.theme() === 'dark' ? '🌙' : '☀️' }}
            </span>
          </div>
        </button>
      </div>
    </aside>
  `,
})
export class SidebarComponent implements OnInit {
  readonly store = inject(DatabaseConnectionStore);
  readonly quotaStore = inject(AiQuotaStore);
  readonly i18n = inject(I18nService);
  readonly themeService = inject(ThemeService);

  readonly isModelListOpen = signal(false);

  readonly navItems: NavTabItem[] = [
    { id: 'connections', labelKey: 'sidebar.connections', icon: '🔌' },
    { id: 'schema-explorer', labelKey: 'sidebar.schema', icon: '🗂️' },
    { id: 'ai-insights', labelKey: 'sidebar.insights', icon: '💡' },
    { id: 'sql-console', labelKey: 'sidebar.console', icon: '⌨️' },
  ];

  ngOnInit(): void {
    this.quotaStore.loadConfigFromBackend();
  }

  onSelectModelFromList(item: ModelQuotaItem): void {
    this.quotaStore.selectModel(item.id, item.provider);
    this.isModelListOpen.set(false);
  }
}
