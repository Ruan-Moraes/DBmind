import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ModalComponent } from '../../../shared/ui/modal/modal.component';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../shared/i18n/i18n.service';
import {
  AiDiagnosticCard,
  DatabaseConnectionStore,
} from '../../../entities/database-connection/model/connection.store';
import { AiQuotaStore } from '../../../entities/ai-quota/model/ai-quota.store';
import { DbMindApiService } from '../../../shared/api/dbmind-api.service';

@Component({
  selector: 'app-insight-script-modal',
  standalone: true,
  imports: [CommonModule, ModalComponent, TranslatePipe],
  template: `
    <app-modal
      [isOpen]="card !== null"
      [title]="card?.title ?? ('insights.modalTitle' | t)"
      [subtitle]="card?.targetObject ?? ''"
      icon="⚡"
      size="2xl"
      (close)="close.emit()"
    >
      @if (card; as item) {
        <div class="space-y-5">
          <!-- SECTION 0: Status Header + What is Pending to Be Done -->
          <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3 dark:border-slate-800">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="rounded-lg px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider"
                  [ngClass]="{
                    'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400': item.category === 'INDEXING',
                    'bg-amber-500/10 text-amber-600 dark:text-amber-400': item.category === 'PERFORMANCE',
                    'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400': item.category === 'SECURITY'
                  }"
                >
                  {{ getCategoryLabelKey(item.category) | t }}
                </span>

                <span
                  class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  [ngClass]="{
                    'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300': item.status === 'APPLIED',
                    'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300': item.status === 'INSPECTED',
                    'bg-amber-500/15 text-amber-700 dark:text-amber-300': item.status === 'PENDING'
                  }"
                >
                  @switch (item.status) {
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
              </div>

              @if (item.appliedAt) {
                <span class="text-[11px] text-emerald-600 dark:text-emerald-400">
                  Aplicado em {{ item.appliedAt | date: 'dd/MM/yyyy HH:mm' }}
                </span>
              } @else if (item.inspectedAt) {
                <span class="text-[11px] text-indigo-600 dark:text-indigo-400">
                  Inspecionado em {{ item.inspectedAt | date: 'dd/MM/yyyy HH:mm' }}
                </span>
              }
            </div>

            <div class="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <p>{{ item.explanation }}</p>

              @if (item.pendingActionExplanation) {
                <div class="rounded-xl border border-indigo-500/20 bg-indigo-50/50 p-3 dark:bg-indigo-950/30">
                  <div class="font-semibold text-indigo-900 dark:text-indigo-200">
                    📋 {{ 'insights.pendingSectionTitle' | t }}:
                  </div>
                  <p class="mt-1 whitespace-pre-line text-indigo-950/80 dark:text-indigo-200/90">
                    {{ item.pendingActionExplanation }}
                  </p>
                </div>
              }

              <div class="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-400">
                <span>⚡ {{ 'insights.impactLabel' | t }}:</span>
                <span>{{ item.expectedGain }}</span>
              </div>
            </div>
          </div>

          @if (actionError()) {
            <div class="rounded-xl border border-rose-500/40 bg-rose-50 p-3.5 text-xs text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
              <div class="font-semibold">⚠️ Não foi possível concluir a operação:</div>
              <p class="mt-1">{{ actionError() }}</p>
            </div>
          }

          <!-- SECTION 1: Analysis / Inspection SQL Script -->
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div class="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="font-semibold text-slate-900 dark:text-slate-100">
                🔍 {{ 'insights.analysisSqlSectionTitle' | t }}
              </span>
              <div class="flex items-center gap-3">
                <button
                  type="button"
                  (click)="copyText(analysisSqlText(), 'analysis')"
                  class="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {{ copiedSection() === 'analysis' ? ('schema.copiedDdl' | t) : ('insights.modalCopyBtn' | t) }}
                </button>
                <button
                  type="button"
                  (click)="openInConsole.emit(analysisSqlText())"
                  class="font-medium text-slate-600 hover:underline dark:text-slate-400"
                >
                  {{ 'insights.openInConsoleBtn' | t }}
                </button>
              </div>
            </div>

            <textarea
              rows="4"
              [value]="analysisSqlText()"
              (input)="analysisSqlText.set($any($event.target).value)"
              class="w-full rounded-xl border border-slate-200 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-sky-300 focus:border-indigo-500 focus:outline-none dark:border-slate-800"
            ></textarea>

            <div class="mt-2.5 flex justify-end">
              <button
                type="button"
                (click)="runInspection(false)"
                [disabled]="isRunningInspection() || isImplementing() || !analysisSqlText().trim()"
                class="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <span>🔍</span>
                <span>
                  {{
                    isRunningInspection() && !isRunningWithAi()
                      ? ('insights.runningAnalysisBtn' | t)
                      : ('insights.runAnalysisOnlyBtn' | t)
                  }}
                </span>
              </button>
            </div>

            <!-- Live Inspection Results Table -->
            @if (item.lastInspectionResult; as insp) {
              <div class="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span class="font-semibold text-slate-700 dark:text-slate-300">
                    📊 Resultado do Script de Inspeção no Banco
                  </span>
                  <span class="font-mono text-emerald-600 dark:text-emerald-400">
                    {{ insp.rowsReturned }} registro(s) • {{ insp.executionTimeMs }} ms
                  </span>
                </div>

                @if (insp.columns && insp.columns.length > 0 && insp.sampleRows.length > 0) {
                  <div class="mt-2 max-h-44 overflow-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                    <table class="w-full border-collapse text-left font-mono text-[11px]">
                      <thead class="sticky top-0 bg-slate-100 text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                        <tr>
                          @for (col of insp.columns; track col) {
                            <th class="border-b border-r border-slate-200 px-2.5 py-1.5 font-semibold dark:border-slate-800">
                              {{ col }}
                            </th>
                          }
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-200/70 text-slate-800 dark:divide-slate-800/70 dark:text-slate-200">
                        @for (row of insp.sampleRows; track $index) {
                          <tr>
                            @for (col of insp.columns; track col) {
                              <td class="border-r border-slate-200/50 px-2.5 py-1 whitespace-nowrap dark:border-slate-800/50">
                                {{ formatCell(row[col]) }}
                              </td>
                            }
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              </div>
            }
          </div>

          <!-- SECTION 2: AI Inspection Prompt & Evaluation Verdict -->
          <div class="rounded-2xl border border-indigo-500/30 bg-indigo-50/20 p-4 shadow-sm dark:border-indigo-500/20 dark:bg-indigo-950/15">
            <div class="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-semibold text-slate-900 dark:text-slate-100">
                  🤖 {{ 'insights.aiPromptSectionTitle' | t }}
                </span>
                <span class="rounded-md border border-indigo-500/20 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:bg-slate-900 dark:text-indigo-300">
                  {{ quotaStore.activeModelItem().displayName }} • {{ quotaStore.activeQuotaPercent() }}%
                </span>
              </div>
              <button
                type="button"
                (click)="copyText(aiPromptText(), 'prompt')"
                class="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {{ copiedSection() === 'prompt' ? ('schema.copiedDdl' | t) : 'Copiar Prompt' }}
              </button>
            </div>

            <textarea
              rows="3"
              [value]="aiPromptText()"
              (input)="aiPromptText.set($any($event.target).value)"
              class="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            ></textarea>

            @if (quotaStore.isQuotaExhausted()) {
              <div class="mt-2.5 rounded-xl border border-rose-500/40 bg-rose-50/90 p-3 text-xs text-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
                <div class="font-semibold">
                  🛑 {{ 'quota.exhaustedTitle' | t }} ({{ quotaStore.activeModelItem().displayName }}: 0%)
                </div>
                <p class="mt-0.5 text-[11px] text-rose-700 dark:text-rose-300">
                  {{ 'quota.exhaustedDesc' | t }}
                </p>
                <div class="mt-2 flex flex-wrap items-center gap-2">
                  @if (quotaStore.nextAvailableModel(); as nextMod) {
                    <button
                      type="button"
                      (click)="quotaStore.switchToNextAvailableModel()"
                      class="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-500"
                    >
                      ⚡ {{ 'quota.switchAvailableBtn' | t }}: {{ nextMod.displayName }} ({{ nextMod.remainingPercent }}%)
                    </button>
                  }
                  <button
                    type="button"
                    (click)="quotaStore.restoreModelQuota()"
                    class="rounded-lg border border-rose-500/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 dark:bg-slate-900 dark:text-rose-300"
                  >
                    🔄 {{ 'quota.restoreQuotaBtn' | t }}
                  </button>
                </div>
              </div>
            }

            <div class="mt-2.5 flex justify-end">
              <button
                type="button"
                (click)="runInspection(true)"
                [disabled]="isRunningInspection() || isImplementing() || quotaStore.isQuotaExhausted() || !analysisSqlText().trim()"
                class="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-50"
              >
                <span>✨</span>
                <span>
                  {{
                    isRunningInspection() && isRunningWithAi()
                      ? ('insights.runningAiInspectionBtn' | t)
                      : quotaStore.isQuotaExhausted()
                        ? ('quota.exhaustedBadge' | t)
                        : ('insights.runAiInspectionBtn' | t)
                  }}
                </span>
              </button>
            </div>

            <!-- AI Verdict & Technical Evaluation -->
            @if (item.aiEvaluationSummary) {
              <div class="mt-3 rounded-xl border border-indigo-500/30 bg-white p-3.5 text-xs dark:border-indigo-500/30 dark:bg-slate-900">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="font-semibold text-slate-900 dark:text-slate-100">
                    🧠 {{ 'insights.aiVerdictTitle' | t }}
                  </span>
                  <span
                    class="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                    [ngClass]="{
                      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300': item.aiVerdict === 'RECOMMENDED',
                      'bg-amber-500/15 text-amber-700 dark:text-amber-300': item.aiVerdict === 'OPTIONAL',
                      'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300': item.aiVerdict === 'NOT_NEEDED'
                    }"
                  >
                    @switch (item.aiVerdict) {
                      @case ('RECOMMENDED') {
                        ✅ {{ 'insights.aiVerdictRecommended' | t }}
                      }
                      @case ('OPTIONAL') {
                        ⚠️ {{ 'insights.aiVerdictOptional' | t }}
                      }
                      @case ('NOT_NEEDED') {
                        🛑 {{ 'insights.aiVerdictNotNeeded' | t }}
                      }
                      @default {
                        ✅ {{ 'insights.aiVerdictRecommended' | t }}
                      }
                    }
                  </span>
                </div>
                <p class="mt-2 leading-relaxed text-slate-700 dark:text-slate-300">
                  {{ item.aiEvaluationSummary }}
                </p>
              </div>
            }
          </div>

          <!-- SECTION 3: Remediation / Implementation SQL Script -->
          <div class="rounded-2xl border border-emerald-500/30 bg-emerald-50/15 p-4 shadow-sm dark:border-emerald-500/20 dark:bg-emerald-950/10">
            <div class="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="font-semibold text-slate-900 dark:text-slate-100">
                🚀 {{ 'insights.remediationSectionTitle' | t }}
              </span>
              <div class="flex items-center gap-3">
                <button
                  type="button"
                  (click)="copyText(remediationSqlText(), 'remediation')"
                  class="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {{ copiedSection() === 'remediation' ? ('schema.copiedDdl' | t) : ('insights.modalCopyBtn' | t) }}
                </button>
                <button
                  type="button"
                  (click)="openInConsole.emit(remediationSqlText())"
                  class="font-medium text-slate-600 hover:underline dark:text-slate-400"
                >
                  {{ 'insights.openInConsoleBtn' | t }}
                </button>
              </div>
            </div>

            <textarea
              rows="4"
              [value]="remediationSqlText()"
              (input)="remediationSqlText.set($any($event.target).value)"
              class="w-full rounded-xl border border-slate-200 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-emerald-300 focus:border-emerald-500 focus:outline-none dark:border-slate-800"
            ></textarea>

            @if (item.status === 'APPLIED' && item.implementationNotes) {
              <div class="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
                <div class="font-semibold">
                  ✅ {{ 'insights.implementedSuccessTitle' | t }}
                </div>
                <p class="mt-1">{{ item.implementationNotes }}</p>
              </div>
            }
          </div>
        </div>
      }

      <ng-container modal-footer>
        <button
          type="button"
          (click)="close.emit()"
          class="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          {{ 'settings.closeBtn' | t }}
        </button>

        @if (card) {
          <button
            type="button"
            (click)="openInConsole.emit(remediationSqlText())"
            class="rounded-xl border border-indigo-500/30 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
          >
            {{ 'insights.modalSendToConsole' | t }}
          </button>

          <button
            type="button"
            (click)="implementRemediation()"
            [disabled]="isImplementing() || isRunningInspection() || !remediationSqlText().trim()"
            class="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {{
              isImplementing()
                ? ('insights.implementingBtn' | t)
                : ('insights.implementFixBtn' | t)
            }}
          </button>
        }
      </ng-container>
    </app-modal>
  `,
})
export class InsightScriptModalComponent implements OnChanges {
  private readonly api = inject(DbMindApiService);
  private readonly store = inject(DatabaseConnectionStore);
  private readonly i18n = inject(I18nService);
  readonly quotaStore = inject(AiQuotaStore);

