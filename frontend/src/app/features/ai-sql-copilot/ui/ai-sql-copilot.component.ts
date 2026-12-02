import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DatabaseConnectionStore } from '../../../entities/database-connection/model/connection.store';
import { DbMindApiService } from '../../../shared/api/dbmind-api.service';
import {
  AiQueryExecutionResponse,
  SqlFirewallViolationDto,
  SqlValidationResponse,
} from '../../../shared/api/dbmind-api.models';

/**
 * FSD Feature Layer: ai-sql-copilot
 * Separates:
 * 1. Natural Language AI Prompt (Schema-Only Generation -> fills SQL Editor)
 * 2. Interactive SQL Editor + Direct Pre-Flight AST Validation + Safe Dapper Execution with Data Grid
 */
@Component({
  selector: 'app-ai-sql-copilot',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="space-y-6">
      <!-- ETAPA 1: Gerador SQL por IA (Schema-Only Context) -->
      <div class="rounded-xl border border-slate-800 bg-slate-900/70 p-5 shadow-lg">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-base font-semibold text-slate-100">
              1. SQL Copilot — Geração Assistida por IA (Schema-Only)
            </h3>
            <p class="text-xs text-slate-400">
              A IA recebe apenas a estrutura DDL das tabelas (zero dados e zero credenciais) e escreve o SQL no editor abaixo.
            </p>
          </div>
          @if (store.selectedConnection(); as conn) {
            <div class="flex items-center gap-2">
              <button
                type="button"
                (click)="inspectDatabaseSchema()"
                [disabled]="isLoadingSchema()"
                class="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                {{ isLoadingSchema() ? 'Lendo Catálogo...' : '🔍 Ver Schema do Banco (DDL)' }}
              </button>
              <span class="rounded-full border border-indigo-500/40 bg-indigo-950/60 px-3 py-1 text-xs text-indigo-300">
                Banco Alvo: {{ conn.name }} ({{ conn.databaseType }} • {{ conn.maskedHost }})
              </span>
            </div>
          }
        </div>

        @if (extractedDdlPreview() !== null) {
          <div class="mt-3 rounded-lg border border-slate-700 bg-slate-950 p-3">
            <div class="flex items-center justify-between text-xs">
              <span class="font-semibold text-indigo-300">
                📋 Schema-Only DDL Extraído do Banco ({{ schemaTablesCount() }} tabela(s) encontrada(s))
              </span>
              <button
                type="button"
                (click)="extractedDdlPreview.set(null)"
                class="text-slate-400 hover:text-slate-200"
              >
                Fechar ✕
              </button>
            </div>
            <pre class="mt-2 max-h-48 overflow-auto font-mono text-[11px] text-slate-300">{{ extractedDdlPreview() }}</pre>
          </div>
        }

        <textarea
          rows="2"
          placeholder="Peça para a IA criar uma consulta (ex: Crie uma tabela temporária com as tabelas ou registros principais, consulte e remova a temporária no fim)..."
          [value]="userPrompt()"
          [readOnly]="isGeneratingAi()"
          (input)="userPrompt.set($any($event.target).value)"
          class="mt-3 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm text-slate-100"
        ></textarea>

        @if (aiGenerationError()) {
          <div class="mt-3 rounded-lg border border-amber-500/40 bg-amber-950/50 p-3 text-xs text-amber-200">
            {{ aiGenerationError() }}
          </div>
        }

        <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span class="text-[11px] text-slate-400">
            @if (schemaTablesCount() !== null) {
              📋 Contexto Schema-Only extraído: {{ schemaTablesCount() }} tabela(s) analisadas pela IA.
            }
          </span>
          <div class="flex items-center gap-2">
            <button
              type="button"
              (click)="clearPrompt()"
              [disabled]="isGeneratingAi() || !userPrompt().trim()"
              class="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              🗑️ Limpar Prompt
            </button>
            <button
              type="button"
              (click)="generateSqlWithAi()"
              [disabled]="isGeneratingAi() || !store.selectedConnectionId() || !userPrompt().trim()"
              class="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {{ isGeneratingAi() ? 'Extraindo Schema & Consultando IA...' : '✨ Gerar SQL com IA (Preencher Editor)' }}
            </button>
          </div>
        </div>
      </div>

      <!-- ETAPA 2: Editor SQL Interativo + Pre-Flight AST Firewall + Execução Dapper -->
      <div class="rounded-xl border border-slate-800 bg-slate-900/70 p-5 shadow-lg">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-base font-semibold text-slate-100">
              2. Editor SQL & Pre-Flight AST Firewall
            </h3>
            <p class="text-xs text-slate-400">
              Edite o SQL gerado pela IA ou digite qualquer comando SQL diretamente para validar na AST e executar no banco.
            </p>
          </div>

          <div class="flex flex-wrap gap-1.5">
            <button
              type="button"
              (click)="loadSampleTempTableSql()"
              class="rounded border border-emerald-700/60 bg-emerald-950/40 px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-emerald-900/50"
            >
              + Exemplo Permitido (#temp + DROP #temp)
            </button>
            <button
              type="button"
              (click)="loadSampleBlockedDropSql()"
              class="rounded border border-red-700/60 bg-red-950/40 px-2.5 py-1 text-[11px] text-red-300 hover:bg-red-900/50"
            >
              + Exemplo Bloqueado (DROP Tabela Física)
            </button>
          </div>
        </div>

        <textarea
          rows="7"
          placeholder="Digite ou gere o script SQL aqui (ex: DROP TABLE MinhaTabela; ou SELECT * FROM ...)"
          [value]="sqlEditorContent()"
          (input)="sqlEditorContent.set($any($event.target).value)"
          class="mt-3 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-emerald-100"
        ></textarea>

        <div class="mt-3 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            (click)="validateEditorSqlOnly()"
            [disabled]="isValidatingAst() || isExecutingSql() || !sqlEditorContent().trim()"
            class="rounded-lg border border-slate-600 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
          >
            {{ isValidatingAst() ? 'Analisando AST...' : '🛡️ Validar SQL na AST (Pre-Flight)' }}
          </button>

          <button
            type="button"
            (click)="validateAndExecuteEditorSql()"
            [disabled]="isExecutingSql() || isValidatingAst() || !store.selectedConnectionId() || !sqlEditorContent().trim()"
            class="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {{ isExecutingSql() ? 'Validando AST & Executando Dapper...' : '▶️ Validar AST & Executar no Banco' }}
          </button>
        </div>

        <!-- ALERTA DE BLOQUEIO PRE-FLIGHT AST -->
        @if (firewallViolations().length > 0) {
          <div class="mt-4 rounded-lg border border-red-500/60 bg-red-950/70 p-4">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold uppercase tracking-wider text-red-300">
                🚨 Bloqueado na Aplicação pelo SQL Firewall (Pre-Flight AST — Nenhuma Transação Foi Aberta no Banco)
              </span>
            </div>
            <ul class="mt-2 space-y-1.5 text-xs text-red-200">
              @for (v of firewallViolations(); track v.code + '-' + v.line + '-' + v.column) {
                <li class="rounded bg-red-950/80 px-2.5 py-1.5 border border-red-800/50">
                  <span class="font-mono font-bold text-red-300">[{{ v.code }} • Linha {{ v.line }}, Coluna {{ v.column }}]</span>:
                  {{ v.message }}
                </li>
              }
            </ul>
          </div>
        }

        <!-- BADGE DE APROVAÇÃO AST -->
        @if (astValidationResult(); as ast) {
          @if (ast.isApproved) {
            <div class="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs text-emerald-300">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="font-semibold">
                  ✅ Aprovado pelo Pre-Flight AST Firewall ({{ ast.databaseType }})
                </span>
                <span>
                  Tabelas Temporárias de Sessão Rastreadas:
                  <strong class="font-mono">
                    {{ ast.detectedTempTables.length > 0 ? ast.detectedTempTables.join(', ') : 'Nenhuma (Somente Leitura)' }}
                  </strong>
                </span>
              </div>
            </div>
          }
        }

        <!-- TABELA DE RESULTADOS DA EXECUÇÃO DAPPER -->
        @if (executionResult(); as result) {
          <div class="mt-4 rounded-lg border border-slate-700 bg-slate-950 p-4">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3 text-xs">
              <span class="font-semibold text-slate-200">
                📊 Resultado da Execução no Banco (via ADO.NET / Dapper)
              </span>
              <span class="rounded bg-slate-900 px-2.5 py-1 font-mono text-emerald-400">
                {{ result.rowsAffected }} registro(s) • {{ result.executionTimeMs }} ms
              </span>
            </div>

            @if (result.columns && result.columns.length > 0 && result.data.length > 0) {
              <div class="mt-3 max-h-96 overflow-auto rounded border border-slate-800">
                <table class="w-full border-collapse text-left font-mono text-xs">
                  <thead class="sticky top-0 bg-slate-900 text-slate-300">
                    <tr>
                      @for (col of result.columns; track col) {
                        <th class="border-b border-r border-slate-800 px-3 py-2 font-semibold">
                          {{ col }}
                        </th>
                      }
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-800/70 text-slate-200">
                    @for (row of result.data; track $index) {
                      <tr class="hover:bg-slate-900/60">
                        @for (col of result.columns; track col) {
                          <td class="border-r border-slate-800/50 px-3 py-1.5 whitespace-nowrap">
                            {{ formatCellValue(row[col]) }}
                          </td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="mt-3 text-xs text-slate-400">
                Comando executado com sucesso no banco de dados ({{ result.rowsAffected }} linha(s) afetadas, nenhuma linha retornada no result set).
              </p>
            }
          </div>
        }
      </div>
    </div>
  `,
})
export class AiSqlCopilotComponent {
  readonly store = inject(DatabaseConnectionStore);
  private readonly api = inject(DbMindApiService);

  readonly userPrompt = signal('');
  readonly sqlEditorContent = signal('');
  readonly schemaTablesCount = signal<number | null>(null);
  readonly extractedDdlPreview = signal<string | null>(null);
  readonly isLoadingSchema = signal(false);

  readonly isGeneratingAi = signal(false);
  readonly isValidatingAst = signal(false);
  readonly isExecutingSql = signal(false);

  readonly aiGenerationError = signal<string | null>(null);
  readonly astValidationResult = signal<SqlValidationResponse | null>(null);
  readonly firewallViolations = signal<SqlFirewallViolationDto[]>([]);
  readonly executionResult = signal<AiQueryExecutionResponse | null>(null);

  inspectDatabaseSchema(): void {
    const connectionId = this.store.selectedConnectionId();
    if (!connectionId) return;

    this.isLoadingSchema.set(true);
    this.aiGenerationError.set(null);

    this.api.getSanitizedSchema(connectionId).subscribe({
      next: (res) => {
        this.schemaTablesCount.set(res.tableCount);
        this.extractedDdlPreview.set(res.ddlContext);
        this.isLoadingSchema.set(false);
      },
      error: (err) => {
        this.aiGenerationError.set(
          err?.error?.detail ?? 'Falha ao extrair metadados de schema do banco conectado.'
        );
        this.isLoadingSchema.set(false);
      },
    });
  }

  clearPrompt(): void {
    this.userPrompt.set('');
    this.aiGenerationError.set(null);
  }

  generateSqlWithAi(): void {
    const connectionId = this.store.selectedConnectionId();
    if (!connectionId || !this.userPrompt().trim()) {
      return;
    }

    this.isGeneratingAi.set(true);
    this.aiGenerationError.set(null);
    this.firewallViolations.set([]);
    this.executionResult.set(null);

    this.api
      .generateAiSql({
        connectionId,
        userPrompt: this.userPrompt(),
      })
      .subscribe({
        next: (res) => {
          this.sqlEditorContent.set(res.generatedSql);
          this.schemaTablesCount.set(res.schemaTableCount);
          this.astValidationResult.set(res.firewallValidation);
          if (!res.firewallValidation.isApproved) {
            this.firewallViolations.set(res.firewallValidation.violations);
          }
          this.isGeneratingAi.set(false);
        },
        error: (err) => {
          this.aiGenerationError.set(
            err?.error?.detail ??
              'Não foi possível gerar o SQL com a IA. Verifique a Configuração de IA (Assinatura ou API Key) ao lado.'
          );
          this.isGeneratingAi.set(false);
        },
      });
  }

  validateEditorSqlOnly(): void {
    const sql = this.sqlEditorContent().trim();
    if (!sql) return;

    const dbType = this.store.selectedConnection()?.databaseType ?? 'SQLSERVER';
    this.isValidatingAst.set(true);
    this.firewallViolations.set([]);
    this.astValidationResult.set(null);

    this.api.validateSqlPreFlight(sql, dbType).subscribe({
      next: (res) => {
        this.astValidationResult.set(res);
        if (!res.isApproved) {
          this.firewallViolations.set(res.violations);
        }
        this.isValidatingAst.set(false);
      },
      error: (err) => {
        this.firewallViolations.set(
          err?.error?.violations ?? [
            {
              code: 'AST_VALIDATION_ERROR',
              message: err?.error?.detail ?? 'Erro ao validar AST no backend.',
              line: 1,
              column: 1,
            },
          ]
        );
        this.isValidatingAst.set(false);
      },
    });
  }

  validateAndExecuteEditorSql(): void {
    const connectionId = this.store.selectedConnectionId();
    const sqlScript = this.sqlEditorContent().trim();
    if (!connectionId || !sqlScript) {
      return;
    }

    this.isExecutingSql.set(true);
    this.firewallViolations.set([]);
    this.astValidationResult.set(null);
    this.executionResult.set(null);

    this.api
      .executeValidatedSql({
        connectionId,
        sqlScript,
      })
      .subscribe({
        next: (response) => {
          this.astValidationResult.set(response.firewallValidation);
          this.executionResult.set(response);
          this.isExecutingSql.set(false);
        },
        error: (err) => {
          const violations: SqlFirewallViolationDto[] = err?.error?.violations ?? [
            {
              code: 'FIREWALL_OR_EXECUTION_ERROR',
              message: err?.error?.detail ?? 'Comando bloqueado pelo SQL Firewall ou falha na execução.',
              line: 1,
              column: 1,
            },
          ];
          this.firewallViolations.set(violations);
          this.isExecutingSql.set(false);
        },
      });
  }

  loadSampleTempTableSql(): void {
    const dbType = this.store.selectedConnection()?.databaseType ?? 'SQLSERVER';
    this.firewallViolations.set([]);
    this.astValidationResult.set(null);
    this.executionResult.set(null);

    if (dbType === 'SQLSERVER') {
      this.sqlEditorContent.set(
        `CREATE TABLE #temp_analise (\n    Id INT NOT NULL,\n    Descricao NVARCHAR(100) NOT NULL\n);\n\nINSERT INTO #temp_analise (Id, Descricao)\nVALUES (1, 'Tabela Temporaria Permitida'), (2, 'Validada via AST no .NET 10');\n\nSELECT Id, Descricao FROM #temp_analise;\n\nDROP TABLE #temp_analise;`
      );
    } else {
      this.sqlEditorContent.set(
        `CREATE TEMP TABLE temp_analise (\n    id INT NOT NULL,\n    descricao VARCHAR(100) NOT NULL\n);\n\nINSERT INTO temp_analise (id, descricao)\nVALUES (1, 'Tabela Temporaria Permitida no Postgres'), (2, 'Validada via AST no .NET 10');\n\nSELECT id, descricao FROM temp_analise;\n\nDROP TABLE temp_analise;`
      );
    }
  }

  loadSampleBlockedDropSql(): void {
    const dbType = this.store.selectedConnection()?.databaseType ?? 'SQLSERVER';
    this.firewallViolations.set([]);
    this.astValidationResult.set(null);
    this.executionResult.set(null);

    if (dbType === 'SQLSERVER') {
      this.sqlEditorContent.set(`DROP TABLE dbo.Clientes;`);
    } else {
      this.sqlEditorContent.set(`DROP TABLE public.clientes;`);
    }
  }

  formatCellValue(val: unknown): string {
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  }
}
