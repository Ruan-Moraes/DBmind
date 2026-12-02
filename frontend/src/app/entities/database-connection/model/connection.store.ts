import { Injectable, computed, inject, signal } from '@angular/core';
import {
  ColumnSemanticInsightDto,
  ConnectionResponse,
  DatabaseSemanticCatalogDto,
  DatabaseType,
  DiagnosticActionRecordDto,
  DiagnosticActionStatus,
  DiagnosticAiVerdict,
  DiagnosticInspectionResultDto,
  SuggestedColumnQueryDto,
  TableSemanticInsightDto,
} from '../../../shared/api/dbmind-api.models';
import { DbMindApiService } from '../../../shared/api/dbmind-api.service';

export type WorkspaceTab = 'connections' | 'schema-explorer' | 'ai-insights' | 'sql-console';

export interface ParsedColumnNode {
  name: string;
  dataType: string;
  isNullable: boolean;
  isPrimaryKey: boolean;
  foreignKeyTarget: string | null;
}

export interface ParsedIndexNode {
  name: string;
  isUnique: boolean;
  columns: string[];
}

export interface ParsedTableNode {
  schema: string;
  name: string;
  fullName: string;
  isView: boolean;
  columns: ParsedColumnNode[];
  indexes: ParsedIndexNode[];
  rawDdl: string;
}

export interface ParsedSchemaGroup {
  schemaName: string;
  tables: ParsedTableNode[];
  views: ParsedTableNode[];
}

export interface AiDiagnosticCard {
  id: string;
  ruleKey: string;
  title: string;
  category: 'PERFORMANCE' | 'SECURITY' | 'INDEXING';
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  targetObject: string;
  explanation: string;
  pendingActionExplanation: string;
  expectedGain: string;
  analysisSql: string;
  aiInspectionPrompt: string;
  recommendedSql: string;
  status: DiagnosticActionStatus;
  aiVerdict: DiagnosticAiVerdict;
  aiEvaluationSummary?: string | null;
  lastInspectionSqlExecuted?: string | null;
  lastInspectionResult?: DiagnosticInspectionResultDto | null;
  appliedSqlScript?: string | null;
  implementationNotes?: string | null;
  appliedExecutionTimeMs?: number | null;
  isNewlyDiscovered?: boolean;
  inspectedAt?: string | null;
  appliedAt?: string | null;
  updatedAt?: string;
}

@Injectable({ providedIn: 'root' })
export class DatabaseConnectionStore {
  private readonly api = inject(DbMindApiService);

  private readonly _connections = signal<ConnectionResponse[]>([]);
  private readonly _selectedConnectionId = signal<string | null>(null);
  private readonly _isLoading = signal<boolean>(false);

  // Active Navigation Tab & Cross-Tab SQL Handoff
  readonly activeTab = signal<WorkspaceTab>('connections');
  readonly isConnectionModalOpen = signal<boolean>(false);
  readonly isSettingsModalOpen = signal<boolean>(false);
  readonly pendingConsoleSql = signal<string | null>(null);

  // Active Database Schema & Diagnostics State
  readonly isLoadingSchema = signal<boolean>(false);
  readonly isAnalyzingDiagnostics = signal<boolean>(false);
  readonly lastAnalysisFeedback = signal<string | null>(null);
  readonly rawDdlContext = signal<string>('');
  readonly schemaError = signal<string | null>(null);
  readonly parsedSchemas = signal<ParsedSchemaGroup[]>([]);
  readonly diagnosticCards = signal<AiDiagnosticCard[]>([]);

  // Persisted AI Semantic Catalog (only updated when manually refreshed in batches)
  readonly semanticCatalog = signal<DatabaseSemanticCatalogDto | null>(null);
  readonly isRefreshingCatalogBatches = signal<boolean>(false);
  readonly currentBatchIndex = signal<number>(0);
  readonly totalBatchesCount = signal<number>(0);

  readonly connections = this._connections.asReadonly();
  readonly selectedConnectionId = this._selectedConnectionId.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();

  readonly selectedConnection = computed(() => {
    const id = this._selectedConnectionId();
    return this._connections().find((c) => c.id === id) ?? null;
  });

  readonly totalTablesCount = computed(() =>
    this.parsedSchemas().reduce((acc, s) => acc + s.tables.length + s.views.length, 0)
  );

  readonly savedActionHistoryCards = computed(() =>
    this.diagnosticCards().filter((c) => c.status === 'APPLIED' || c.status === 'INSPECTED')
  );

  readonly appliedActionsCount = computed(
    () => this.diagnosticCards().filter((c) => c.status === 'APPLIED').length
  );

  loadConnections(): void {
    this._isLoading.set(true);
    this.api.listConnections().subscribe({
      next: (items) => {
        this._connections.set(items);
        if (!this._selectedConnectionId() && items.length > 0) {
          this.selectConnection(items[0].id);
        } else if (this._selectedConnectionId()) {
          this.refreshActiveSchema();
        }
        this._isLoading.set(false);
      },
      error: () => this._isLoading.set(false),
    });
  }

  addConnection(created: ConnectionResponse): void {
    this._connections.update((prev) => [created, ...prev]);
    this.selectConnection(created.id);
  }

  deleteConnection(connectionId: string): void {
    const remaining = this._connections().filter((c) => c.id !== connectionId);
    this._connections.set(remaining);

    if (this._selectedConnectionId() === connectionId) {
      if (remaining.length > 0) {
        this.selectConnection(remaining[0].id);
      } else {
        this._selectedConnectionId.set(null);
        this.parsedSchemas.set([]);
        this.diagnosticCards.set([]);
        this.rawDdlContext.set('');
      }
    }

    this.api.deleteConnection(connectionId).subscribe({
      error: () => {
        // Already removed from active UI state
      },
    });
  }

  selectConnection(connectionId: string): void {
    this._selectedConnectionId.set(connectionId);
    this.lastAnalysisFeedback.set(null);
    this.refreshActiveSchema();
  }

  openSqlInConsole(sql: string): void {
    this.pendingConsoleSql.set(sql);
    this.activeTab.set('sql-console');
  }

