import { Component, NgZone, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { DatabaseConnectionStore } from '../../../entities/database-connection/model/connection.store';
import { SqlAuditStore } from '../../../entities/sql-audit/model/sql-audit.store';
import { AiQuotaStore } from '../../../entities/ai-quota/model/ai-quota.store';
import { DbMindApiService } from '../../../shared/api/dbmind-api.service';
import {
  AiQueryExecutionResponse,
  SqlFirewallViolationDto,
  SqlValidationResponse,
} from '../../../shared/api/dbmind-api.models';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../shared/i18n/i18n.service';

@Component({
  selector: 'app-sql-console',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
    <div class="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <!-- LEFT / MAIN WORKSPACE: AI Prompt + SQL Editor + Results Grid -->
      <div class="space-y-6 xl:col-span-8">
        <!-- 1. AI SQL Assistant (Text + Direct Voice Input) -->
        <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ✨ {{ 'console.aiTitle' | t }}
              </h3>
              <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {{ 'console.aiSubtitle' | t }}
              </p>
            </div>

            <!-- Voice Input Button (Speech-to-Text + Lightweight AI Refinement) -->
            <div class="flex flex-wrap items-center gap-2">
              @if (isRecordingVoice()) {
                <span class="flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-50 px-3 py-1 text-[11px] font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                  <span class="h-2 w-2 animate-ping rounded-full bg-rose-500"></span>
                  <span>{{ 'console.voiceListening' | t }}</span>
                </span>
              } @else if (isStoppingVoice() || isRefiningVoice()) {
                <span class="flex items-center gap-1.5 rounded-full border border-indigo-500/40 bg-indigo-50 px-3 py-1 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                  <span class="h-2 w-2 animate-pulse rounded-full bg-indigo-500"></span>
                  <span>✨ {{ 'console.voiceRefining' | t }}</span>
                </span>
              } @else if (voiceRefinedModel()) {
                <span class="rounded-full border border-emerald-500/40 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  ✨ {{ 'console.voiceRefinedBadge' | t }} ({{ voiceRefinedModel() }})
                </span>
              }

              <button
                type="button"
                (click)="toggleVoiceRecording()"
                [disabled]="isStoppingVoice() || isRefiningVoice() || isGeneratingAi()"
                class="flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition disabled:opacity-50"
                [ngClass]="
                  isRecordingVoice()
                    ? 'border-rose-500 bg-rose-600 text-white shadow-sm hover:bg-rose-500'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-400 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                "
              >
                @if (isRecordingVoice()) {
                  <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="6" y="6" width="12" height="12" rx="2" />
                  </svg>
                  <span>{{ 'console.voiceStopBtn' | t }}</span>
                } @else {
                  <svg class="h-4 w-4 text-indigo-600 dark:text-indigo-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                    <path stroke-linecap="round" stroke-linejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v4m-4 0h8" />
                  </svg>
                  <span>{{ 'console.voiceStartBtn' | t }}</span>
                }
              </button>
            </div>
          </div>

          <div class="relative mt-3">
            <textarea
              rows="3"
              [placeholder]="'console.aiPlaceholder' | t"
              [value]="displayedPrompt()"
              [readOnly]="isTranscribingVoice() || isGeneratingAi()"
              (input)="onPromptInput($any($event.target).value)"
              class="w-full rounded-xl border p-3.5 text-sm text-slate-900 transition focus:outline-none dark:text-slate-100"
              [ngClass]="
                isRecordingVoice()
                  ? 'cursor-not-allowed border-rose-500 bg-rose-50/20 ring-2 ring-rose-500/20 dark:border-rose-500 dark:bg-rose-950/10'
                  : isStoppingVoice() || isRefiningVoice()
                    ? 'cursor-wait border-indigo-500/60 bg-indigo-50/20 opacity-80 ring-2 ring-indigo-500/20 dark:border-indigo-500/60 dark:bg-indigo-950/10'
                    : 'border-slate-200 bg-slate-50 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950'
              "
            ></textarea>
          </div>

          @if (isTranscribingVoice()) {
            <p class="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
              <span>🔒</span>
              <span>{{ 'console.voiceLockedHint' | t }}</span>
            </p>
          }

          <!-- Active Quota Exhausted Treatment Banner (0%) -->
          @if (quotaStore.isQuotaExhausted()) {
            <div class="mt-3 rounded-xl border border-rose-500/40 bg-rose-50/90 p-3.5 text-xs text-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="font-bold">
                  🛑 {{ 'quota.exhaustedTitle' | t }} — {{ quotaStore.activeModelItem().displayName }} (0%)
                </div>
                <span class="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                  {{ 'quota.exhaustedBadge' | t }}
                </span>
              </div>
              <p class="mt-1 text-[11px] text-rose-700 dark:text-rose-300">
                {{ 'quota.exhaustedDesc' | t }}
              </p>
              <div class="mt-2.5 flex flex-wrap items-center gap-2">
                @if (quotaStore.nextAvailableModel(); as nextMod) {
                  <button
                    type="button"
                    (click)="switchToNextAvailableModel()"
                    class="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:bg-emerald-500"
                  >
                    ⚡ {{ 'quota.switchAvailableBtn' | t }}: {{ nextMod.displayName }} ({{ nextMod.remainingPercent }}%)
                  </button>
                }
                <button
                  type="button"
                  (click)="restoreCurrentQuota()"
                  class="rounded-lg border border-rose-500/30 bg-white px-3 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-slate-800"
                >
                  🔄 {{ 'quota.restoreQuotaBtn' | t }}
                </button>
                <button
                  type="button"
                  (click)="store.isSettingsModalOpen.set(true)"
                  class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  ⚙️ {{ 'quota.openAiSettingsBtn' | t }}
                </button>
              </div>
            </div>
          }

          @if (aiGenerationError()) {
            <div class="mt-3 rounded-xl border border-amber-500/40 bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              {{ aiGenerationError() }}
            </div>
          }

          <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span class="font-medium">{{ 'quota.activeModel' | t }}:</span>
              <span class="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {{ quotaStore.activeModelItem().displayName }}
              </span>
              <span
                class="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold"
                [ngClass]="{
                  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300': quotaStore.activeQuotaPercent() > 25,
                  'bg-amber-500/15 text-amber-700 dark:text-amber-300': quotaStore.activeQuotaPercent() > 0 && quotaStore.activeQuotaPercent() <= 25,
                  'bg-rose-500/15 text-rose-700 dark:text-rose-300': quotaStore.activeQuotaPercent() === 0
                }"
              >
                {{ quotaStore.activeQuotaPercent() }}%
              </span>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                (click)="clearPrompt()"
                [disabled]="isGeneratingAi() || (!displayedPrompt().trim() && !isTranscribingVoice())"
                class="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-rose-500/40 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
              >
                <svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                <span>{{ 'console.clearPromptBtn' | t }}</span>
              </button>

              <button
                type="button"
                (click)="generateSqlWithAi()"
                [disabled]="isGeneratingAi() || isTranscribingVoice() || quotaStore.isQuotaExhausted() || !store.selectedConnectionId() || !displayedPrompt().trim()"
                class="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {{
                  isGeneratingAi()
                    ? ('console.generatingBtn' | t)
                    : isTranscribingVoice()
                      ? ('console.transcribingBtn' | t)
                      : quotaStore.isQuotaExhausted()
                        ? ('quota.exhaustedBadge' | t)
                        : ('console.generateBtn' | t)
                }}
              </button>
            </div>
          </div>
        </div>

        <!-- 2. Interactive SQL Editor & Safety Validation -->
        <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ⌨️ {{ 'console.editorTitle' | t }}
              </h3>
              <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {{ 'console.editorSubtitle' | t }}
              </p>
            </div>

            <div class="flex flex-wrap gap-1.5">
              <button
                type="button"
                (click)="loadSampleTempTableSql()"
                class="rounded-lg border border-emerald-500/30 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                + {{ 'console.sampleTempBtn' | t }}
              </button>
              <button
                type="button"
                (click)="loadSampleBlockedDropSql()"
                class="rounded-lg border border-rose-500/30 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300"
              >
                + {{ 'console.sampleBlockedBtn' | t }}
              </button>
            </div>
          </div>

          <textarea
            rows="7"
            placeholder="SELECT * FROM ..."
            [value]="sqlEditorContent()"
            (input)="sqlEditorContent.set($any($event.target).value)"
            class="mt-3 w-full rounded-xl border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-emerald-200 focus:border-indigo-500 focus:outline-none dark:border-slate-800"
          ></textarea>

          <div class="mt-3 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              (click)="validateEditorSqlOnly()"
              [disabled]="isValidating() || isExecuting() || !sqlEditorContent().trim()"
              class="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {{ isValidating() ? ('console.validatingBtn' | t) : ('console.validateBtn' | t) }}
            </button>

            <button
              type="button"
              (click)="validateAndExecuteEditorSql()"
              [disabled]="isExecuting() || isValidating() || !store.selectedConnectionId() || !sqlEditorContent().trim()"
              class="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {{ isExecuting() ? ('console.executingBtn' | t) : ('console.executeBtn' | t) }}
            </button>
          </div>

          <!-- Safety Block Banner -->
          @if (firewallViolations().length > 0) {
            <div class="mt-4 rounded-xl border border-rose-500/50 bg-rose-50 p-4 dark:bg-rose-950/50">
              <div class="text-xs font-bold text-rose-800 dark:text-rose-200">
                🛡️ {{ 'console.blockedTitle' | t }}
              </div>
              <p class="mt-0.5 text-[11px] text-rose-600 dark:text-rose-300">
                {{ 'console.blockedSubtitle' | t }}
              </p>
              <ul class="mt-2.5 space-y-1.5 text-xs text-rose-800 dark:text-rose-200">
                @for (v of firewallViolations(); track v.code + '-' + v.line) {
                  <li class="rounded-lg border border-rose-500/30 bg-white/70 px-3 py-1.5 dark:bg-rose-950/70">
                    <span class="font-mono font-semibold">[Linha {{ v.line }}]</span>: {{ v.message }}
                  </li>
                }
              </ul>
            </div>
          }

          <!-- Safety Approval Banner -->
          @if (validationResult(); as val) {
            @if (val.isApproved) {
              <div class="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-50 p-3 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="font-semibold">✅ {{ 'console.approvedTitle' | t }}</span>
                  <span>
                    {{ 'console.tempTablesLabel' | t }}:
                    <strong class="font-mono">
                      {{ val.detectedTempTables.length > 0 ? val.detectedTempTables.join(', ') : ('console.readOnlyLabel' | t) }}
                    </strong>
                  </span>
                </div>
              </div>
            }
          }

          <!-- Tabular Data Grid Results -->
          @if (executionResult(); as result) {
            <div class="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 text-xs dark:border-slate-800">
                <span class="font-semibold text-slate-800 dark:text-slate-200">
                  📊 {{ 'console.resultsTitle' | t }}
                </span>
                <span class="rounded-lg bg-emerald-500/10 px-2.5 py-1 font-mono text-emerald-700 dark:text-emerald-400">
                  {{ result.rowsAffected }} {{ 'console.rowsReturned' | t }} • {{ result.executionTimeMs }} ms
                </span>
              </div>

              @if (result.columns && result.columns.length > 0 && result.data.length > 0) {
                <div class="mt-3 max-h-96 overflow-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                  <table class="w-full border-collapse text-left font-mono text-xs">
                    <thead class="sticky top-0 bg-slate-100 text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                      <tr>
                        @for (col of result.columns; track col) {
                          <th class="border-b border-r border-slate-200 px-3 py-2 font-semibold dark:border-slate-800">
                            {{ col }}
                          </th>
                        }
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-200/70 text-slate-800 dark:divide-slate-800/70 dark:text-slate-200">
                      @for (row of result.data; track $index) {
                        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          @for (col of result.columns; track col) {
                            <td class="border-r border-slate-200/50 px-3 py-1.5 whitespace-nowrap dark:border-slate-800/50">
                              {{ formatCellValue(row[col]) }}
                            </td>
                          }
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p class="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  {{ 'console.noRowsReturned' | t }}
                </p>
              }
            </div>
          }
        </div>
      </div>

      <!-- RIGHT PANEL: Session Execution & Audit History -->
      <div class="xl:col-span-4">
        <div class="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 class="text-sm font-semibold text-slate-900 dark:text-slate-100">
            🕒 {{ 'console.auditTitle' | t }}
          </h3>

          <div class="mt-4 flex-1 space-y-3 overflow-y-auto">
            @for (entry of auditStore.entries(); track entry.id) {
              <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                <div class="flex items-center justify-between gap-2">
                  <span
                    class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    [ngClass]="{
                      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300': entry.status === 'EXECUTED',
                      'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300': entry.status === 'APPROVED',
                      'bg-rose-500/15 text-rose-700 dark:text-rose-300': entry.status === 'BLOCKED'
                    }"
                  >
                    {{
                      (entry.status === 'EXECUTED'
                        ? 'console.auditExecuted'
                        : entry.status === 'APPROVED'
                          ? 'console.auditApproved'
                          : 'console.auditBlocked') | t
                    }}
                  </span>

                  <span class="text-[10px] text-slate-400">
                    {{ entry.timestamp | date: 'HH:mm:ss' }}
                  </span>
                </div>

                <div class="mt-1.5 font-medium text-slate-700 dark:text-slate-300">
                  {{ entry.connectionName }}
                </div>

                <pre class="mt-1.5 max-h-20 overflow-hidden rounded-lg bg-slate-950 p-2 font-mono text-[11px] text-slate-300">{{ entry.sqlScript }}</pre>

                <div class="mt-2 flex items-center justify-between">
                  <span class="text-[11px] text-slate-500 dark:text-slate-400">
                    {{ entry.details }}
                  </span>
                  <button
                    type="button"
                    (click)="sqlEditorContent.set(entry.sqlScript)"
                    class="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {{ 'console.auditLoadBtn' | t }}
                  </button>
                </div>
              </div>
            } @empty {
              <p class="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                {{ 'console.auditEmpty' | t }}
              </p>
            }
          </div>
        </div>
      </div>
    </div>
  `,
})
export class SqlConsoleComponent implements OnDestroy {
  readonly store = inject(DatabaseConnectionStore);
  readonly auditStore = inject(SqlAuditStore);
  readonly quotaStore = inject(AiQuotaStore);
  private readonly api = inject(DbMindApiService);
  private readonly i18n = inject(I18nService);
  private readonly ngZone = inject(NgZone);

  readonly userPrompt = signal('');
  readonly interimVoiceTranscript = signal('');
  readonly isRecordingVoice = signal(false);
  readonly isStoppingVoice = signal(false);
  readonly isRefiningVoice = signal(false);
  readonly isTranscribingVoice = computed(
    () => this.isRecordingVoice() || this.isStoppingVoice() || this.isRefiningVoice()
  );
  readonly voiceRefinedModel = signal<string | null>(null);
  readonly sqlEditorContent = signal('');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private speechRecognition: any = null;
  private refineSubscription: Subscription | null = null;
  private hasCapturedSpeechInSession = false;
  private isVoiceAborted = false;

  readonly isGeneratingAi = signal(false);
  readonly isValidating = signal(false);
  readonly isExecuting = signal(false);

  readonly aiGenerationError = signal<string | null>(null);
  readonly validationResult = signal<SqlValidationResponse | null>(null);
  readonly firewallViolations = signal<SqlFirewallViolationDto[]>([]);
  readonly executionResult = signal<AiQueryExecutionResponse | null>(null);

  constructor() {
    effect(
      () => {
        const pending = this.store.pendingConsoleSql();
        if (pending) {
          this.sqlEditorContent.set(pending);
          this.store.pendingConsoleSql.set(null);
        }
      },
      { allowSignalWrites: true }
    );
  }

  ngOnDestroy(): void {
    this.abortVoiceSession();
  }

  displayedPrompt(): string {
    const base = this.userPrompt();
    const interim = this.interimVoiceTranscript();
    if (!interim) return base;
    return base ? `${base} ${interim}` : interim;
  }

  onPromptInput(value: string): void {
    if (this.isTranscribingVoice() || this.isGeneratingAi()) return;
    this.userPrompt.set(value);
    this.interimVoiceTranscript.set('');
    this.voiceRefinedModel.set(null);
  }

  clearPrompt(): void {
    this.abortVoiceSession();
    this.userPrompt.set('');
    this.interimVoiceTranscript.set('');
    this.voiceRefinedModel.set(null);
    this.aiGenerationError.set(null);
  }

  toggleVoiceRecording(): void {
    if (this.isStoppingVoice() || this.isRefiningVoice() || this.isGeneratingAi()) return;
    if (this.isRecordingVoice()) {
      this.stopVoiceRecording();
    } else {
      this.startVoiceRecording();
    }
  }

  private startVoiceRecording(): void {
    if (typeof window === 'undefined') return;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      this.aiGenerationError.set(this.i18n.t('console.voiceUnsupported'));
      return;
    }

    this.refineSubscription?.unsubscribe();
    this.refineSubscription = null;
    this.aiGenerationError.set(null);
    this.voiceRefinedModel.set(null);
    this.interimVoiceTranscript.set('');
    this.hasCapturedSpeechInSession = false;
    this.isVoiceAborted = false;
    this.isStoppingVoice.set(false);
    this.isRefiningVoice.set(false);

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = this.i18n.locale();
    recognition.continuous = true;
    recognition.interimResults = true;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      this.ngZone.run(() => {
        if (this.isVoiceAborted) return;

        let finalChunk = '';
        let interimChunk = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result[0]?.transcript ?? '';
          if (result.isFinal) {
            finalChunk += transcript;
          } else {
            interimChunk += transcript;
          }
        }

        if (finalChunk.trim()) {
          this.hasCapturedSpeechInSession = true;
          const current = this.userPrompt().trim();
          this.userPrompt.set(current ? `${current} ${finalChunk.trim()}` : finalChunk.trim());
        }
        if (interimChunk.trim()) {
          this.hasCapturedSpeechInSession = true;
        }
        this.interimVoiceTranscript.set(interimChunk.trim());
      });
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onerror = (event: any) => {
      this.ngZone.run(() => {
        if (event?.error !== 'aborted' && event?.error !== 'no-speech') {
          this.aiGenerationError.set(this.i18n.t('console.voiceError'));
        }
        this.isRecordingVoice.set(false);
        this.isStoppingVoice.set(false);
        this.interimVoiceTranscript.set('');
      });
    };

    recognition.onend = () => {
      this.ngZone.run(() => {
        if (this.isVoiceAborted) {
          this.isRecordingVoice.set(false);
          this.isStoppingVoice.set(false);
          this.interimVoiceTranscript.set('');
          return;
        }

        const leftover = this.interimVoiceTranscript().trim();
        if (leftover) {
          this.hasCapturedSpeechInSession = true;
          const current = this.userPrompt().trim();
          this.userPrompt.set(current ? `${current} ${leftover}` : leftover);
          this.interimVoiceTranscript.set('');
        }
        this.isRecordingVoice.set(false);

        // Automatically send the spoken text to a low-cost lightweight model to clean filler words and refine intent
        if (this.hasCapturedSpeechInSession && this.userPrompt().trim()) {
          this.hasCapturedSpeechInSession = false;
          this.refineSpokenTranscript(this.userPrompt().trim());
        } else {
          this.isStoppingVoice.set(false);
        }
      });
    };

    this.speechRecognition = recognition;
    this.isRecordingVoice.set(true);
    recognition.start();
  }

  private stopVoiceRecording(): void {
    if (this.speechRecognition) {
      this.isStoppingVoice.set(true);
      try {
        this.speechRecognition.stop();
      } catch {
        this.isStoppingVoice.set(false);
      }
      this.speechRecognition = null;
    }
    this.isRecordingVoice.set(false);
  }

  private abortVoiceSession(): void {
    this.isVoiceAborted = true;
    this.hasCapturedSpeechInSession = false;
    this.refineSubscription?.unsubscribe();
    this.refineSubscription = null;

    if (this.speechRecognition) {
      try {
        this.speechRecognition.abort?.();
        this.speechRecognition.stop?.();
      } catch {
        // Ignore stop errors if already stopped
      }
      this.speechRecognition = null;
    }

    this.isRecordingVoice.set(false);
    this.isStoppingVoice.set(false);
    this.isRefiningVoice.set(false);
  }

  private refineSpokenTranscript(rawSpokenText: string): void {
    if (!rawSpokenText) {
      this.isStoppingVoice.set(false);
      return;
    }

    // If the active model's quota is 0%, gracefully fall back to zero-cost local disfluency cleanup
    if (this.quotaStore.isQuotaExhausted()) {
      const cleaned = this.cleanFillersFallback(rawSpokenText);
      this.userPrompt.set(cleaned);
      this.voiceRefinedModel.set('local-fallback (0% cota)');
      this.isStoppingVoice.set(false);
      this.isRefiningVoice.set(false);
      return;
    }

    this.isRefiningVoice.set(true);
    this.isStoppingVoice.set(false);

    this.refineSubscription?.unsubscribe();
    this.refineSubscription = this.api
      .refineVoiceTranscript(rawSpokenText, this.i18n.locale())
      .subscribe({
        next: (res) => {
          this.quotaStore.consumeQuota('VOICE_REFINEMENT');
          if (res.refinedPrompt && res.refinedPrompt.trim()) {
            this.userPrompt.set(res.refinedPrompt.trim());
            this.voiceRefinedModel.set(res.modelUsed);
          }
          this.isRefiningVoice.set(false);
          this.refineSubscription = null;
        },
        error: (err) => {
          this.quotaStore.handlePotentialQuotaError(err);
          // Client-side fallback disfluency cleanup if backend endpoint is not reachable
          const cleaned = this.cleanFillersFallback(rawSpokenText);
          this.userPrompt.set(cleaned);
          this.voiceRefinedModel.set('fast-clean');
          this.isRefiningVoice.set(false);
          this.refineSubscription = null;
        },
      });
  }

  private cleanFillersFallback(input: string): string {
    let text = input
      .replace(/\b(é+|eh+|hum+|ahm+|uhm+|tipo assim|tipo|né|sabe|então assim|digamos assim|basicamente)\b[,]?\s*/gi, ' ')
      .replace(/\b(\w+)\s+\1\b/gi, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (text.length > 1) {
      text = text.charAt(0).toUpperCase() + text.slice(1);
      if (!/[.?!]$/.test(text)) text += '.';
    }
    return text;
  }

  switchToNextAvailableModel(): void {
    const switched = this.quotaStore.switchToNextAvailableModel();
    if (switched) {
      this.aiGenerationError.set(null);
    }
  }

  restoreCurrentQuota(): void {
    this.quotaStore.restoreModelQuota();
    this.aiGenerationError.set(null);
  }

  generateSqlWithAi(): void {
    if (this.isTranscribingVoice() || this.isGeneratingAi()) return;

    if (!this.quotaStore.ensureQuotaAvailableForExecution()) {
      this.aiGenerationError.set(this.i18n.t('quota.exhaustedDesc'));
      return;
    }

    const promptText = this.displayedPrompt().trim();
    const connectionId = this.store.selectedConnectionId();
    if (!connectionId || !promptText) return;

    this.userPrompt.set(promptText);
    this.interimVoiceTranscript.set('');
    this.isGeneratingAi.set(true);
    this.aiGenerationError.set(null);
    this.firewallViolations.set([]);
    this.executionResult.set(null);

    this.api
      .generateAiSql({
        connectionId,
        userPrompt: promptText,
      })
      .subscribe({
        next: (res) => {
          this.quotaStore.consumeQuota('SQL_GENERATION');
          this.sqlEditorContent.set(res.generatedSql);
          this.validationResult.set(res.firewallValidation);
          if (!res.firewallValidation.isApproved) {
            this.firewallViolations.set(res.firewallValidation.violations);
          }
          this.isGeneratingAi.set(false);
        },
        error: (err) => {
          if (this.quotaStore.handlePotentialQuotaError(err)) {
            this.aiGenerationError.set(this.i18n.t('quota.exhaustedDesc'));
          } else {
            this.aiGenerationError.set(
              err?.error?.detail ??
                'Não foi possível gerar o SQL com a IA. Verifique as Configurações de IA no menu inferior.'
            );
          }
          this.isGeneratingAi.set(false);
        },
      });
  }

  validateEditorSqlOnly(): void {
    const sql = this.sqlEditorContent().trim();
    if (!sql) return;

    const conn = this.store.selectedConnection();
    const dbType = conn?.databaseType ?? 'POSTGRES';
    this.isValidating.set(true);
    this.firewallViolations.set([]);
    this.validationResult.set(null);

    this.api.validateSqlPreFlight(sql, dbType).subscribe({
      next: (res) => {
        this.validationResult.set(res);
        if (!res.isApproved) {
          this.firewallViolations.set(res.violations);
        }
        this.auditStore.recordEntry({
          connectionName: conn?.name ?? dbType,
          databaseType: dbType,
          sqlScript: sql,
          status: res.isApproved ? 'APPROVED' : 'BLOCKED',
          details: res.isApproved
            ? 'Validação aprovada'
            : `${res.violations.length} bloqueio(s) de segurança`,
        });
        this.isValidating.set(false);
      },
      error: (err) => {
        const violations: SqlFirewallViolationDto[] = err?.error?.violations ?? [
          {
            code: 'SAFETY_BLOCK',
            message: err?.error?.detail ?? 'Comando bloqueado pela validação de segurança.',
            line: 1,
            column: 1,
          },
        ];
        this.firewallViolations.set(violations);
        this.auditStore.recordEntry({
          connectionName: conn?.name ?? dbType,
          databaseType: dbType,
          sqlScript: sql,
          status: 'BLOCKED',
          details: violations[0]?.message ?? 'Bloqueado',
        });
        this.isValidating.set(false);
      },
    });
  }

  validateAndExecuteEditorSql(): void {
    const connectionId = this.store.selectedConnectionId();
    const conn = this.store.selectedConnection();
    const sqlScript = this.sqlEditorContent().trim();
    if (!connectionId || !sqlScript) return;

    this.isExecuting.set(true);
    this.firewallViolations.set([]);
    this.validationResult.set(null);
    this.executionResult.set(null);

    this.api
      .executeValidatedSql({
        connectionId,
        sqlScript,
      })
      .subscribe({
        next: (response) => {
          this.validationResult.set(response.firewallValidation);
          this.executionResult.set(response);
          this.auditStore.recordEntry({
            connectionName: conn?.name ?? 'Banco Ativo',
            databaseType: conn?.databaseType ?? 'POSTGRES',
            sqlScript,
            status: 'EXECUTED',
            executionTimeMs: response.executionTimeMs,
            rowsAffected: response.rowsAffected,
            details: `${response.rowsAffected} reg • ${response.executionTimeMs} ms`,
          });
          this.isExecuting.set(false);
        },
        error: (err) => {
          const violations: SqlFirewallViolationDto[] = err?.error?.violations ?? [
            {
              code: 'EXECUTION_BLOCKED',
              message: err?.error?.detail ?? 'Comando bloqueado ou falha na execução.',
              line: 1,
              column: 1,
            },
          ];
          this.firewallViolations.set(violations);
          this.auditStore.recordEntry({
            connectionName: conn?.name ?? 'Banco Ativo',
            databaseType: conn?.databaseType ?? 'POSTGRES',
            sqlScript,
            status: 'BLOCKED',
            details: violations[0]?.message ?? 'Operação bloqueada',
          });
          this.isExecuting.set(false);
        },
      });
  }

  loadSampleTempTableSql(): void {
    const dbType = this.store.selectedConnection()?.databaseType ?? 'POSTGRES';
    this.firewallViolations.set([]);
    this.validationResult.set(null);
    this.executionResult.set(null);

    if (dbType === 'SQLSERVER') {
      this.sqlEditorContent.set(
        `CREATE TABLE #temp_analise (\n    Id INT NOT NULL,\n    Descricao NVARCHAR(100) NOT NULL\n);\n\nINSERT INTO #temp_analise (Id, Descricao)\nVALUES (1, 'Resumo Temporario de Sessao'), (2, 'Analise Segura');\n\nSELECT Id, Descricao FROM #temp_analise;\n\nDROP TABLE #temp_analise;`
      );
    } else {
      this.sqlEditorContent.set(
        `CREATE TEMP TABLE temp_analise (\n    id INT NOT NULL,\n    descricao VARCHAR(100) NOT NULL\n);\n\nINSERT INTO temp_analise (id, descricao)\nVALUES (1, 'Resumo Temporario de Sessao'), (2, 'Analise Segura');\n\nSELECT id, descricao FROM temp_analise;\n\nDROP TABLE temp_analise;`
      );
    }
  }

  loadSampleBlockedDropSql(): void {
    const dbType = this.store.selectedConnection()?.databaseType ?? 'POSTGRES';
    this.firewallViolations.set([]);
    this.validationResult.set(null);
    this.executionResult.set(null);

    if (dbType === 'SQLSERVER') {
      this.sqlEditorContent.set(`DROP TABLE dbo.Users;`);
    } else {
      this.sqlEditorContent.set(`DROP TABLE public.users;`);
    }
  }

  formatCellValue(val: unknown): string {
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  }
}
