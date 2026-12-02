import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AiDiagnosticCard,
  DatabaseConnectionStore,
} from '../../../entities/database-connection/model/connection.store';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { InsightScriptModalComponent } from '../../../features/insight-script-modal/ui/insight-script-modal.component';

@Component({
  selector: 'app-ai-insights',
  standalone: true,
  imports: [CommonModule, TranslatePipe, InsightScriptModalComponent],
  template: `
    @if (!store.selectedConnection()) {
      <div class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900/50">
        <div class="text-2xl">💡</div>
        <p class="mt-3 text-xs text-slate-500 dark:text-slate-400">
          {{ 'insights.emptyNoDb' | t }}
        </p>
      </div>
    } @else {
      <div class="space-y-6">
        <!-- Toolbar: View Mode Toggle + Category Filter Pills + Re-analyze Button -->
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div class="flex flex-wrap items-center gap-3">
            <!-- View Mode Toggle: Active Diagnostics vs Saved Action History -->
            <div class="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                (click)="activeView.set('CARDS')"
                class="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition"
                [ngClass]="
                  activeView() === 'CARDS'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                "
              >
                <span>⚡</span>
                <span>{{ 'insights.viewCardsTab' | t }}</span>
                <span class="rounded-full bg-black/15 px-1.5 py-0.2 text-[10px]">
                  {{ store.diagnosticCards().length }}
                </span>
              </button>

              <button
                type="button"
                (click)="activeView.set('HISTORY')"
                class="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition"
                [ngClass]="
                  activeView() === 'HISTORY'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                "
              >
                <span>🗄️</span>
                <span>{{ 'insights.viewHistoryTab' | t }}</span>
                <span class="rounded-full bg-emerald-500/20 px-1.5 py-0.2 text-[10px] text-emerald-700 dark:text-emerald-300">
                  {{ store.savedActionHistoryCards().length }}
                </span>
              </button>
            </div>

            <!-- Category Filter Pills -->
            <div class="flex flex-wrap gap-1.5">
              @for (cat of categories; track cat.id) {
                <button
                  type="button"
                  (click)="selectedCategory.set(cat.id)"
                  class="rounded-xl px-3 py-1.5 text-xs font-semibold transition"
                  [ngClass]="
                    selectedCategory() === cat.id
                      ? 'bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-900'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800'
                  "
                >
                  {{ cat.labelKey | t }}
                </button>
              }
            </div>
          </div>

          <button
            type="button"
            (click)="store.reanalyzeActiveDatabase()"
            [disabled]="store.isLoadingSchema() || store.isAnalyzingDiagnostics()"
            class="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-50"
          >
            <span [class.animate-spin]="store.isAnalyzingDiagnostics()">↻</span>
            <span>
              {{
                store.isAnalyzingDiagnostics()
                  ? ('insights.analyzingBtn' | t)
                  : ('insights.analyzeBtn' | t)
              }}
            </span>
          </button>
        </div>

        <!-- Feedback Banner on Re-analysis -->
        @if (store.lastAnalysisFeedback(); as feedback) {
          <div class="flex items-center justify-between gap-3 rounded-2xl border border-indigo-500/30 bg-indigo-50/70 px-4 py-3 text-xs font-medium text-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
            <span>{{ feedback }}</span>
            <button
              type="button"
              (click)="store.lastAnalysisFeedback.set(null)"
              class="text-indigo-600 hover:underline dark:text-indigo-400"
            >
              ✕
            </button>
          </div>
        }

        @if (activeView() === 'CARDS') {
          <!-- Categorized Diagnostic Cards Grid -->
          <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            @for (card of filteredCards(); track card.id) {
              <div
                class="flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-sm transition dark:bg-slate-900"
                [ngClass]="
                  card.status === 'APPLIED'
                    ? 'border-emerald-500/40 dark:border-emerald-500/30'
                    : card.isNewlyDiscovered
                      ? 'border-indigo-500 ring-1 ring-indigo-500/30 dark:border-indigo-500/70'
                      : 'border-slate-200 hover:border-indigo-400/60 dark:border-slate-800 dark:hover:border-indigo-500/40'
                "
              >
                <div>
                  <!-- Badges Row -->
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span
                        class="rounded-lg px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider"
                        [ngClass]="{
                          'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400': card.category === 'INDEXING',
                          'bg-amber-500/10 text-amber-600 dark:text-amber-400': card.category === 'PERFORMANCE',
                          'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400': card.category === 'SECURITY'
                        }"
                      >
                        {{ getCategoryLabelKey(card.category) | t }}
                      </span>

                      @if (card.isNewlyDiscovered) {
                        <span class="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          ✨ {{ 'insights.newBadge' | t }}
                        </span>
                      }
                    </div>

                    <div class="flex items-center gap-1.5">
                      <span
                        class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        [ngClass]="{
                          'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300': card.status === 'APPLIED',
                          'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300': card.status === 'INSPECTED',
                          'bg-amber-500/15 text-amber-700 dark:text-amber-300': card.status === 'PENDING'
                        }"
                      >
                        @switch (card.status) {
                          @case ('APPLIED') {
                            ✅ {{ 'insights.statusApplied' | t }}
                          }
                          @case ('INSPECTED') {
                            🤖 {{ 'insights.statusInspected' | t }}
                          }
                          @default {
                            ⏳ {{ 'insights.statusPending' | t }}
                          }
                        }
                      </span>

                      <span
                        class="rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                        [ngClass]="{
                          'bg-rose-500/15 text-rose-600 dark:text-rose-400': card.severity === 'HIGH',
                          'bg-amber-500/15 text-amber-600 dark:text-amber-400': card.severity === 'MEDIUM',
                          'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300': card.severity === 'LOW'
                        }"
                      >
                        {{ getSeverityLabelKey(card.severity) | t }}
                      </span>
                    </div>
                  </div>

                  <!-- Card Title & Target Object -->
                  <h3 class="mt-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {{ card.title }}
                  </h3>
                  <div class="mt-1 font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                    {{ card.targetObject }}
                  </div>

                  <!-- Explanation -->
                  <p class="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {{ card.explanation }}
                  </p>

                  <!-- Expected Performance / Security Gain -->
                  <div class="mt-3.5 rounded-xl border border-emerald-500/20 bg-emerald-50/60 p-2.5 text-[11px] text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                    <span class="font-semibold">⚡ {{ 'insights.impactLabel' | t }}:</span>
                    {{ card.expectedGain }}
                  </div>

                  <!-- Persisted AI Evaluation or Implementation Summary -->
                  @if (card.aiEvaluationSummary) {
                    <div class="mt-2.5 rounded-xl border border-indigo-500/20 bg-indigo-50/50 p-2.5 text-[11px] text-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200">
                      <span class="font-semibold">🤖 Parecer da IA:</span>
                      {{ card.aiEvaluationSummary }}
                    </div>
                  }
                </div>

                <!-- Card Footer Action -->
                <div class="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
                  <button
                    type="button"
                    (click)="sendToConsole(card.recommendedSql)"
                    class="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {{ 'insights.openInConsoleBtn' | t }}
                  </button>

                  <button
                    type="button"
                    (click)="selectedCardForModal.set(card)"
                    class="rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition"
                    [ngClass]="
                      card.status === 'APPLIED'
                        ? 'bg-emerald-600 hover:bg-emerald-500'
                        : 'bg-indigo-600 hover:bg-indigo-500'
                    "
                  >
                    {{
                      card.status === 'APPLIED'
                        ? ('insights.viewActionBtn' | t)
                        : ('insights.performActionBtn' | t)
                    }}
                  </button>
                </div>
              </div>
            }
          </div>
        } @else {
          <!-- Saved Inspections & Improvements History View (Persisted in DB) -->
          <div class="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div class="border-b border-slate-200 pb-4 dark:border-slate-800">
              <h3 class="text-sm font-semibold text-slate-900 dark:text-slate-100">
                🗄️ {{ 'insights.historyTitle' | t }}
              </h3>
              <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {{ 'insights.historySubtitle' | t }}
              </p>
            </div>

            <div class="mt-4 space-y-4">
              @for (item of filteredHistoryCards(); track item.id) {
                <div class="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-2">
                      <span
                        class="rounded-lg px-2.5 py-0.5 text-[10px] font-bold uppercase"
                        [ngClass]="{
                          'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400': item.category === 'INDEXING',
                          'bg-amber-500/10 text-amber-600 dark:text-amber-400': item.category === 'PERFORMANCE',
                          'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400': item.category === 'SECURITY'
                        }"
                      >
                        {{ getCategoryLabelKey(item.category) | t }}
                      </span>

                      <span
                        class="rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                        [ngClass]="
                          item.status === 'APPLIED'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                        "
                      >
                        {{
                          item.status === 'APPLIED'
                            ? '✅ ' + ('insights.statusApplied' | t)
                            : '🤖 ' + ('insights.statusInspected' | t)
                        }}
                      </span>

                      <h4 class="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {{ item.title }}
                      </h4>
                      <span class="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                        ({{ item.targetObject }})
                      </span>
                    </div>

                    <div class="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                      @if (item.appliedAt) {
                        <span>Aplicado em {{ item.appliedAt | date: 'dd/MM/yyyy HH:mm:ss' }}</span>
                      } @else if (item.inspectedAt) {
                        <span>Inspecionado em {{ item.inspectedAt | date: 'dd/MM/yyyy HH:mm:ss' }}</span>
                      }

                      <button
                        type="button"
                        (click)="selectedCardForModal.set(item)"
                        class="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
                      >
                        {{ 'insights.viewActionBtn' | t }}
                      </button>
                    </div>
                  </div>

                  @if (item.aiEvaluationSummary) {
                    <div class="mt-3 rounded-xl border border-indigo-500/20 bg-white p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                      <span class="font-semibold text-indigo-600 dark:text-indigo-400">
                        🧠 Parecer da IA ({{ item.aiVerdict }}):
                      </span>
                      {{ item.aiEvaluationSummary }}
                    </div>
                  }

                  @if (item.implementationNotes) {
                    <div class="mt-2 rounded-xl border border-emerald-500/30 bg-emerald-50/70 p-2.5 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                      <span class="font-semibold">🚀 Registro de Implementação:</span>
                      {{ item.implementationNotes }}
                    </div>
                  }

                  <div class="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
                    <div>
                      <div class="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        🔍 Script de Inspeção Executado:
                      </div>
                      <pre class="max-h-28 overflow-auto rounded-xl bg-slate-950 p-2.5 font-mono text-[11px] text-sky-300">{{ item.lastInspectionSqlExecuted || item.analysisSql }}</pre>
                    </div>

                    <div>
                      <div class="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        🚀 Script de Correção / Melhoria Salvo:
                      </div>
                      <pre class="max-h-28 overflow-auto rounded-xl bg-slate-950 p-2.5 font-mono text-[11px] text-emerald-300">{{ item.appliedSqlScript || item.recommendedSql }}</pre>
                    </div>
                  </div>
                </div>
              } @empty {
                <div class="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  {{ 'insights.historyEmpty' | t }}
                </div>
              }
            </div>
          </div>
        }
      </div>

      <!-- Action, Inspection & Remediation Modal -->
      <app-insight-script-modal
        [card]="selectedCardForModal()"
        (close)="selectedCardForModal.set(null)"
        (openInConsole)="sendToConsole($event)"
        (cardUpdated)="selectedCardForModal.set($event)"
      />
    }
  `,
})
export class AiInsightsComponent {
  readonly store = inject(DatabaseConnectionStore);