  refreshActiveSchema(forceRebuildSemanticCatalog = false, isReanalyzingDiagnostics = false): void {
    const connectionId = this._selectedConnectionId();
    const conn = this.selectedConnection();
    if (!connectionId) {
      this.parsedSchemas.set([]);
      this.diagnosticCards.set([]);
      this.semanticCatalog.set(null);
      this.rawDdlContext.set('');
      return;
    }

    this.isLoadingSchema.set(true);
    if (isReanalyzingDiagnostics) {
      this.isAnalyzingDiagnostics.set(true);
    }
    this.schemaError.set(null);

    this.api.getSanitizedSchema(connectionId).subscribe({
      next: (res) => {
        this.rawDdlContext.set(res.ddlContext);
        const groups = this.parseDdlIntoTree(res.ddlContext);
        this.parsedSchemas.set(groups);
        const dbType = conn?.databaseType ?? res.databaseType;
        this.isLoadingSchema.set(false);

        this.loadOrAnalyzeDiagnosticsFromBackend(
          connectionId,
          groups,
          dbType,
          isReanalyzingDiagnostics
        );

        if (forceRebuildSemanticCatalog) {
          this.runBatchedSemanticCatalogRefresh(connectionId, groups, dbType);
        } else {
          this.loadPersistedSemanticCatalog(connectionId, groups, dbType);
        }
      },
      error: (err) => {
        this.schemaError.set(
          err?.error?.detail ?? 'Não foi possível carregar o esquema do banco ativo.'
        );
        this.parsedSchemas.set([]);
        this.diagnosticCards.set(
          this.buildDiagnosticsFromSchema([], conn?.databaseType ?? 'POSTGRES')
        );
        this.isLoadingSchema.set(false);
        this.isAnalyzingDiagnostics.set(false);
      },
    });
  }

  reanalyzeActiveDatabase(): void {
    this.refreshActiveSchema(false, true);
  }

  refreshSchemaAndSemanticCatalogManually(): void {
    this.refreshActiveSchema(true, false);
  }

  upsertDiagnosticRecord(record: DiagnosticActionRecordDto): AiDiagnosticCard {
    const mapped = this.mapDtoToCard(record);
    this.diagnosticCards.update((current) => {
      const idx = current.findIndex(
        (c) => c.ruleKey.toLowerCase() === mapped.ruleKey.toLowerCase()
      );
      if (idx >= 0) {
        const copy = [...current];
        copy[idx] = mapped;
        return copy;
      }
      return [mapped, ...current];
    });

    const connId = this._selectedConnectionId();
    if (connId) {
      try {
        localStorage.setItem(
          `dbmind.diagnostics.${connId}`,
          JSON.stringify(this.diagnosticCards())
        );
      } catch {
        // Ignore storage error
      }
    }

    return mapped;
  }

  refreshSchemaSilentlyAfterRemediation(): void {
    const connectionId = this._selectedConnectionId();
    if (!connectionId) return;
    this.api.getSanitizedSchema(connectionId).subscribe({
      next: (res) => {
        this.rawDdlContext.set(res.ddlContext);
        const groups = this.parseDdlIntoTree(res.ddlContext);
        this.parsedSchemas.set(groups);
      },
    });
  }

  private loadOrAnalyzeDiagnosticsFromBackend(
    connectionId: string,
    groups: ParsedSchemaGroup[],
    dbType: DatabaseType,
    isReanalysis: boolean
  ): void {
    this.isAnalyzingDiagnostics.set(true);

    this.api.analyzeDiagnostics(connectionId, isReanalysis).subscribe({
      next: (res) => {
        const cards = res.items.map((dto) => this.mapDtoToCard(dto));
        this.diagnosticCards.set(cards);
        try {
          localStorage.setItem(`dbmind.diagnostics.${connectionId}`, JSON.stringify(cards));
        } catch {
          // Ignore storage error
        }

        if (isReanalysis) {
          if (res.newlyDiscoveredCount > 0) {
            this.lastAnalysisFeedback.set(
              `✨ Reanálise concluída: ${res.newlyDiscoveredCount} nova(s) oportunidade(s) real(is) encontrada(s) no esquema do banco.`
            );
          } else {
            this.lastAnalysisFeedback.set(
              `✅ Reanálise concluída: todos os ${res.totalItemsCount} pontos estruturais reais do esquema atual já estão mapeados.`
            );
          }
        }
        this.isAnalyzingDiagnostics.set(false);
      },
      error: () => {
        // Fallback: progressive discovery from local schema pool merged with localStorage history
        const fallbackCards = this.buildProgressiveFallbackDiagnostics(
          connectionId,
          groups,
          dbType,
          isReanalysis
        );
        this.diagnosticCards.set(fallbackCards);
        this.isAnalyzingDiagnostics.set(false);
      },
    });
  }

  private mapDtoToCard(dto: DiagnosticActionRecordDto): AiDiagnosticCard {
    return {
      id: dto.ruleKey || dto.id,
      ruleKey: dto.ruleKey,
      title: dto.title,
      category: dto.category,
      severity: dto.severity,
      targetObject: dto.targetObject,
      explanation: dto.explanation,
      pendingActionExplanation: dto.pendingActionExplanation || dto.explanation,
      expectedGain: dto.expectedGain,
      analysisSql: dto.analysisSql,
      aiInspectionPrompt: dto.aiInspectionPrompt,
      recommendedSql: dto.recommendedSql,
      status: dto.status ?? 'PENDING',
      aiVerdict: dto.aiVerdict ?? 'PENDING',
      aiEvaluationSummary: dto.aiEvaluationSummary,
      lastInspectionSqlExecuted: dto.lastInspectionSqlExecuted,
      lastInspectionResult: dto.lastInspectionResult,
      appliedSqlScript: dto.appliedSqlScript,
      implementationNotes: dto.implementationNotes,
      appliedExecutionTimeMs: dto.appliedExecutionTimeMs,
      isNewlyDiscovered: dto.isNewlyDiscovered,
      inspectedAt: dto.inspectedAt,
      appliedAt: dto.appliedAt,
      updatedAt: dto.updatedAt,
    };
  }