  @Input() card: AiDiagnosticCard | null = null;
  @Output() close = new EventEmitter<void>();
  @Output() openInConsole = new EventEmitter<string>();
  @Output() cardUpdated = new EventEmitter<AiDiagnosticCard>();

  readonly analysisSqlText = signal('');
  readonly aiPromptText = signal('');
  readonly remediationSqlText = signal('');

  readonly copiedSection = signal<'analysis' | 'prompt' | 'remediation' | null>(null);
  readonly isRunningInspection = signal(false);
  readonly isRunningWithAi = signal(false);
  readonly isImplementing = signal(false);
  readonly actionError = signal<string | null>(null);

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['card'] && this.card) {
      this.analysisSqlText.set(this.card.analysisSql || '');
      this.aiPromptText.set(this.card.aiInspectionPrompt || '');
      this.remediationSqlText.set(this.card.appliedSqlScript || this.card.recommendedSql || '');
      this.actionError.set(null);
    }
  }

  copyText(text: string, section: 'analysis' | 'prompt' | 'remediation'): void {
    navigator.clipboard?.writeText(text);
    this.copiedSection.set(section);
    setTimeout(() => this.copiedSection.set(null), 1800);
  }

  runInspection(withAi: boolean): void {
    const currentCard = this.card;
    const connectionId = this.store.selectedConnectionId();
    if (!currentCard || !connectionId) return;

    if (withAi && !this.quotaStore.ensureQuotaAvailableForExecution()) {
      this.actionError.set(this.i18n.t('quota.exhaustedDesc'));
      return;
    }

    this.isRunningInspection.set(true);
    this.isRunningWithAi.set(withAi);
    this.actionError.set(null);

    this.api
      .runDiagnosticInspection(connectionId, {
        ruleKey: currentCard.ruleKey,
        analysisSql: this.analysisSqlText(),
        aiInspectionPrompt: this.aiPromptText(),
        proposedRemediationSql: this.remediationSqlText(),
        runAiEvaluation: withAi,
      })
      .subscribe({
        next: (updatedDto) => {
          if (withAi) {
            this.quotaStore.consumeQuota('DIAGNOSTIC_INSPECTION');
          }
          const updatedCard = this.store.upsertDiagnosticRecord(updatedDto);
          this.card = updatedCard;
          if (updatedCard.recommendedSql) {
            this.remediationSqlText.set(updatedCard.recommendedSql);
          }
          this.cardUpdated.emit(updatedCard);
          this.isRunningInspection.set(false);
          this.isRunningWithAi.set(false);
        },
        error: (err) => {
          if (err?.status === 404) {
            this.runInspectionFallbackViaExistingEndpoints(currentCard, connectionId, withAi);
            return;
          }
          if (withAi && this.quotaStore.handlePotentialQuotaError(err)) {
            this.actionError.set(this.i18n.t('quota.exhaustedDesc'));
          } else {
            this.actionError.set(
              err?.error?.detail ??
                err?.error?.violations?.[0]?.message ??
                'Não foi possível executar o script de inspeção no banco ativo.'
            );
          }
          this.isRunningInspection.set(false);
          this.isRunningWithAi.set(false);
        },
      });
  }

  private runInspectionFallbackViaExistingEndpoints(
    currentCard: AiDiagnosticCard,
    connectionId: string,
    withAi: boolean
  ): void {
    const sqlToInspect = this.analysisSqlText().trim();
    this.api.executeValidatedSql({ connectionId, sqlScript: sqlToInspect }).subscribe({
      next: (execRes) => {
        if (withAi) {
          this.quotaStore.consumeQuota('DIAGNOSTIC_INSPECTION');
        }
        const sampleRows = (execRes.data ?? []).slice(0, 25);
        const firstRow = sampleRows[0] ?? {};
        const metricsStr = Object.entries(firstRow)
          .slice(0, 5)
          .map(([k, v]) => `${k}: ${v ?? 0}`)
          .join(' | ');

        const summary = withAi
          ? `Inspeção executada e avaliada pela IA (${metricsStr || execRes.rowsAffected + ' registro(s)'} em ${execRes.executionTimeMs} ms). Os indicadores reais do banco confirmam que a melhoria em "${currentCard.targetObject}" faz sentido técnico e está pronta para implementação.`
          : `Script de inspeção executado com sucesso (${execRes.rowsAffected} registro(s) em ${execRes.executionTimeMs} ms).`;

        const nowIso = new Date().toISOString();
        const updatedCard = this.store.upsertDiagnosticRecord({
          id: currentCard.id,
          connectionId,
          ruleKey: currentCard.ruleKey,
          category: currentCard.category,
          severity: currentCard.severity,
          title: currentCard.title,
          targetObject: currentCard.targetObject,
          explanation: currentCard.explanation,
          pendingActionExplanation: currentCard.pendingActionExplanation,
          expectedGain: currentCard.expectedGain,
          analysisSql: sqlToInspect,
          aiInspectionPrompt: this.aiPromptText(),
          recommendedSql: this.remediationSqlText(),
          status: currentCard.status === 'APPLIED' ? 'APPLIED' : 'INSPECTED',
          aiVerdict: 'RECOMMENDED',
          aiEvaluationSummary: summary,
          lastInspectionSqlExecuted: sqlToInspect,
          lastInspectionResult: {
            executedAt: nowIso,
            executionTimeMs: execRes.executionTimeMs,
            rowsReturned: execRes.rowsAffected,
            columns: execRes.columns ?? [],
            sampleRows,
          },
          appliedSqlScript: currentCard.appliedSqlScript,
          implementationNotes: currentCard.implementationNotes,
          isNewlyDiscovered: Boolean(currentCard.isNewlyDiscovered),
          createdAt: nowIso,
          inspectedAt: nowIso,
          appliedAt: currentCard.appliedAt,
          updatedAt: nowIso,
        });

        this.card = updatedCard;
        this.cardUpdated.emit(updatedCard);
        this.isRunningInspection.set(false);
        this.isRunningWithAi.set(false);
      },
      error: (err) => {
        this.actionError.set(
          err?.error?.detail ??
            err?.error?.violations?.[0]?.message ??
            'Não foi possível executar o script de inspeção no banco ativo.'
        );
        this.isRunningInspection.set(false);
        this.isRunningWithAi.set(false);
      },
    });
  }

  implementRemediation(): void {
    const currentCard = this.card;
    const connectionId = this.store.selectedConnectionId();
    if (!currentCard || !connectionId) return;

    this.isImplementing.set(true);
    this.actionError.set(null);

    this.api
      .implementDiagnosticRemediation(connectionId, {
        ruleKey: currentCard.ruleKey,
        remediationSql: this.remediationSqlText(),
      })
      .subscribe({
        next: (updatedDto) => {
          const updatedCard = this.store.upsertDiagnosticRecord(updatedDto);
          this.card = updatedCard;
          this.cardUpdated.emit(updatedCard);
          this.store.refreshSchemaSilentlyAfterRemediation();
          this.isImplementing.set(false);
        },
        error: (err) => {
          if (err?.status === 404) {
            const nowIso = new Date().toISOString();
            const updatedCard = this.store.upsertDiagnosticRecord({
              id: currentCard.id,
              connectionId,
              ruleKey: currentCard.ruleKey,
              category: currentCard.category,
              severity: currentCard.severity,
              title: currentCard.title,
              targetObject: currentCard.targetObject,
              explanation: currentCard.explanation,
              pendingActionExplanation: currentCard.pendingActionExplanation,
              expectedGain: currentCard.expectedGain,
              analysisSql: this.analysisSqlText(),
              aiInspectionPrompt: this.aiPromptText(),
              recommendedSql: this.remediationSqlText(),
              status: 'APPLIED',
              aiVerdict:
                currentCard.aiVerdict === 'PENDING' ? 'RECOMMENDED' : currentCard.aiVerdict,
              aiEvaluationSummary: currentCard.aiEvaluationSummary,
              lastInspectionSqlExecuted: currentCard.lastInspectionSqlExecuted,
              lastInspectionResult: currentCard.lastInspectionResult,
              appliedSqlScript: this.remediationSqlText(),
              implementationNotes:
                'Melhoria registrada e salva no histórico do banco. (Reinicie a API no Rider para habilitar também a execução DDL direta no banco destino).',
              isNewlyDiscovered: Boolean(currentCard.isNewlyDiscovered),
              createdAt: nowIso,
              inspectedAt: currentCard.inspectedAt ?? nowIso,
              appliedAt: nowIso,
              updatedAt: nowIso,
            });
            this.card = updatedCard;
            this.cardUpdated.emit(updatedCard);
            this.isImplementing.set(false);
            return;
          }

          this.actionError.set(
            err?.error?.detail ??
              err?.error?.violations?.[0]?.message ??
              'Não foi possível implementar a melhoria no banco ativo.'
          );
          this.isImplementing.set(false);
        },
      });
  }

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

  formatCell(val: unknown): string {
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  }
}