  readonly activeView = signal<'CARDS' | 'HISTORY'>('CARDS');
  readonly selectedCategory = signal<'ALL' | 'PERFORMANCE' | 'SECURITY' | 'INDEXING'>('ALL');
  readonly selectedCardForModal = signal<AiDiagnosticCard | null>(null);

  readonly categories: { id: 'ALL' | 'PERFORMANCE' | 'SECURITY' | 'INDEXING'; labelKey: string }[] = [
    { id: 'ALL', labelKey: 'insights.filterAll' },
    { id: 'PERFORMANCE', labelKey: 'insights.filterPerformance' },
    { id: 'INDEXING', labelKey: 'insights.filterIndexing' },
    { id: 'SECURITY', labelKey: 'insights.filterSecurity' },
  ];

  readonly filteredCards = computed(() => {
    const cat = this.selectedCategory();
    const all = this.store.diagnosticCards();
    if (cat === 'ALL') return all;
    return all.filter((c) => c.category === cat);
  });

  readonly filteredHistoryCards = computed(() => {
    const cat = this.selectedCategory();
    const history = this.store.savedActionHistoryCards();
    if (cat === 'ALL') return history;
    return history.filter((c) => c.category === cat);
  });

  getCategoryLabelKey(category: AiDiagnosticCard['category']): string {
    switch (category) {
      case 'PERFORMANCE':
        return 'insights.filterPerformance';
      case 'SECURITY':
        return 'insights.filterSecurity';
      case 'INDEXING':
        return 'insights.filterIndexing';
    }
  }

  getSeverityLabelKey(severity: AiDiagnosticCard['severity']): string {
    switch (severity) {
      case 'HIGH':
        return 'insights.severityHigh';
      case 'MEDIUM':
        return 'insights.severityMedium';
      case 'LOW':
        return 'insights.severityLow';
    }
  }

  sendToConsole(sql: string): void {
    this.selectedCardForModal.set(null);
    this.store.openSqlInConsole(sql);
  }
}