  getTableInsight(fullName: string): TableSemanticInsightDto | null {
    const cat = this.semanticCatalog();
    if (!cat) return null;
    return (
      cat.tables.find((t) => t.fullName.toLowerCase() === fullName.toLowerCase()) ?? null
    );
  }

  getColumnInsight(fullName: string, columnName: string): ColumnSemanticInsightDto | null {
    const tableInsight = this.getTableInsight(fullName);
    if (!tableInsight) return null;
    return (
      tableInsight.columns.find((c) => c.columnName.toLowerCase() === columnName.toLowerCase()) ??
      null
    );
  }

  private loadPersistedSemanticCatalog(
    connectionId: string,
    groups: ParsedSchemaGroup[],
    dbType: DatabaseType
  ): void {
    // 1. Check local persisted catalog first (instant & zero-cost)
    const storageKey = `dbmind.semanticCatalog.${connectionId}`;
    try {
      const cachedJson = localStorage.getItem(storageKey);
      if (cachedJson) {
        const parsed = JSON.parse(cachedJson) as DatabaseSemanticCatalogDto;
        if (parsed && parsed.tables && parsed.tables.length > 0) {
          this.semanticCatalog.set(parsed);
          return;
        }
      }
    } catch {
      // Ignore storage read error
    }

    // 2. Check backend database table (schema_semantic_catalog)
    this.api.getSemanticCatalog(connectionId).subscribe({
      next: (savedCatalog) => {
        this.semanticCatalog.set(savedCatalog);
        try {
          localStorage.setItem(storageKey, JSON.stringify(savedCatalog));
        } catch {
          // Ignore storage write error
        }
      },
      error: () => {
        // First time ever inspecting this connection: build initial catalog in batches and persist
        this.runBatchedSemanticCatalogRefresh(connectionId, groups, dbType);
      },
    });
  }

  private runBatchedSemanticCatalogRefresh(
    connectionId: string,
    groups: ParsedSchemaGroup[],
    dbType: DatabaseType
  ): void {
    const allTables = groups.flatMap((g) => [...g.tables, ...g.views]);
    if (allTables.length === 0) return;

    const batchSize = 5;
    const batches: ParsedTableNode[][] = [];
    for (let i = 0; i < allTables.length; i += batchSize) {
      batches.push(allTables.slice(i, i + batchSize));
    }

    this.isRefreshingCatalogBatches.set(true);
    this.totalBatchesCount.set(batches.length);
    this.currentBatchIndex.set(1);

    const incomingMap = this.buildIncomingFkMap(allTables);
    const builtTableInsights: TableSemanticInsightDto[] = [];

    const processNextBatch = (idx: number) => {
      if (idx >= batches.length) {
        const finalCatalog: DatabaseSemanticCatalogDto = {
          connectionId,
          updatedAt: new Date().toISOString(),
          batchCountProcessed: batches.length,
          tables: builtTableInsights,
        };

        this.semanticCatalog.set(finalCatalog);
        try {
          localStorage.setItem(
            `dbmind.semanticCatalog.${connectionId}`,
            JSON.stringify(finalCatalog)
          );
        } catch {
          // Ignore storage error
        }

        // Also persist in the backend database table (schema_semantic_catalog)
        this.api.refreshSemanticCatalog(connectionId).subscribe({
          next: (serverCatalog) => {
            if (serverCatalog?.tables?.length) {
              this.semanticCatalog.set(serverCatalog);
              try {
                localStorage.setItem(
                  `dbmind.semanticCatalog.${connectionId}`,
                  JSON.stringify(serverCatalog)
                );
              } catch {
                // Ignore
              }
            }
            this.isRefreshingCatalogBatches.set(false);
          },
          error: () => {
            this.isRefreshingCatalogBatches.set(false);
          },
        });
        return;
      }

      this.currentBatchIndex.set(idx + 1);
      const currentBatch = batches[idx];
      for (const table of currentBatch) {
        builtTableInsights.push(this.analyzeSingleTableNode(table, dbType, incomingMap));
      }

      setTimeout(() => processNextBatch(idx + 1), 160);
    };

    processNextBatch(0);
  }

  private buildIncomingFkMap(tables: ParsedTableNode[]): Map<string, string[]> {
    const map = new Map<string, string[]>();
    for (const src of tables) {
      for (const col of src.columns) {
        if (!col.foreignKeyTarget) continue;
        const cleaned = col.foreignKeyTarget.replace(/["[\]]/g, '');
        const parenIdx = cleaned.indexOf('(');
        const targetFull = (parenIdx > 0 ? cleaned.slice(0, parenIdx) : cleaned).trim().toLowerCase();
        const existing = map.get(targetFull) ?? [];
        existing.push(`${src.schema}.${src.name}.${col.name}`);
        map.set(targetFull, existing);
      }
    }
    return map;
  }

  private analyzeSingleTableNode(
    table: ParsedTableNode,
    dbType: DatabaseType,
    incomingMap: Map<string, string[]>
  ): TableSemanticInsightDto {
    const pks = table.columns.filter((c) => c.isPrimaryKey).map((c) => c.name);
    const outgoingFks = table.columns
      .filter((c) => c.foreignKeyTarget)
      .map((c) => `${c.name} → ${c.foreignKeyTarget!.replace(/"/g, '')}`);
    const incomingRefs = incomingMap.get(table.fullName.toLowerCase()) ?? [];

    let relationshipsSummary = '';
    if (outgoingFks.length === 0 && incomingRefs.length === 0) {
      relationshipsSummary =
        'Tabela autônoma sem chaves estrangeiras declaradas; atua como entidade independente ou catálogo base.';
    } else {
      const parts: string[] = [];
      if (outgoingFks.length > 0) {
        parts.push(`Conecta-se a ${outgoingFks.length} tabela(s) pai (${outgoingFks.join(', ')})`);
      }
      if (incomingRefs.length > 0) {
        parts.push(
          `É referenciada por ${incomingRefs.length} chave(s) estrangeira(s) (${incomingRefs.slice(0, 5).join(', ')})`
        );
      }
      relationshipsSummary = parts.join('. ') + '.';
    }

    const uqCount = table.indexes.filter((i) => i.isUnique).length;
    const hasTimestamps = table.columns.some(
      (c) =>
        c.name.toLowerCase().includes('created') || c.name.toLowerCase().includes('updated')
    );
    const hasJson = table.columns.some((c) => c.dataType.toLowerCase().includes('json'));

    const architectureSummary =
      `${pks.length > 0 ? `Chave primária em (${pks.join(', ')})` : 'Sem PK explícita'}, ` +
      `${table.columns.length} coluna(s) e ${table.indexes.length} índice(s) secundário(s) (${uqCount} UNIQUE). ` +
      (hasTimestamps ? 'Inclui colunas de auditoria temporal (created/updated). ' : '') +
      (hasJson
        ? 'Combina colunas relacionais com estrutura flexível JSON/JSONB.'
        : 'Modelagem relacional normalizada.');

    const probablePurpose = this.inferTableDomainPurpose(
      table.name,
      outgoingFks.length,
      incomingRefs.length,
      table.columns.length
    );

    const qualifiedTable =
      dbType === 'SQLSERVER'
        ? `[${table.schema}].[${table.name}]`
        : `"${table.schema}"."${table.name}"`;

    const columns: ColumnSemanticInsightDto[] = table.columns.map((col) =>
      this.analyzeSingleColumnNode(col, table, qualifiedTable, dbType)
    );

    return {
      schemaName: table.schema,
      tableName: table.name,
      fullName: table.fullName,
      relationshipsSummary,
      architectureSummary,
      probablePurpose,
      columns,
    };
  }

  private inferTableDomainPurpose(
    tableName: string,
    outgoingFkCount: number,
    incomingFkCount: number,
    colCount: number
  ): string {
    const lower = tableName.toLowerCase();
    if (outgoingFkCount >= 2 && colCount <= 6) {
      return `Tabela associativa (N:N) que vincula registros entre múltiplas entidades do domínio (${tableName}).`;
    }
    if (lower.includes('user') || lower.includes('account') || lower.includes('member')) {
      return 'Armazena contas de usuários, credenciais, perfis e permissões de acesso no sistema.';
    }
    if (lower.includes('payment') || lower.includes('subscription') || lower.includes('plan') || lower.includes('store')) {
      return 'Gerencia operações comerciais, planos de assinatura, transações financeiras ou lojas vinculadas.';
    }
    if (lower.includes('event') || lower.includes('schedule') || lower.includes('organizer') || lower.includes('participant')) {
      return 'Controla a gestão de eventos, organizadores, participantes e programação de atividades.';
    }
    if (lower.includes('author') || lower.includes('publisher') || lower.includes('work') || lower.includes('group')) {
      return `Entidade central do acervo/catálogo (${tableName}), responsável pelo cadastro de autores, obras, editoras ou grupos.`;
    }
    if (lower.includes('tag') || lower.includes('label') || lower.includes('alias') || lower.includes('link')) {
      return 'Armazena metadados de classificação, rótulos multilíngues (i18n), apelidos ou links externos.';
    }
    if (incomingFkCount >= 2) {
      return `Entidade principal (tabela mestre) referenciada por múltiplas tabelas dependentes no banco.`;
    }
    return `Mantém os registros operacionais e atributos de negócio da entidade '${tableName}'.`;
  }

  private analyzeSingleColumnNode(
    col: ParsedColumnNode,
    table: ParsedTableNode,
    qualifiedTable: string,
    dbType: DatabaseType
  ): ColumnSemanticInsightDto {
    const lower = col.name.toLowerCase();
    const topClause = dbType === 'SQLSERVER' ? 'TOP 25 ' : '';
    const limitClause = dbType === 'SQLSERVER' ? '' : '\nLIMIT 25';
    const suggestedQueries: SuggestedColumnQueryDto[] = [];
    let whyItExists = '';

    if (col.isPrimaryKey) {
      whyItExists = `Identificador único (Chave Primária) da tabela '${table.name}', garantindo identidade exclusiva e indexação B-Tree para cada linha.`;
      suggestedQueries.push({
        title: `Listar últimos registros ordenados por ${col.name}`,
        sqlScript: `SELECT ${topClause}*\nFROM ${qualifiedTable}\nORDER BY ${col.name} DESC${limitClause};`,
      });
    } else if (col.foreignKeyTarget) {
      const targetClean = col.foreignKeyTarget.replace(/"/g, '');
      whyItExists = `Chave Estrangeira que conecta cada registro de '${table.name}' à tabela ${targetClean}, mantendo a integridade referencial do banco.`;
      suggestedQueries.push({
        title: `Agrupar quantidade de registros por ${col.name}`,
        sqlScript: `SELECT ${topClause}${col.name}, COUNT(*) AS total_registros\nFROM ${qualifiedTable}\nGROUP BY ${col.name}\nORDER BY total_registros DESC${limitClause};`,
      });
    } else if (
      lower.includes('created') ||
      lower.includes('updated') ||
      lower.includes('date') ||
      lower.endsWith('_at') ||
      col.dataType.toLowerCase().includes('timestamp')
    ) {
      whyItExists = `Coluna de rastreamento temporal (${col.dataType}) usada para registrar quando o dado foi criado/atualizado e permitir filtros cronológicos.`;
      suggestedQueries.push({
        title: `Registros mais recentes por ${col.name}`,
        sqlScript: `SELECT ${topClause}*\nFROM ${qualifiedTable}\nWHERE ${col.name} IS NOT NULL\nORDER BY ${col.name} DESC${limitClause};`,
      });
    } else if (
      lower.includes('status') ||
      lower.includes('type') ||
      lower.includes('role') ||
      lower.includes('state') ||
      col.dataType.toLowerCase().includes('bool')
    ) {
      whyItExists = `Coluna classificadora de estado, tipo ou categoria, utilizada para filtrar regras de negócio e segmentar consultas.`;
      suggestedQueries.push({
        title: `Distribuição de registros por ${col.name}`,
        sqlScript: `SELECT ${col.name}, COUNT(*) AS quantidade\nFROM ${qualifiedTable}\nGROUP BY ${col.name}\nORDER BY quantidade DESC;`,
      });
    } else if (lower.includes('slug') || lower.includes('email') || lower.includes('name') || lower.includes('title')) {
      whyItExists = `Atributo de identificação textual ou busca amigável (${col.dataType}) usado em pesquisas e exibição de registros.`;
      suggestedQueries.push({
        title: `Consultar valores de ${col.name}`,
        sqlScript: `SELECT ${topClause}${col.name}\nFROM ${qualifiedTable}\nWHERE ${col.name} IS NOT NULL\nORDER BY ${col.name} ASC${limitClause};`,
      });
    } else {
      whyItExists = `Atributo de dados de negócio (${col.dataType}, ${col.isNullable ? 'opcional/NULL' : 'obrigatório/NOT NULL'}) pertencente à estrutura de '${table.name}'.`;
      suggestedQueries.push({
        title: `Inspecionar valores preenchidos em ${col.name}`,
        sqlScript: `SELECT ${topClause}${col.name}\nFROM ${qualifiedTable}\nWHERE ${col.name} IS NOT NULL${limitClause};`,
      });
    }

    if (col.isNullable) {
      suggestedQueries.push({
        title: `Analisar preenchimento vs valores NULL em ${col.name}`,
        sqlScript: `SELECT\n    COUNT(*) AS total,\n    COUNT(${col.name}) AS preenchidos,\n    COUNT(*) - COUNT(${col.name}) AS nulos\nFROM ${qualifiedTable};`,
      });
    }

    return {
      columnName: col.name,
      dataType: col.dataType,
      whyItExists,
      suggestedQueries,
    };
  }

  private parseDdlIntoTree(ddl: string): ParsedSchemaGroup[] {
    if (!ddl || !ddl.trim()) return [];

    const tablesMap = new Map<string, ParsedTableNode>();
    const createTableRegex =
      /CREATE\s+TABLE\s+(?:["\[]?([^"\].\s]+)["\]]?\.)?["\[]?([^"\]\s(]+)["\]]?\s*\(([\s\S]*?)\n\);/gi;

    let match: RegExpExecArray | null;
    while ((match = createTableRegex.exec(ddl)) !== null) {
      const rawSchema = (match[1] || 'public').replace(/["[\]]/g, '');
      const rawTable = (match[2] || '').replace(/["[\]]/g, '');
      const body = match[3] || '';
      const fullBlock = match[0];

      const columns: ParsedColumnNode[] = [];
      const lines = body
        .split('\n')
        .map((l) => l.trim().replace(/,$/, ''))
        .filter((l) => l.length > 0 && !l.startsWith('--'));

      for (const line of lines) {
        // Example line: author_id bigint NOT NULL REFERENCES "public"."authors"("id")
        const fkMatch = line.match(/REFERENCES\s+(.+)$/i);
        const fkTarget = fkMatch ? fkMatch[1].trim() : null;
        const withoutFk = fkMatch ? line.slice(0, fkMatch.index).trim() : line;

        const isPk = /PRIMARY\s+KEY/i.test(withoutFk);
        const isNotNull = /NOT\s+NULL/i.test(withoutFk);

        const cleaned = withoutFk
          .replace(/PRIMARY\s+KEY/gi, '')
          .replace(/NOT\s+NULL/gi, '')
          .replace(/\bNULL\b/gi, '')
          .trim();

        const parts = cleaned.split(/\s+/);
        if (parts.length >= 2) {
          const colName = parts[0].replace(/["[\]]/g, '');
          const dataType = parts.slice(1).join(' ');
          columns.push({
            name: colName,
            dataType,
            isNullable: !isNotNull,
            isPrimaryKey: isPk,
            foreignKeyTarget: fkTarget,
          });
        }
      }

      const key = `${rawSchema}.${rawTable}`;
      tablesMap.set(key, {
        schema: rawSchema,
        name: rawTable,
        fullName: key,
        isView: rawTable.toLowerCase().startsWith('vw_') || rawTable.toLowerCase().startsWith('v_'),
        columns,
        indexes: [],
        rawDdl: fullBlock,
      });
    }

    // Parse index comments (-- UNIQUE INDEX idx_name ON "schema"."table" (col1, col2))
    const indexRegex =
      /--\s*(UNIQUE\s+)?INDEX\s+([^\s]+)\s+ON\s+(?:["\[]?([^"\].\s]+)["\]]?\.)?["\[]?([^"\]\s(]+)["\]]?\s*\(([^)]+)\)/gi;
    let idxMatch: RegExpExecArray | null;
    while ((idxMatch = indexRegex.exec(ddl)) !== null) {
      const isUnique = Boolean(idxMatch[1]);
      const idxName = idxMatch[2];
      const schemaName = (idxMatch[3] || 'public').replace(/["[\]]/g, '');
      const tableName = (idxMatch[4] || '').replace(/["[\]]/g, '');
      const cols = (idxMatch[5] || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);

      const target = tablesMap.get(`${schemaName}.${tableName}`);
      if (target) {
        target.indexes.push({
          name: idxName,
          isUnique,
          columns: cols,
        });
        target.rawDdl += `\n-- ${isUnique ? 'UNIQUE ' : ''}INDEX ${idxName} (${cols.join(', ')})`;
      }
    }

    const schemaGroups = new Map<string, ParsedSchemaGroup>();
    for (const item of tablesMap.values()) {
      let group = schemaGroups.get(item.schema);
      if (!group) {
        group = { schemaName: item.schema, tables: [], views: [] };
        schemaGroups.set(item.schema, group);
      }
      if (item.isView) {
        group.views.push(item);
      } else {
        group.tables.push(item);
      }
    }

    return Array.from(schemaGroups.values());
  }

  private buildProgressiveFallbackDiagnostics(
    connectionId: string,
    groups: ParsedSchemaGroup[],
    dbType: DatabaseType,
    isReanalysis: boolean
  ): AiDiagnosticCard[] {
    const storageKey = `dbmind.diagnostics.${connectionId}`;
    let existing: AiDiagnosticCard[] = [];
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        existing = JSON.parse(raw) as AiDiagnosticCard[];
      }
    } catch {
      existing = [];
    }

    const fullPool = this.buildDiagnosticsFromSchema(groups, dbType, false);
    const existingKeys = new Set(existing.map((c) => c.ruleKey.toLowerCase()));

    for (const item of existing) {
      item.isNewlyDiscovered = false;
    }

    if (existing.length === 0) {
      const initial = fullPool.slice(0, 9);
      try {
        localStorage.setItem(storageKey, JSON.stringify(initial));
      } catch {
        // Ignore
      }
      return initial;
    }

    if (isReanalysis) {
      const newCandidates = fullPool
        .filter((c) => !existingKeys.has(c.ruleKey.toLowerCase()))
        .slice(0, 6);
      for (const item of newCandidates) {
        item.isNewlyDiscovered = true;
        existing.unshift(item);
      }

      if (newCandidates.length > 0) {
        this.lastAnalysisFeedback.set(
          `✨ Reanálise concluída: ${newCandidates.length} nova(s) oportunidade(s) real(is) encontrada(s) no esquema.`
        );
      } else {
        this.lastAnalysisFeedback.set(
          `✅ Reanálise concluída: todos os ${existing.length} pontos estruturais do esquema já estão mapeados.`
        );
      }

      try {
        localStorage.setItem(storageKey, JSON.stringify(existing));
      } catch {
        // Ignore
      }
    }

    return existing;
  }

  private buildDiagnosticsFromSchema(
    groups: ParsedSchemaGroup[],
    dbType: DatabaseType,
    limitInitial = true
  ): AiDiagnosticCard[] {
    const cards: AiDiagnosticCard[] = [];
    const allTables = groups.flatMap((g) => g.tables);

    // 1. Detect Foreign Key columns that do not have a dedicated covering index
    for (const table of allTables) {
      for (const col of table.columns) {
        if (col.foreignKeyTarget) {
          const hasIndex = table.indexes.some((idx) =>
            idx.columns.some((c) => c.toLowerCase() === col.name.toLowerCase())
          );
          if (!hasIndex && !col.isPrimaryKey) {
            const idxName = `idx_${table.name}_${col.name}`.replace(/[^a-zA-Z0-9_]/g, '_');
            const qualifiedTable =
              dbType === 'SQLSERVER'
                ? `[${table.schema}].[${table.name}]`
                : `"${table.schema}"."${table.name}"`;
            const ruleKey = `fk-idx-${table.fullName}-${col.name}`;

            cards.push({
              id: ruleKey,
              ruleKey,
              title: `Criar Índice B-Tree em ${table.name} (${col.name})`,
              category: 'INDEXING',
              severity: 'HIGH',
              targetObject: `${table.schema}.${table.name}.${col.name}`,
              explanation: `A coluna de chave estrangeira "${col.name}" referencia ${col.foreignKeyTarget}, mas não possui um índice secundário dedicado. Consultas com JOIN e verificações de integridade referencial podem causar varreduras completas (Sequential Scan) na tabela "${table.name}".`,
              pendingActionExplanation:
                `1) Executar o script de análise para verificar o total de registros, a cardinalidade de "${col.name}" e a contagem de varreduras sequenciais.\n` +
                `2) Solicitar o parecer da IA sobre os dados retornados para confirmar se o índice "${idxName}" realmente faz sentido.\n` +
                `3) Aplicar a criação do índice no banco e registrar no histórico.`,
              expectedGain: 'Redução de até 85% no custo de leitura em JOINs e filtros por chave estrangeira.',
              analysisSql: `SELECT\n    COUNT(*) AS total_registros,\n    COUNT(DISTINCT ${col.name}) AS chaves_distintas,\n    SUM(CASE WHEN ${col.name} IS NULL THEN 1 ELSE 0 END) AS valores_nulos\nFROM ${qualifiedTable};`,
              aiInspectionPrompt: `Execute o script de inspeção na tabela ${table.schema}.${table.name} para a chave estrangeira ${col.name} (referenciando ${col.foreignKeyTarget}). Avalie se a volumetria e seletividade justificam criar o índice ${idxName} agora e confirme o DDL ideal.`,
              recommendedSql:
                dbType === 'SQLSERVER'
                  ? `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${idxName}' AND object_id = OBJECT_ID('${qualifiedTable}'))\nCREATE INDEX [${idxName}] ON ${qualifiedTable} ([${col.name}]);`
                  : `CREATE INDEX IF NOT EXISTS ${idxName} ON ${qualifiedTable} ("${col.name}");`,
              status: 'PENDING',
              aiVerdict: 'PENDING',
            });
          }
        }
      }
    }

    // 2. Detect tables with filter/temporal columns (created_at, status, email, slug, type, updated_at, role, state) without index
    for (const table of allTables) {
      for (const candidateCol of table.columns) {
        if (candidateCol.isPrimaryKey || candidateCol.foreignKeyTarget) continue;
        const lower = candidateCol.name.toLowerCase();
        if (
          !['created_at', 'status', 'email', 'slug', 'type', 'updated_at', 'role', 'state'].includes(
            lower
          )
        ) {
          continue;
        }
        const alreadyIndexed = table.indexes.some((idx) =>
          idx.columns.some((c) => c.toLowerCase() === lower)
        );
        if (alreadyIndexed) continue;

        const qualifiedTable =
          dbType === 'SQLSERVER'
            ? `[${table.schema}].[${table.name}]`
            : `"${table.schema}"."${table.name}"`;
        const idxName = `idx_${table.name}_${candidateCol.name}`.replace(/[^a-zA-Z0-9_]/g, '_');
        const ruleKey = `perf-filter-${table.fullName}-${candidateCol.name}`;

        cards.push({
          id: ruleKey,
          ruleKey,
          title: `Otimização de Filtro e Ordenação por "${candidateCol.name}" em ${table.name}`,
          category: 'PERFORMANCE',
          severity: 'MEDIUM',
          targetObject: `${table.schema}.${table.name}.${candidateCol.name}`,
          explanation: `A coluna "${candidateCol.name}" na tabela "${table.name}" é utilizada em filtros ou ordenações, mas não possui índice de cobertura. Consultas filtradas por "${candidateCol.name}" realizarão leitura sequencial completa.`,
          pendingActionExplanation:
            `1) Executar o script de análise para inspecionar a distribuição de valores de "${candidateCol.name}".\n` +
            `2) Usar o prompt da IA para avaliar se a distribuição justifica a criação do índice "${idxName}".\n` +
            `3) Implementar o índice de performance no banco.`,
          expectedGain: 'Consultas paginadas e filtros passam a executar em O(log N) via B-Tree.',
          analysisSql: `SELECT ${candidateCol.name}, COUNT(*) AS ocorrencias\nFROM ${qualifiedTable}\nGROUP BY ${candidateCol.name}\nORDER BY ocorrencias DESC;`,
          aiInspectionPrompt: `Execute o script de inspeção de distribuição na coluna ${candidateCol.name} da tabela ${table.schema}.${table.name} e avalie se realmente faz sentido criar o índice ${idxName} para otimizar consultas.`,
          recommendedSql:
            dbType === 'SQLSERVER'
              ? `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${idxName}' AND object_id = OBJECT_ID('${qualifiedTable}'))\nCREATE INDEX [${idxName}] ON ${qualifiedTable} ([${candidateCol.name}]);`
              : `CREATE INDEX IF NOT EXISTS ${idxName} ON ${qualifiedTable} ("${candidateCol.name}");`,
          status: 'PENDING',
          aiVerdict: 'PENDING',
        });
      }
    }

    // 3. Detect multi-FK associative tables without composite index
    for (const table of allTables) {
      const fks = table.columns.filter((c) => c.foreignKeyTarget);
      if (fks.length < 2) continue;
      const c1 = fks[0];
      const c2 = fks[1];
      const hasComposite = table.indexes.some(
        (idx) =>
          idx.columns.length >= 2 &&
          idx.columns.some((c) => c.toLowerCase() === c1.name.toLowerCase()) &&
          idx.columns.some((c) => c.toLowerCase() === c2.name.toLowerCase())
      );
      if (hasComposite) continue;

      const qualifiedTable =
        dbType === 'SQLSERVER'
          ? `[${table.schema}].[${table.name}]`
          : `"${table.schema}"."${table.name}"`;
      const idxName = `idx_${table.name}_${c1.name}_${c2.name}`.replace(/[^a-zA-Z0-9_]/g, '_');
      const ruleKey = `comp-idx-${table.fullName}-${c1.name}-${c2.name}`;

      cards.push({
        id: ruleKey,
        ruleKey,
        title: `Índice Composto Relacional em ${table.name} (${c1.name}, ${c2.name})`,
        category: 'INDEXING',
        severity: 'MEDIUM',
        targetObject: `${table.schema}.${table.name} (${c1.name}, ${c2.name})`,
        explanation: `A tabela "${table.name}" relaciona entidades através de "${c1.name}" e "${c2.name}", mas não possui um índice composto cobrindo o par de chaves estrangeiras.`,
        pendingActionExplanation:
          `1) Executar o script de análise para medir a cardinalidade combinada de "${c1.name}" e "${c2.name}".\n` +
          `2) Validar com a IA a ordem ideal das colunas no índice composto.\n` +
          `3) Criar o índice composto no banco.`,
        expectedGain: 'Permite Index-Only Scans em junções N:N e evita leituras aleatórias no heap.',
        analysisSql: `SELECT\n    COUNT(*) AS total_vinculos,\n    COUNT(DISTINCT ${c1.name}) AS distintos_col_1,\n    COUNT(DISTINCT ${c2.name}) AS distintos_col_2\nFROM ${qualifiedTable};`,
        aiInspectionPrompt: `Analise a cardinalidade de ${c1.name} e ${c2.name} na tabela ${table.schema}.${table.name} e avalie se o índice composto ${idxName} faz sentido.`,
        recommendedSql:
          dbType === 'SQLSERVER'
            ? `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${idxName}' AND object_id = OBJECT_ID('${qualifiedTable}'))\nCREATE INDEX [${idxName}] ON ${qualifiedTable} ([${c1.name}], [${c2.name}]);`
            : `CREATE INDEX IF NOT EXISTS ${idxName} ON ${qualifiedTable} ("${c1.name}", "${c2.name}");`,
        status: 'PENDING',
        aiVerdict: 'PENDING',
      });
    }

    // 4. Detect wide tables (>= 6 columns) for Planner Statistics & Tuple Health
    for (const table of allTables) {
      if (table.columns.length < 6) continue;
      const qualifiedTable =
        dbType === 'SQLSERVER'
          ? `[${table.schema}].[${table.name}]`
          : `"${table.schema}"."${table.name}"`;
      const ruleKey = `perf-stats-${table.fullName}`;

      cards.push({
        id: ruleKey,
        ruleKey,
        title: `Atualização de Estatísticas do Otimizador em ${table.name}`,
        category: 'PERFORMANCE',
        severity: 'LOW',
        targetObject: `${table.schema}.${table.name}`,
        explanation: `A tabela "${table.name}" possui ${table.columns.length} colunas. Estatísticas defasadas no catálogo do otimizador podem degradar planos de execução em JOINs e filtros.`,
        pendingActionExplanation:
          `1) Executar o script de inspeção no catálogo de estatísticas da tabela "${table.name}".\n` +
          `2) Avaliar com a IA a proporção de leituras sequenciais vs por índice.\n` +
          `3) Executar a calibração de estatísticas no banco.`,
        expectedGain: 'Planos de execução mais precisos pelo otimizador de consultas.',
        analysisSql:
          dbType === 'SQLSERVER'
            ? `SELECT COUNT(*) AS total_registros FROM ${qualifiedTable};`
            : `SELECT relname AS tabela, n_live_tup AS tuplas_vivas, n_dead_tup AS tuplas_mortas, seq_scan AS leituras_sequenciais, COALESCE(idx_scan, 0) AS leituras_indice FROM pg_stat_user_tables WHERE schemaname = '${table.schema}' AND relname = '${table.name}';`,
        aiInspectionPrompt: `Inspecione as estatísticas de tuplas vivas, mortas e varreduras da tabela ${table.schema}.${table.name} e avalie se faz sentido atualizar as estatísticas agora.`,
        recommendedSql:
          dbType === 'SQLSERVER'
            ? `UPDATE STATISTICS ${qualifiedTable};`
            : `ANALYZE ${qualifiedTable};`,
        status: 'PENDING',
        aiVerdict: 'PENDING',
      });
    }

    // 5. Detect tables with sensitive/PII columns for Privilege Hardening
    for (const table of allTables) {
      const sensitiveCols = table.columns.filter((c) =>
        ['password', 'senha', 'secret', 'token', 'email', 'cpf', 'cnpj', 'phone'].some((p) =>
          c.name.toLowerCase().includes(p)
        )
      );
      if (sensitiveCols.length === 0) continue;

      const qualifiedTable =
        dbType === 'SQLSERVER'
          ? `[${table.schema}].[${table.name}]`
          : `"${table.schema}"."${table.name}"`;
      const colsStr = sensitiveCols.map((c) => c.name).join(', ');
      const ruleKey = `sec-pii-${table.fullName}`;

      cards.push({
        id: ruleKey,
        ruleKey,
        title: `Blindagem de Privilégios em Tabela Sensível (${table.name})`,
        category: 'SECURITY',
        severity: 'HIGH',
        targetObject: `${table.schema}.${table.name} (${colsStr})`,
        explanation: `A tabela "${table.name}" contém atributo(s) sensíveis (${colsStr}). Recomenda-se auditar as permissões de tabela e revogar privilégios destrutivos da role PUBLIC.`,
        pendingActionExplanation:
          `1) Executar o script de auditoria no catálogo de permissões para "${table.name}".\n` +
          `2) Validar com a IA se há roles genéricas com permissão de escrita/exclusão.\n` +
          `3) Revogar permissões destrutivas da role PUBLIC.`,
        expectedGain: 'Proteção de dados sensíveis segundo o princípio do menor privilégio.',
        analysisSql:
          dbType === 'SQLSERVER'
            ? `SELECT USER_NAME(grantee_principal_id) AS role_ou_usuario, permission_name AS permissao FROM sys.database_permissions WHERE major_id = OBJECT_ID('${qualifiedTable}');`
            : `SELECT grantee AS role_ou_usuario, privilege_type AS permissao, is_grantable FROM information_schema.role_table_grants WHERE table_schema = '${table.schema}' AND table_name = '${table.name}';`,
        aiInspectionPrompt: `Analise os privilégios concedidos na tabela sensível ${table.schema}.${table.name} (${colsStr}) e avalie se faz sentido revogar permissões destrutivas de PUBLIC.`,
        recommendedSql:
          dbType === 'SQLSERVER'
            ? `REVOKE DELETE, UPDATE ON ${qualifiedTable} FROM PUBLIC;`
            : `REVOKE DELETE, TRUNCATE, UPDATE ON ${qualifiedTable} FROM PUBLIC;`,
        status: 'PENDING',
        aiVerdict: 'PENDING',
      });
    }

    // 6. Always include a Security & Read-Only Isolation diagnostic card
    const sampleTable = allTables[0];
    cards.push({
      id: 'sec-temp-sandbox',
      ruleKey: 'sec-temp-sandbox',
      title: 'Isolamento de Escrita com Tabelas Temporárias de Sessão',
      category: 'SECURITY',
      severity: 'LOW',
      targetObject: sampleTable ? `${sampleTable.schema}.${sampleTable.name}` : 'Sessão Ativa',
      explanation:
        'Para processar agregações complexas sem risco de alterar tabelas físicas em produção, utilize tabelas temporárias de sessão. O motor de segurança permite criar, popular e remover tabelas temporárias mantendo as tabelas reais bloqueadas contra escrita.',
      pendingActionExplanation:
        '1) Executar o script de inspeção da sessão ativa.\n2) Validar com a IA o isolamento de sessão.\n3) Testar e registrar a execução do sandbox temporário.',
      expectedGain: '100% de proteção contra alterações acidentais em tabelas de produção durante análises.',
      analysisSql:
        dbType === 'SQLSERVER'
          ? `SELECT DB_NAME() AS banco_ativo, @@SPID AS sessao_id, SUSER_SNAME() AS usuario_conectado;`
          : `SELECT current_database() AS banco_ativo, current_user AS usuario_conectado, current_setting('transaction_read_only') AS modo_somente_leitura;`,
      aiInspectionPrompt:
        'Inspecione os parâmetros da sessão ativa no banco e confirme se o isolamento de escrita com tabelas temporárias está operacional.',
      recommendedSql:
        dbType === 'SQLSERVER'
          ? `CREATE TABLE #temp_diagnostico (\n    Chave INT NOT NULL,\n    Resumo NVARCHAR(120) NOT NULL\n);\n\nINSERT INTO #temp_diagnostico (Chave, Resumo)\nVALUES (1, 'Processamento isolado em sessao temporaria');\n\nSELECT * FROM #temp_diagnostico;\n\nDROP TABLE #temp_diagnostico;`
          : `CREATE TEMP TABLE temp_diagnostico (\n    chave INT NOT NULL,\n    resumo VARCHAR(120) NOT NULL\n);\n\nINSERT INTO temp_diagnostico (chave, resumo)\nVALUES (1, 'Processamento isolado em sessao temporaria');\n\nSELECT * FROM temp_diagnostico;\n\nDROP TABLE temp_diagnostico;`,
      status: 'PENDING',
      aiVerdict: 'PENDING',
    });

    return limitInitial ? cards.slice(0, 9) : cards;
  }
}
