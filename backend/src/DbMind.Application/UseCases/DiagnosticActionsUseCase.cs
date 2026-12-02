using System.Text.RegularExpressions;
using DbMind.Application.Ports;
using DbMind.Domain.Entities;
using DbMind.Domain.Exceptions;
using DbMind.Domain.Security;
using DbMind.Domain.ValueObjects;

namespace DbMind.Application.UseCases;

public sealed record AnalyzeDiagnosticsRequestDto(
    bool IsReanalysis = false);

public sealed record AnalyzeDiagnosticsResponseDto(
    Guid ConnectionId,
    DatabaseType DatabaseType,
    int TotalItemsCount,
    int NewlyDiscoveredCount,
    int AppliedCount,
    int InspectedCount,
    IReadOnlyList<DiagnosticActionRecord> Items);

public sealed record RunDiagnosticInspectionRequestDto(
    string RuleKey,
    string AnalysisSql,
    string AiInspectionPrompt,
    string ProposedRemediationSql,
    bool RunAiEvaluation = true);

public sealed record ImplementDiagnosticRemediationRequestDto(
    string RuleKey,
    string RemediationSql);

public sealed partial class DiagnosticActionsUseCase
{
    private const int InitialDiscoveryWaveSize = 9;
    private const int ReanalysisDiscoveryWaveSize = 6;

    private readonly IConnectionRepository _connectionRepository;
    private readonly ISchemaExtractor _schemaExtractor;
    private readonly IDiagnosticActionRepository _diagnosticRepository;
    private readonly ISafeSqlExecutor _safeSqlExecutor;
    private readonly ISqlFirewallValidator _sqlFirewallValidator;
    private readonly IAiSqlGenerator _aiSqlGenerator;

    public DiagnosticActionsUseCase(
        IConnectionRepository connectionRepository,
        ISchemaExtractor schemaExtractor,
        IDiagnosticActionRepository diagnosticRepository,
        ISafeSqlExecutor safeSqlExecutor,
        ISqlFirewallValidator sqlFirewallValidator,
        IAiSqlGenerator aiSqlGenerator)
    {
        _connectionRepository = connectionRepository;
        _schemaExtractor = schemaExtractor;
        _diagnosticRepository = diagnosticRepository;
        _safeSqlExecutor = safeSqlExecutor;
        _sqlFirewallValidator = sqlFirewallValidator;
        _aiSqlGenerator = aiSqlGenerator;
    }

    public async Task<IReadOnlyList<DiagnosticActionRecord>> ListSavedActionsAsync(
        Guid connectionId,
        CancellationToken cancellationToken = default)
    {
        return await _diagnosticRepository.ListByConnectionAsync(connectionId, cancellationToken);
    }

    public async Task<AnalyzeDiagnosticsResponseDto> AnalyzeDatabaseAsync(
        Guid connectionId,
        bool isReanalysis,
        CancellationToken cancellationToken = default)
    {
        var schemaContext = await _schemaExtractor.ExtractSchemaOnlyAsync(connectionId, cancellationToken);
        var savedItems = (await _diagnosticRepository.ListByConnectionAsync(connectionId, cancellationToken)).ToList();

        // Build the complete grounded pool of real diagnostic opportunities from the current schema
        var groundedPool = BuildGroundedDiagnosticPool(connectionId, schemaContext);

        // Reset previous IsNewlyDiscovered flags before evaluating this pass
        foreach (var existing in savedItems)
        {
            existing.IsNewlyDiscovered = false;

            // If an indexing item was pending/inspected, check if the index now physically exists in the schema
            if (existing.Status != "APPLIED" &&
                existing.Category == "INDEXING" &&
                IsIndexRecommendationAlreadySatisfiedInSchema(existing, schemaContext))
            {
                existing.Status = "APPLIED";
                existing.AppliedAt ??= DateTimeOffset.UtcNow;
                existing.UpdatedAt = DateTimeOffset.UtcNow;
                existing.ImplementationNotes ??= "Índice detectado fisicamente no catálogo do banco durante a reanálise.";
            }
        }

        var existingKeys = new HashSet<string>(
            savedItems.Select(x => x.RuleKey),
            StringComparer.OrdinalIgnoreCase);

        int newlyAddedCount = 0;

        if (savedItems.Count == 0)
        {
            // First analysis for this connection: select a balanced initial wave across INDEXING, PERFORMANCE, SECURITY
            var initialWave = SelectBalancedWave(groundedPool, existingKeys, InitialDiscoveryWaveSize);
            foreach (var item in initialWave)
            {
                item.IsNewlyDiscovered = isReanalysis;
                savedItems.Add(item);
                existingKeys.Add(item.RuleKey);
            }
            newlyAddedCount = initialWave.Count;
        }
        else if (isReanalysis)
        {
            // Re-analysis requested: find NEW genuine schema-grounded items that were not yet surfaced
            var nextWave = SelectBalancedWave(groundedPool, existingKeys, ReanalysisDiscoveryWaveSize);
            foreach (var newItem in nextWave)
            {
                newItem.IsNewlyDiscovered = true;
                savedItems.Add(newItem);
                existingKeys.Add(newItem.RuleKey);
                newlyAddedCount++;
            }
        }

        // Order items so newly discovered items and high-priority pending items appear prominently
        var orderedItems = savedItems
            .OrderByDescending(x => x.IsNewlyDiscovered)
            .ThenBy(x => x.Status == "APPLIED" ? 2 : x.Status == "INSPECTED" ? 1 : 0)
            .ThenBy(x => x.Severity == "HIGH" ? 0 : x.Severity == "MEDIUM" ? 1 : 2)
            .ThenByDescending(x => x.UpdatedAt)
            .ToList();

        await _diagnosticRepository.SaveManyAsync(connectionId, orderedItems, cancellationToken);

        return new AnalyzeDiagnosticsResponseDto(
            ConnectionId: connectionId,
            DatabaseType: schemaContext.DatabaseType,
            TotalItemsCount: orderedItems.Count,
            NewlyDiscoveredCount: newlyAddedCount,
            AppliedCount: orderedItems.Count(x => x.Status == "APPLIED"),
            InspectedCount: orderedItems.Count(x => x.Status is "INSPECTED" or "APPLIED"),
            Items: orderedItems);
    }

    public async Task<DiagnosticActionRecord> RunInspectionAndEvaluateAsync(
        Guid connectionId,
        RunDiagnosticInspectionRequestDto request,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(request.RuleKey);
        ArgumentException.ThrowIfNullOrWhiteSpace(request.AnalysisSql);

        var connection = await _connectionRepository.GetByIdAsync(connectionId, cancellationToken)
            ?? throw new KeyNotFoundException($"Conexão de banco de dados '{connectionId}' não encontrada.");

        // 1. Validate that the inspection script is safe to execute (SELECT / read-only or temp table)
        var validation = _sqlFirewallValidator.ValidatePreFlight(request.AnalysisSql, connection.DatabaseType);
        var validatedCommand = ValidatedSqlCommand.CreateFromApprovedValidation(request.AnalysisSql, validation);

        // 2. Execute the inspection script against the target database
        var executionResult = await _safeSqlExecutor.ExecuteValidatedQueryAsync(
            connectionId,
            validatedCommand,
            cancellationToken);

        // 3. Load or initialize the DiagnosticActionRecord
        var record = await _diagnosticRepository.GetByRuleKeyAsync(connectionId, request.RuleKey, cancellationToken);
        if (record is null)
        {
            var analyzed = await AnalyzeDatabaseAsync(connectionId, isReanalysis: false, cancellationToken);
            record = analyzed.Items.FirstOrDefault(x =>
                string.Equals(x.RuleKey, request.RuleKey, StringComparison.OrdinalIgnoreCase))
                ?? new DiagnosticActionRecord
                {
                    Id = Guid.NewGuid(),
                    ConnectionId = connectionId,
                    RuleKey = request.RuleKey,
                    Title = request.RuleKey,
                    AnalysisSql = request.AnalysisSql,
                    AiInspectionPrompt = request.AiInspectionPrompt,
                    RecommendedSql = request.ProposedRemediationSql
                };
        }

        var sampleRows = executionResult.Data.Take(25).ToList();
        record.LastInspectionSqlExecuted = request.AnalysisSql;
        record.LastInspectionResult = new DiagnosticInspectionResult(
            ExecutedAt: DateTimeOffset.UtcNow,
            ExecutionTimeMs: executionResult.ExecutionTimeMs,
            RowsReturned: executionResult.RowsAffected,
            Columns: executionResult.Columns,
            SampleRows: sampleRows);

        if (!string.IsNullOrWhiteSpace(request.AiInspectionPrompt))
        {
            record.AiInspectionPrompt = request.AiInspectionPrompt.Trim();
        }

        if (!string.IsNullOrWhiteSpace(request.ProposedRemediationSql))
        {
            record.RecommendedSql = request.ProposedRemediationSql.Trim();
        }

        // 4. If requested, run the AI evaluation over the live inspection result
        if (request.RunAiEvaluation)
        {
            var schemaContext = await _schemaExtractor.ExtractSchemaOnlyAsync(connectionId, cancellationToken);
            var aiEval = await _aiSqlGenerator.EvaluateDiagnosticInspectionAsync(
                new DiagnosticAiEvaluationInput(
                    SchemaContext: schemaContext,
                    Category: record.Category,
                    Title: record.Title,
                    TargetObject: record.TargetObject,
                    PendingActionExplanation: record.PendingActionExplanation,
                    AnalysisSql: request.AnalysisSql,
                    AiInspectionPrompt: record.AiInspectionPrompt,
                    ProposedRemediationSql: record.RecommendedSql,
                    InspectionQueryResult: executionResult),
                cancellationToken);

            record.AiVerdict = aiEval.Verdict;
            record.AiEvaluationSummary = aiEval.EvaluationSummary;
            if (!string.IsNullOrWhiteSpace(aiEval.RefinedRemediationSql))
            {
                record.RecommendedSql = aiEval.RefinedRemediationSql;
            }
        }
        else if (record.AiVerdict == "PENDING")
        {
            record.AiVerdict = "RECOMMENDED";
            record.AiEvaluationSummary =
                $"Script de inspeção executado com sucesso ({executionResult.RowsAffected} linha(s) retornada(s) em {executionResult.ExecutionTimeMs} ms).";
        }

        if (record.Status != "APPLIED")
        {
            record.Status = "INSPECTED";
        }

        record.InspectedAt = DateTimeOffset.UtcNow;
        record.UpdatedAt = DateTimeOffset.UtcNow;

        await _diagnosticRepository.SaveOrUpdateAsync(record, cancellationToken);
        return record;
    }

    public async Task<DiagnosticActionRecord> ImplementRemediationAsync(
        Guid connectionId,
        ImplementDiagnosticRemediationRequestDto request,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(request.RuleKey);
        ArgumentException.ThrowIfNullOrWhiteSpace(request.RemediationSql);

        var connection = await _connectionRepository.GetByIdAsync(connectionId, cancellationToken)
            ?? throw new KeyNotFoundException($"Conexão de banco de dados '{connectionId}' não encontrada.");

        // 1. Validate that the remediation SQL is a safe, non-destructive improvement (e.g. CREATE INDEX, ANALYZE, REVOKE FROM PUBLIC, COMMENT ON, TEMP TABLE)
        ValidateSafeRemediationScript(request.RemediationSql, connection.DatabaseType);

        // 2. Load or initialize the record
        var record = await _diagnosticRepository.GetByRuleKeyAsync(connectionId, request.RuleKey, cancellationToken);
        if (record is null)
        {
            var analyzed = await AnalyzeDatabaseAsync(connectionId, isReanalysis: false, cancellationToken);
            record = analyzed.Items.FirstOrDefault(x =>
                string.Equals(x.RuleKey, request.RuleKey, StringComparison.OrdinalIgnoreCase))
                ?? new DiagnosticActionRecord
                {
                    Id = Guid.NewGuid(),
                    ConnectionId = connectionId,
                    RuleKey = request.RuleKey,
                    Title = request.RuleKey,
                    RecommendedSql = request.RemediationSql
                };
        }

        // 3. Execute the remediation SQL on the target database
        var executionResult = await _safeSqlExecutor.ExecuteDiagnosticRemediationAsync(
            connectionId,
            request.RemediationSql,
            cancellationToken);

        record.RecommendedSql = request.RemediationSql.Trim();
        record.AppliedSqlScript = request.RemediationSql.Trim();
        record.AppliedExecutionTimeMs = executionResult.ExecutionTimeMs;
        record.Status = "APPLIED";
        if (record.AiVerdict == "PENDING")
        {
            record.AiVerdict = "RECOMMENDED";
        }
        record.AppliedAt = DateTimeOffset.UtcNow;
        record.UpdatedAt = DateTimeOffset.UtcNow;
        record.ImplementationNotes =
            $"Melhoria implementada com sucesso no banco '{connection.DatabaseName}' em {executionResult.ExecutionTimeMs} ms.";

        await _diagnosticRepository.SaveOrUpdateAsync(record, cancellationToken);
        return record;
    }

    public static void ValidateSafeRemediationScript(string sqlScript, DatabaseType databaseType)
    {
        if (string.IsNullOrWhiteSpace(sqlScript))
        {
            throw new SqlFirewallBlockedException(
                [new SqlFirewallViolation("EMPTY_REMEDIATION_SCRIPT", "O script de correção está vazio.", 1, 1)]);
        }

        // Strip single-line and block comments before inspecting statements so commented-out text does not trigger false blocks
        string uncommented = SqlBlockCommentRegex().Replace(sqlScript, " ");
        uncommented = SqlLineCommentRegex().Replace(uncommented, " ").Trim();

        if (string.IsNullOrWhiteSpace(uncommented))
        {
            throw new SqlFirewallBlockedException(
                [new SqlFirewallViolation("COMMENT_ONLY_SCRIPT", "O script contém apenas comentários SQL. Descomente ou informe o comando DDL/SQL para implementar a ação.", 1, 1)]);
        }

        // Block dangerous OS/system functions
        if (DangerousSystemCallRegex().IsMatch(uncommented))
        {
            throw new SqlFirewallBlockedException(
                [new SqlFirewallViolation("DANGEROUS_FUNCTION_FORBIDDEN", "Funções de sistema operacional ou leitura de arquivos são estritamente proibidas.", 1, 1)]);
        }

        // Block destructive data loss commands on physical tables:
        // - TRUNCATE TABLE
        // - DELETE FROM (unless targeting #temp or temp_)
        // - DROP DATABASE / DROP SCHEMA / DROP VIEW / DROP INDEX
        // - DROP TABLE (unless targeting #temp or temp_)
        if (DestructiveDropOrTruncateRegex().IsMatch(uncommented))
        {
            throw new SqlFirewallBlockedException(
                [new SqlFirewallViolation("DESTRUCTIVE_REMEDIATION_FORBIDDEN", "Comandos destrutivos (TRUNCATE, DROP DATABASE/SCHEMA) são bloqueados mesmo em ações de melhoria.", 1, 1)]);
        }

        foreach (Match dropTableMatch in DropTableTargetRegex().Matches(uncommented))
        {
            string target = dropTableMatch.Groups[1].Value.Trim('"', '[', ']');
            bool isTemp = target.StartsWith('#') ||
                          target.StartsWith("temp_", StringComparison.OrdinalIgnoreCase) ||
                          target.StartsWith("pg_temp", StringComparison.OrdinalIgnoreCase);
            if (!isTemp)
            {
                throw new SqlFirewallBlockedException(
                    [new SqlFirewallViolation("DROP_PHYSICAL_TABLE_FORBIDDEN", $"DROP TABLE na tabela física '{target}' é estritamente proibido.", 1, 1)]);
            }
        }

        foreach (Match deleteMatch in DeleteTargetRegex().Matches(uncommented))
        {
            string target = deleteMatch.Groups[1].Value.Trim('"', '[', ']');
            bool isTemp = target.StartsWith('#') ||
                          target.StartsWith("temp_", StringComparison.OrdinalIgnoreCase) ||
                          target.StartsWith("pg_temp", StringComparison.OrdinalIgnoreCase);
            if (!isTemp)
            {
                throw new SqlFirewallBlockedException(
                    [new SqlFirewallViolation("DELETE_PHYSICAL_TABLE_FORBIDDEN", $"DELETE na tabela física '{target}' não é permitido em scripts de melhoria estrutural.", 1, 1)]);
            }
        }
    }

    public static IReadOnlyList<DiagnosticActionRecord> BuildGroundedDiagnosticPool(
        Guid connectionId,
        DatabaseSchemaContext schemaContext)
    {
        var pool = new List<DiagnosticActionRecord>();
        var dbType = schemaContext.DatabaseType;
        var allTables = schemaContext.Tables
            .Where(t => !t.TableName.StartsWith("vw_", StringComparison.OrdinalIgnoreCase) &&
                        !t.TableName.StartsWith("v_", StringComparison.OrdinalIgnoreCase))
            .ToList();

        // 1. INDEXING: Foreign Keys without covering index
        foreach (var table in allTables)
        {
            string qualifiedTable = QualifyTable(table.SchemaName, table.TableName, dbType);

            foreach (var col in table.Columns)
            {
                if (string.IsNullOrWhiteSpace(col.ForeignKeyTarget) || col.IsPrimaryKey)
                {
                    continue;
                }

                bool hasCoveringIndex = table.Indexes.Any(idx =>
                    idx.Columns.Count > 0 &&
                    string.Equals(idx.Columns[0], col.ColumnName, StringComparison.OrdinalIgnoreCase));

                if (!hasCoveringIndex)
                {
                    string idxName = SanitizeIdentifier($"idx_{table.TableName}_{col.ColumnName}");
                    string cleanTarget = col.ForeignKeyTarget.Replace("\"", "");
                    string qCol = QualifyColumn(col.ColumnName, dbType);

                    string analysisSql = dbType == DatabaseType.SqlServer
                        ? $"""
                          SELECT
                              COUNT(*) AS total_registros,
                              COUNT(DISTINCT {qCol}) AS chaves_distintas,
                              SUM(CASE WHEN {qCol} IS NULL THEN 1 ELSE 0 END) AS valores_nulos
                          FROM {qualifiedTable};
                          """
                        : $"""
                          SELECT
                              COUNT(*) AS total_registros,
                              COUNT(DISTINCT {qCol}) AS chaves_distintas,
                              COUNT(*) FILTER (WHERE {qCol} IS NULL) AS valores_nulos,
                              COALESCE((SELECT seq_scan FROM pg_stat_user_tables WHERE schemaname = '{table.SchemaName}' AND relname = '{table.TableName}'), 0) AS varreduras_sequenciais
                          FROM {qualifiedTable};
                          """;

                    string remediationSql = BuildCreateIndexDdl(
                        dbType,
                        table.SchemaName,
                        table.TableName,
                        idxName,
                        [col.ColumnName],
                        isUnique: false);

                    pool.Add(new DiagnosticActionRecord
                    {
                        ConnectionId = connectionId,
                        RuleKey = $"fk-idx-{table.SchemaName}.{table.TableName}-{col.ColumnName}",
                        Category = "INDEXING",
                        Severity = "HIGH",
                        Title = $"Criar Índice B-Tree na Chave Estrangeira {table.TableName} ({col.ColumnName})",
                        TargetObject = $"{table.SchemaName}.{table.TableName}.{col.ColumnName}",
                        Explanation =
                            $"A coluna de chave estrangeira '{col.ColumnName}' referencia {cleanTarget}, porém não possui um índice secundário cujo prefixo seja esta coluna. Consultas com JOIN e validações de integridade referencial (ON DELETE/UPDATE) exigem leitura sequencial completa (Sequential Scan) na tabela '{table.TableName}'.",
                        PendingActionExplanation =
                            $"1) Executar o script de inspeção para medir a volumetria atual de '{table.TableName}', a quantidade de chaves distintas em '{col.ColumnName}' e o número de varreduras sequenciais.\n" +
                            $"2) Solicitar a avaliação da IA sobre os dados reais coletados para confirmar se o índice '{idxName}' trará ganho real de seletividade.\n" +
                            $"3) Executar o comando DDL de criação do índice B-Tree no banco de dados.",
                        ExpectedGain = "Redução de até 85% no custo de I/O em JOINs e eliminação de table locks em exclusões na tabela pai.",
                        AnalysisSql = analysisSql,
                        AiInspectionPrompt =
                            $"Execute o script de inspeção na tabela {table.SchemaName}.{table.TableName} para a chave estrangeira {col.ColumnName} (que referencia {cleanTarget}). Com base no total de registros, cardinalidade de chaves distintas e número de varreduras sequenciais retornados pelo banco, avalie se realmente faz sentido criar o índice '{idxName}' agora e confirme o script DDL ideal.",
                        RecommendedSql = remediationSql
                    });
                }
            }
        }

        // 2. INDEXING: Tables without Primary Key
        foreach (var table in allTables)
        {
            if (table.Columns.Any(c => c.IsPrimaryKey) || table.Columns.Count == 0)
            {
                continue;
            }

            var candidateCol = table.Columns.FirstOrDefault(c =>
                c.ColumnName.Equals("id", StringComparison.OrdinalIgnoreCase) ||
                c.ColumnName.EndsWith("_id", StringComparison.OrdinalIgnoreCase) ||
                c.ColumnName.Equals("uuid", StringComparison.OrdinalIgnoreCase) ||
                c.ColumnName.Equals("code", StringComparison.OrdinalIgnoreCase)) ?? table.Columns[0];

            string qualifiedTable = QualifyTable(table.SchemaName, table.TableName, dbType);
            string qCol = QualifyColumn(candidateCol.ColumnName, dbType);
            string idxName = SanitizeIdentifier($"ux_{table.TableName}_{candidateCol.ColumnName}");

            pool.Add(new DiagnosticActionRecord
            {
                ConnectionId = connectionId,
                RuleKey = $"no-pk-{table.SchemaName}.{table.TableName}",
                Category = "INDEXING",
                Severity = "HIGH",
                Title = $"Ausência de Chave Primária / Índice Único em {table.TableName}",
                TargetObject = $"{table.SchemaName}.{table.TableName}.{candidateCol.ColumnName}",
                Explanation =
                    $"A tabela '{table.TableName}' não possui uma Chave Primária (PRIMARY KEY) declarada no esquema. Tabelas sem PK sofrem degradação em replicação lógica, paginação por cursor e identificação unívoca de tuplas.",
                PendingActionExplanation =
                    $"1) Executar o script de análise para verificar se a coluna candidata '{candidateCol.ColumnName}' possui valores duplicados ou nulos.\n" +
                    $"2) Avaliar com a IA se '{candidateCol.ColumnName}' pode receber um índice único ou chave primária sem violar os dados existentes.\n" +
                    $"3) Aplicar o índice de unicidade/identidade na tabela '{table.TableName}'.",
                ExpectedGain = "Garantia de integridade de identidade por linha e busca pontual em O(log N).",
                AnalysisSql =
                    $"""
                    SELECT
                        COUNT(*) AS total_linhas,
                        COUNT(DISTINCT {qCol}) AS valores_unicos,
                        COUNT(*) - COUNT(DISTINCT {qCol}) AS duplicatas_detectadas,
                        SUM(CASE WHEN {qCol} IS NULL THEN 1 ELSE 0 END) AS nulos_detectados
                    FROM {qualifiedTable};
                    """,
                AiInspectionPrompt =
                    $"Inspecione os resultados da tabela {table.SchemaName}.{table.TableName} que atualmente não possui PRIMARY KEY. Verifique se a coluna candidata '{candidateCol.ColumnName}' possui duplicatas_detectadas = 0 e nulos_detectados = 0, avalie se faz sentido criar o índice único ou chave primária e forneça o script SQL seguro.",
                RecommendedSql = BuildCreateIndexDdl(
                    dbType,
                    table.SchemaName,
                    table.TableName,
                    idxName,
                    [candidateCol.ColumnName],
                    isUnique: false)
            });
        }

        // 3. INDEXING: Natural Lookup Columns (slug, email, code, username, document, token, external_id) without index
        string[] lookupPatterns = ["slug", "email", "username", "code", "sku", "cpf", "cnpj", "document", "external_id", "handle"];
        foreach (var table in allTables)
        {
            string qualifiedTable = QualifyTable(table.SchemaName, table.TableName, dbType);

            foreach (var col in table.Columns)
            {
                if (col.IsPrimaryKey || !string.IsNullOrWhiteSpace(col.ForeignKeyTarget))
                {
                    continue;
                }

                string lower = col.ColumnName.ToLowerInvariant();
                if (!lookupPatterns.Any(p => lower == p || lower.EndsWith($"_{p}", StringComparison.Ordinal)))
                {
                    continue;
                }

                bool alreadyIndexed = table.Indexes.Any(idx =>
                    idx.Columns.Any(c => string.Equals(c, col.ColumnName, StringComparison.OrdinalIgnoreCase)));
                if (alreadyIndexed)
                {
                    continue;
                }

                string qCol = QualifyColumn(col.ColumnName, dbType);
                string idxName = SanitizeIdentifier($"idx_{table.TableName}_{col.ColumnName}_lookup");

                pool.Add(new DiagnosticActionRecord
                {
                    ConnectionId = connectionId,
                    RuleKey = $"lookup-idx-{table.SchemaName}.{table.TableName}-{col.ColumnName}",
                    Category = "INDEXING",
                    Severity = "MEDIUM",
                    Title = $"Indexação de Busca Direta (Lookup) em {table.TableName}.{col.ColumnName}",
                    TargetObject = $"{table.SchemaName}.{table.TableName}.{col.ColumnName}",
                    Explanation =
                        $"A coluna '{col.ColumnName}' ({col.DataType}) na tabela '{table.TableName}' tem perfil de identificador de busca textual/natural (lookup), mas não possui índice secundário. Consultas com cláusula WHERE {col.ColumnName} = '...' farão Full Table Scan.",
                    PendingActionExplanation =
                        $"1) Executar o script de análise para medir a taxa de unicidade e preenchimento de '{col.ColumnName}'.\n" +
                        $"2) Validar com a IA se a seletividade da coluna justifica um índice B-Tree padrão ou UNIQUE.\n" +
                        $"3) Criar o índice '{idxName}' para acelerar buscas pontuais.",
                    ExpectedGain = "Aceleração de buscas pontuais por identificador natural de O(N) para O(log N).",
                    AnalysisSql =
                        $"""
                        SELECT
                            COUNT(*) AS total_registros,
                            COUNT({qCol}) AS preenchidos,
                            COUNT(DISTINCT {qCol}) AS distintos
                        FROM {qualifiedTable};
                        """,
                    AiInspectionPrompt =
                        $"Execute o script de inspeção na coluna de busca '{col.ColumnName}' da tabela {table.SchemaName}.{table.TableName}. Analise a relação entre registros preenchidos e valores distintos para verificar se faz sentido criar um índice B-Tree (ou UNIQUE INDEX) e confirme o DDL recomendado.",
                    RecommendedSql = BuildCreateIndexDdl(
                        dbType,
                        table.SchemaName,
                        table.TableName,
                        idxName,
                        [col.ColumnName],
                        isUnique: false)
                });
            }
        }

        // 4. PERFORMANCE: Temporal Columns (created_at, updated_at, published_at, date, timestamp) used in ORDER BY / Range Queries
        string[] temporalNames = ["created_at", "updated_at", "published_at", "deleted_at", "expires_at", "scheduled_at", "event_date", "created_on"];
        foreach (var table in allTables)
        {
            var temporalCol = table.Columns.FirstOrDefault(c =>
                !c.IsPrimaryKey &&
                (temporalNames.Contains(c.ColumnName.ToLowerInvariant()) ||
                 c.DataType.Contains("timestamp", StringComparison.OrdinalIgnoreCase) ||
                 c.DataType.Contains("datetime", StringComparison.OrdinalIgnoreCase)));

            if (temporalCol is null)
            {
                continue;
            }

            bool hasTemporalIndex = table.Indexes.Any(idx =>
                idx.Columns.Any(c => string.Equals(c, temporalCol.ColumnName, StringComparison.OrdinalIgnoreCase)));
            if (hasTemporalIndex)
            {
                continue;
            }

            string qualifiedTable = QualifyTable(table.SchemaName, table.TableName, dbType);
            string qCol = QualifyColumn(temporalCol.ColumnName, dbType);
            string idxName = SanitizeIdentifier($"idx_{table.TableName}_{temporalCol.ColumnName}");

            pool.Add(new DiagnosticActionRecord
            {
                ConnectionId = connectionId,
                RuleKey = $"perf-temporal-{table.SchemaName}.{table.TableName}-{temporalCol.ColumnName}",
                Category = "PERFORMANCE",
                Severity = "MEDIUM",
                Title = $"Otimização de Ordenação e Filtro Temporal em {table.TableName} ({temporalCol.ColumnName})",
                TargetObject = $"{table.SchemaName}.{table.TableName}.{temporalCol.ColumnName}",
                Explanation =
                    $"A coluna temporal '{temporalCol.ColumnName}' ({temporalCol.DataType}) na tabela '{table.TableName}' não possui índice de cobertura. Listagens paginadas (ORDER BY {temporalCol.ColumnName} DESC) e filtros por janela de data exigem ordenação em memória/disco (Sort Spill).",
                PendingActionExplanation =
                    $"1) Executar o script de inspeção para verificar a amplitude temporal (data mínima e máxima), quantidade de linhas e nulos em '{temporalCol.ColumnName}'.\n" +
                    $"2) Pedir para a IA avaliar se a volumetria e distribuição temporal justificam o índice de ordenação.\n" +
                    $"3) Implementar o índice em '{temporalCol.ColumnName}' e atualizar as estatísticas da tabela.",
                ExpectedGain = "Eliminação de etapas caras de Sort em memória/disco durante paginações de registros recentes.",
                AnalysisSql =
                    $"""
                    SELECT
                        COUNT(*) AS total_registros,
                        COUNT({qCol}) AS registros_com_data,
                        MIN({qCol}) AS menor_data,
                        MAX({qCol}) AS maior_data
                    FROM {qualifiedTable};
                    """,
                AiInspectionPrompt =
                    $"Analise os dados retornados pelo script de inspeção da coluna temporal '{temporalCol.ColumnName}' na tabela {table.SchemaName}.{table.TableName} (total de registros e intervalo entre menor_data e maior_data). Avalie se faz sentido criar o índice '{idxName}' para otimizar consultas recentes e relatórios por período.",
                RecommendedSql = BuildCreateIndexDdl(
                    dbType,
                    table.SchemaName,
                    table.TableName,
                    idxName,
                    [temporalCol.ColumnName],
                    isUnique: false)
            });
        }

        // 5. PERFORMANCE: Status / Type / State / Boolean Discriminator Filter Optimization
        string[] filterColNames = ["status", "state", "type", "kind", "role", "stage", "is_active", "active", "enabled", "visibility"];
        foreach (var table in allTables)
        {
            var filterCol = table.Columns.FirstOrDefault(c =>
                !c.IsPrimaryKey &&
                filterColNames.Contains(c.ColumnName.ToLowerInvariant()));

            if (filterCol is null)
            {
                continue;
            }

            bool hasFilterIndex = table.Indexes.Any(idx =>
                idx.Columns.Any(c => string.Equals(c, filterCol.ColumnName, StringComparison.OrdinalIgnoreCase)));
            if (hasFilterIndex)
            {
                continue;
            }

            string qualifiedTable = QualifyTable(table.SchemaName, table.TableName, dbType);
            string qCol = QualifyColumn(filterCol.ColumnName, dbType);
            string idxName = SanitizeIdentifier($"idx_{table.TableName}_{filterCol.ColumnName}");
            string topClause = dbType == DatabaseType.SqlServer ? "TOP 15 " : "";
            string limitClause = dbType == DatabaseType.SqlServer ? "" : "\nLIMIT 15";

            pool.Add(new DiagnosticActionRecord
            {
                ConnectionId = connectionId,
                RuleKey = $"perf-filter-{table.SchemaName}.{table.TableName}-{filterCol.ColumnName}",
                Category = "PERFORMANCE",
                Severity = "MEDIUM",
                Title = $"Otimização de Filtro por '{filterCol.ColumnName}' na tabela {table.TableName}",
                TargetObject = $"{table.SchemaName}.{table.TableName}.{filterCol.ColumnName}",
                Explanation =
                    $"A coluna discriminadora '{filterCol.ColumnName}' ({filterCol.DataType}) é frequentemente usada em filtros operacionais (WHERE {filterCol.ColumnName} = ...), mas a tabela '{table.TableName}' não possui índice cobrindo este atributo.",
                PendingActionExplanation =
                    $"1) Executar o script de inspeção para levantar o histograma de distribuição de valores em '{filterCol.ColumnName}'.\n" +
                    $"2) Solicitar que a IA avalie a assimetria (skewness) dos valores: se houver poucos valores distintos ou uma categoria minoritária muito consultada, a IA indicará se cabe um índice composto, parcial ou apenas atualização de estatísticas.\n" +
                    $"3) Implementar a melhoria recomendada no banco.",
                ExpectedGain = "Filtragem rápida por estado/categoria e melhores estimativas de cardinalidade pelo otimizador.",
                AnalysisSql =
                    $"SELECT {topClause}{qCol} AS valor_categoria, COUNT(*) AS ocorrencias\nFROM {qualifiedTable}\nGROUP BY {qCol}\nORDER BY ocorrencias DESC{limitClause};",
                AiInspectionPrompt =
                    $"Execute a inspeção de distribuição de valores da coluna '{filterCol.ColumnName}' na tabela {table.SchemaName}.{table.TableName}. Avalie a cardinalidade e a concentração de registros por categoria para decidir se faz sentido criar um índice B-Tree, um índice parcial (filtered index) ou composto, e gere o script ideal.",
                RecommendedSql = BuildCreateIndexDdl(
                    dbType,
                    table.SchemaName,
                    table.TableName,
                    idxName,
                    [filterCol.ColumnName],
                    isUnique: false)
            });
        }

        // 6. INDEXING / PERFORMANCE: Composite Index for Multi-FK / Associative Tables
        foreach (var table in allTables)
        {
            var fkCols = table.Columns
                .Where(c => !string.IsNullOrWhiteSpace(c.ForeignKeyTarget))
                .ToList();

            if (fkCols.Count < 2)
            {
                continue;
            }

            var firstFk = fkCols[0];
            var secondFk = fkCols[1];

            bool hasComposite = table.Indexes.Any(idx =>
                idx.Columns.Count >= 2 &&
                idx.Columns.Any(c => string.Equals(c, firstFk.ColumnName, StringComparison.OrdinalIgnoreCase)) &&
                idx.Columns.Any(c => string.Equals(c, secondFk.ColumnName, StringComparison.OrdinalIgnoreCase)));

            if (hasComposite)
            {
                continue;
            }

            string qualifiedTable = QualifyTable(table.SchemaName, table.TableName, dbType);
            string qCol1 = QualifyColumn(firstFk.ColumnName, dbType);
            string qCol2 = QualifyColumn(secondFk.ColumnName, dbType);
            string idxName = SanitizeIdentifier($"idx_{table.TableName}_{firstFk.ColumnName}_{secondFk.ColumnName}");

            pool.Add(new DiagnosticActionRecord
            {
                ConnectionId = connectionId,
                RuleKey = $"comp-idx-{table.SchemaName}.{table.TableName}-{firstFk.ColumnName}-{secondFk.ColumnName}",
                Category = "INDEXING",
                Severity = "MEDIUM",
                Title = $"Índice Composto Relacional em {table.TableName} ({firstFk.ColumnName}, {secondFk.ColumnName})",
                TargetObject = $"{table.SchemaName}.{table.TableName} ({firstFk.ColumnName}, {secondFk.ColumnName})",
                Explanation =
                    $"A tabela '{table.TableName}' atua na junção entre múltiplas entidades através de '{firstFk.ColumnName}' e '{secondFk.ColumnName}', mas não possui um índice composto cobrindo o par de chaves estrangeiras.",
                PendingActionExplanation =
                    $"1) Executar o script de análise para verificar o volume de pares ({firstFk.ColumnName}, {secondFk.ColumnName}) e a seletividade conjunta.\n" +
                    $"2) Avaliar com a IA qual das duas colunas tem maior seletividade para definir a ordem ideal das colunas no índice composto.\n" +
                    $"3) Criar o índice composto no banco de dados.",
                ExpectedGain = "Permite Index-Only Scans em consultas N:N e evita leituras aleatórias no heap da tabela.",
                AnalysisSql =
                    $"""
                    SELECT
                        COUNT(*) AS total_vinculos,
                        COUNT(DISTINCT {qCol1}) AS distintos_{SanitizeIdentifier(firstFk.ColumnName)},
                        COUNT(DISTINCT {qCol2}) AS distintos_{SanitizeIdentifier(secondFk.ColumnName)}
                    FROM {qualifiedTable};
                    """,
                AiInspectionPrompt =
                    $"Execute a inspeção na tabela relacional {table.SchemaName}.{table.TableName} comparando a cardinalidade de '{firstFk.ColumnName}' e '{secondFk.ColumnName}'. Determine se o índice composto realmente faz sentido e qual coluna deve vir primeiro no CREATE INDEX.",
                RecommendedSql = BuildCreateIndexDdl(
                    dbType,
                    table.SchemaName,
                    table.TableName,
                    idxName,
                    [firstFk.ColumnName, secondFk.ColumnName],
                    isUnique: false)
            });
        }

        // 7. PERFORMANCE: Planner Statistics & Dead Tuples / Wide Table Maintenance
        foreach (var table in allTables.Where(t => t.Columns.Count >= 6))
        {
            string qualifiedTable = QualifyTable(table.SchemaName, table.TableName, dbType);

            string analysisSql = dbType == DatabaseType.SqlServer
                ? $"""
                  SELECT
                      t.name AS tabela,
                      SUM(p.rows) AS linhas_estimadas,
                      COUNT(c.column_id) AS total_colunas
                  FROM sys.tables t
                  INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
                  INNER JOIN sys.partitions p ON t.object_id = p.object_id AND p.index_id IN (0, 1)
                  INNER JOIN sys.columns c ON t.object_id = c.object_id
                  WHERE s.name = '{table.SchemaName}' AND t.name = '{table.TableName}'
                  GROUP BY t.name;
                  """
                : $"""
                  SELECT
                      relname AS tabela,
                      n_live_tup AS tuplas_vivas,
                      n_dead_tup AS tuplas_mortas,
                      seq_scan AS leituras_sequenciais,
                      COALESCE(idx_scan, 0) AS leituras_por_indice,
                      last_analyze AS ultimo_analyze,
                      last_autoanalyze AS ultimo_autoanalyze
                  FROM pg_stat_user_tables
                  WHERE schemaname = '{table.SchemaName}' AND relname = '{table.TableName}';
                  """;

            string remediationSql = dbType == DatabaseType.SqlServer
                ? $"UPDATE STATISTICS [{table.SchemaName}].[{table.TableName}];"
                : $"ANALYZE \"{table.SchemaName}\".\"{table.TableName}\";";

            pool.Add(new DiagnosticActionRecord
            {
                ConnectionId = connectionId,
                RuleKey = $"perf-stats-{table.SchemaName}.{table.TableName}",
                Category = "PERFORMANCE",
                Severity = "LOW",
                Title = $"Atualização de Estatísticas do Otimizador e Saúde de Tuplas em {table.TableName}",
                TargetObject = $"{table.SchemaName}.{table.TableName}",
                Explanation =
                    $"A tabela '{table.TableName}' possui {table.Columns.Count} colunas e {table.Indexes.Count} índice(s). Estatísticas defasadas no catálogo do otimizador ou acúmulo de tuplas mortas (dead tuples) levam o planejador SQL a escolher planos subótimos.",
                PendingActionExplanation =
                    $"1) Executar o script de inspeção no catálogo de estatísticas para verificar tuplas vivas vs mortas, leituras sequenciais vs por índice e data do último ANALYZE.\n" +
                    $"2) Solicitar o diagnóstico da IA sobre os contadores reais da tabela.\n" +
                    $"3) Executar a atualização de estatísticas ({remediationSql}) para calibrar o planejador de consultas.",
                ExpectedGain = "Planos de execução mais precisos (estimativa correta de linhas em JOINs e filtros).",
                AnalysisSql = analysisSql,
                AiInspectionPrompt =
                    $"Execute o script de inspeção de estatísticas para a tabela {table.SchemaName}.{table.TableName}. Avalie a proporção de tuplas_vivas vs tuplas_mortas, leituras_sequenciais vs leituras_por_indice e a data do ultimo_analyze para confirmar se faz sentido executar a atualização de estatísticas agora.",
                RecommendedSql = remediationSql
            });
        }

        // 8. SECURITY: Sensitive / PII Columns & Public Table Privileges Hardening
        string[] sensitivePatterns = ["password", "senha", "secret", "token", "api_key", "email", "cpf", "cnpj", "phone", "telefone", "birth", "ip_address"];
        foreach (var table in allTables)
        {
            var sensitiveCols = table.Columns
                .Where(c => sensitivePatterns.Any(p => c.ColumnName.Contains(p, StringComparison.OrdinalIgnoreCase)))
                .Select(c => c.ColumnName)
                .ToList();

            if (sensitiveCols.Count == 0)
            {
                continue;
            }

            string colsJoined = string.Join(", ", sensitiveCols);
            string qualifiedTable = QualifyTable(table.SchemaName, table.TableName, dbType);

            string analysisSql = dbType == DatabaseType.SqlServer
                ? $"""
                  SELECT
                      USER_NAME(grantee_principal_id) AS role_ou_usuario,
                      permission_name AS permissao,
                      state_desc AS estado
                  FROM sys.database_permissions
                  WHERE major_id = OBJECT_ID('[{table.SchemaName}].[{table.TableName}]');
                  """
                : $"""
                  SELECT
                      grantee AS role_ou_usuario,
                      privilege_type AS permissao,
                      is_grantable AS permite_repassar
                  FROM information_schema.role_table_grants
                  WHERE table_schema = '{table.SchemaName}'
                    AND table_name = '{table.TableName}'
                  ORDER BY grantee, privilege_type;
                  """;

            string remediationSql = dbType == DatabaseType.SqlServer
                ? $"REVOKE DELETE, UPDATE ON [{table.SchemaName}].[{table.TableName}] FROM PUBLIC;"
                : $"REVOKE DELETE, TRUNCATE, UPDATE ON \"{table.SchemaName}\".\"{table.TableName}\" FROM PUBLIC;";

            pool.Add(new DiagnosticActionRecord
            {
                ConnectionId = connectionId,
                RuleKey = $"sec-pii-{table.SchemaName}.{table.TableName}",
                Category = "SECURITY",
                Severity = "HIGH",
                Title = $"Blindagem de Privilégios em Tabela com Dados Sensíveis ({table.TableName})",
                TargetObject = $"{table.SchemaName}.{table.TableName} ({colsJoined})",
                Explanation =
                    $"A tabela '{table.TableName}' armazena atributo(s) sensíveis ou de identificação pessoal ({colsJoined}). É fundamental garantir que a role genérica PUBLIC não possua permissões destrutivas (DELETE, TRUNCATE, UPDATE) sobre esta tabela.",
                PendingActionExplanation =
                    $"1) Executar o script de auditoria no catálogo de permissões (role_table_grants) para listar quais roles possuem acesso à tabela '{table.TableName}'.\n" +
                    $"2) Usar a IA para analisar os privilégios retornados e verificar se há exposição excessiva.\n" +
                    $"3) Executar o script de revogação preventiva de escrita/exclusão para a role PUBLIC.",
                ExpectedGain = "Conformidade com princípio do menor privilégio (Least Privilege) e proteção de atributos sensíveis.",
                AnalysisSql = analysisSql,
                AiInspectionPrompt =
                    $"Execute a auditoria de permissões na tabela {table.SchemaName}.{table.TableName} que contém os campos sensíveis ({colsJoined}). Analise os grantees e privilege_types retornados e responda se faz sentido aplicar o endurecimento de privilégios (REVOKE na role PUBLIC).",
                RecommendedSql = remediationSql
            });
        }

        // 9. SECURITY: Nullable Foreign Keys / Orphan Record Audit
        foreach (var table in allTables)
        {
            var nullableFk = table.Columns.FirstOrDefault(c =>
                !string.IsNullOrWhiteSpace(c.ForeignKeyTarget) && c.IsNullable);

            if (nullableFk is null)
            {
                continue;
            }

            string qualifiedTable = QualifyTable(table.SchemaName, table.TableName, dbType);
            string qCol = QualifyColumn(nullableFk.ColumnName, dbType);
            string cleanTarget = nullableFk.ForeignKeyTarget!.Replace("\"", "");
            string idxName = SanitizeIdentifier($"idx_{table.TableName}_{nullableFk.ColumnName}_notnull");

            pool.Add(new DiagnosticActionRecord
            {
                ConnectionId = connectionId,
                RuleKey = $"sec-orphan-{table.SchemaName}.{table.TableName}-{nullableFk.ColumnName}",
                Category = "SECURITY",
                Severity = "MEDIUM",
                Title = $"Auditoria de Registros Órfãos na Relação {table.TableName}.{nullableFk.ColumnName}",
                TargetObject = $"{table.SchemaName}.{table.TableName}.{nullableFk.ColumnName}",
                Explanation =
                    $"A chave estrangeira '{nullableFk.ColumnName}' (que aponta para {cleanTarget}) permite valores NULL no esquema. Registros com FK nula podem representar vínculos órfãos ou falhas de validação na camada de aplicação.",
                PendingActionExplanation =
                    $"1) Executar o script de inspeção para contar quantos registros em '{table.TableName}' possuem '{nullableFk.ColumnName} IS NULL'.\n" +
                    $"2) Avaliar com a IA se a presença (ou ausência) de nulos é esperada pela regra de negócio ou se deve ser restringida/indexada seletivamente.\n" +
                    $"3) Implementar índice filtrado para proteger e acelerar os vínculos válidos.",
                ExpectedGain = "Visibilidade sobre integridade referencial e proteção contra vínculos órfãos silenciosos.",
                AnalysisSql =
                    $"""
                    SELECT
                        COUNT(*) AS total_registros,
                        COUNT({qCol}) AS com_vinculo_valido,
                        COUNT(*) - COUNT({qCol}) AS registros_sem_vinculo_null
                    FROM {qualifiedTable};
                    """,
                AiInspectionPrompt =
                    $"Execute a auditoria de integridade na tabela {table.SchemaName}.{table.TableName} para a coluna de chave estrangeira anulável '{nullableFk.ColumnName}'. Verifique a quantidade de registros_sem_vinculo_null e diga se faz sentido aplicar um índice filtrado/restrição.",
                RecommendedSql = dbType == DatabaseType.SqlServer
                    ? $"IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '{idxName}' AND object_id = OBJECT_ID('[{table.SchemaName}].[{table.TableName}]'))\nCREATE INDEX [{idxName}] ON [{table.SchemaName}].[{table.TableName}] ([{nullableFk.ColumnName}]) WHERE [{nullableFk.ColumnName}] IS NOT NULL;"
                    : $"CREATE INDEX IF NOT EXISTS {idxName} ON \"{table.SchemaName}\".\"{table.TableName}\" (\"{nullableFk.ColumnName}\") WHERE \"{nullableFk.ColumnName}\" IS NOT NULL;"
            });
        }

        // 10. SECURITY: Session Temporary Table Sandbox Verification
        var firstTable = allTables.FirstOrDefault();
        string sampleTarget = firstTable is not null
            ? $"{firstTable.SchemaName}.{firstTable.TableName}"
            : "Sessão Ativa";

        pool.Add(new DiagnosticActionRecord
        {
            ConnectionId = connectionId,
            RuleKey = "sec-temp-sandbox",
            Category = "SECURITY",
            Severity = "LOW",
            Title = "Isolamento de Escrita com Tabelas Temporárias de Sessão",
            TargetObject = sampleTarget,
            Explanation =
                "Para processar agregações complexas e simulações de dados sem risco de alterar tabelas físicas em produção, utilize tabelas temporárias de sessão. O motor de segurança permite criar, popular e remover tabelas temporárias mantendo as tabelas reais bloqueadas contra escrita.",
            PendingActionExplanation =
                "1) Executar o script de verificação de sessão para confirmar as configurações atuais de isolamento.\n" +
                "2) Validar com a IA a criação de um ambiente temporário seguro na sessão.\n" +
                "3) Executar o teste prático de isolamento com tabela temporária.",
            ExpectedGain = "100% de proteção contra alterações acidentais em tabelas de produção durante análises.",
            AnalysisSql = dbType == DatabaseType.SqlServer
                ? "SELECT DB_NAME() AS banco_ativo, @@SPID AS sessao_id, SUSER_SNAME() AS usuario_conectado;"
                : "SELECT current_database() AS banco_ativo, current_user AS usuario_conectado, current_setting('transaction_read_only') AS modo_somente_leitura;",
            AiInspectionPrompt =
                "Analise os metadados da sessão ativa retornados pelo script de inspeção e confirme se o isolamento por tabelas temporárias de sessão está pronto para uso seguro.",
            RecommendedSql = dbType == DatabaseType.SqlServer
                ? """
                  CREATE TABLE #temp_diagnostico (
                      Chave INT NOT NULL,
                      Resumo NVARCHAR(120) NOT NULL
                  );

                  INSERT INTO #temp_diagnostico (Chave, Resumo)
                  VALUES (1, 'Processamento isolado em sessao temporaria');

                  SELECT * FROM #temp_diagnostico;

                  DROP TABLE #temp_diagnostico;
                  """
                : """
                  CREATE TEMP TABLE temp_diagnostico (
                      chave INT NOT NULL,
                      resumo VARCHAR(120) NOT NULL
                  );

                  INSERT INTO temp_diagnostico (chave, resumo)
                  VALUES (1, 'Processamento isolado em sessao temporaria');

                  SELECT * FROM temp_diagnostico;

                  DROP TABLE temp_diagnostico;
                  """
        });

        return pool;
    }

    private static List<DiagnosticActionRecord> SelectBalancedWave(
        IReadOnlyList<DiagnosticActionRecord> pool,
        HashSet<string> existingKeys,
        int maxCount)
    {
        var available = pool
            .Where(x => !existingKeys.Contains(x.RuleKey))
            .ToList();

        if (available.Count <= maxCount)
        {
            return available;
        }

        var selected = new List<DiagnosticActionRecord>(maxCount);
        var categories = new[] { "INDEXING", "PERFORMANCE", "SECURITY" };
        var queues = categories.ToDictionary(
            cat => cat,
            cat => new Queue<DiagnosticActionRecord>(
                available.Where(x => string.Equals(x.Category, cat, StringComparison.OrdinalIgnoreCase))));

        // Round-robin across INDEXING, PERFORMANCE, SECURITY so every analysis/re-analysis brings a rich mix
        while (selected.Count < maxCount && queues.Values.Any(q => q.Count > 0))
        {
            foreach (var cat in categories)
            {
                if (selected.Count >= maxCount)
                {
                    break;
                }

                if (queues[cat].Count > 0)
                {
                    selected.Add(queues[cat].Dequeue());
                }
            }
        }

        return selected;
    }

    private static bool IsIndexRecommendationAlreadySatisfiedInSchema(
        DiagnosticActionRecord record,
        DatabaseSchemaContext schemaContext)
    {
        // RuleKey pattern: fk-idx-{schema}.{table}-{col} or lookup-idx-{schema}.{table}-{col}
        var parts = record.TargetObject.Split('.', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length < 3)
        {
            return false;
        }

        string schemaName = parts[0].Trim();
        string tableName = parts[1].Trim();
        string columnName = parts[2].Trim();

        var table = schemaContext.Tables.FirstOrDefault(t =>
            string.Equals(t.SchemaName, schemaName, StringComparison.OrdinalIgnoreCase) &&
            string.Equals(t.TableName, tableName, StringComparison.OrdinalIgnoreCase));

        if (table is null)
        {
            return false;
        }

        return table.Indexes.Any(idx =>
            idx.Columns.Any(c => string.Equals(c, columnName, StringComparison.OrdinalIgnoreCase)));
    }

    private static string BuildCreateIndexDdl(
        DatabaseType dbType,
        string schemaName,
        string tableName,
        string indexName,
        IReadOnlyList<string> columns,
        bool isUnique)
    {
        if (dbType == DatabaseType.SqlServer)
        {
            string colsSql = string.Join(", ", columns.Select(c => $"[{c}]"));
            string uniqueKeyword = isUnique ? "UNIQUE " : "";
            return $"""
                    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '{indexName}' AND object_id = OBJECT_ID('[{schemaName}].[{tableName}]'))
                    CREATE {uniqueKeyword}INDEX [{indexName}] ON [{schemaName}].[{tableName}] ({colsSql});
                    """;
        }
        else
        {
            string colsSql = string.Join(", ", columns.Select(c => $"\"{c}\""));
            string uniqueKeyword = isUnique ? "UNIQUE " : "";
            return $"CREATE {uniqueKeyword}INDEX IF NOT EXISTS {indexName} ON \"{schemaName}\".\"{tableName}\" ({colsSql});";
        }
    }

    private static string QualifyTable(string schemaName, string tableName, DatabaseType dbType) =>
        dbType == DatabaseType.SqlServer
            ? $"[{schemaName}].[{tableName}]"
            : $"\"{schemaName}\".\"{tableName}\"";

    private static string QualifyColumn(string columnName, DatabaseType dbType) =>
        dbType == DatabaseType.SqlServer
            ? $"[{columnName}]"
            : $"\"{columnName}\"";

    private static string SanitizeIdentifier(string raw) =>
        Regex.Replace(raw.ToLowerInvariant(), @"[^a-z0-9_]", "_");

    [GeneratedRegex(@"/\*[\s\S]*?\*/", RegexOptions.CultureInvariant)]
    private static partial Regex SqlBlockCommentRegex();

    [GeneratedRegex(@"--[^\r\n]*", RegexOptions.CultureInvariant)]
    private static partial Regex SqlLineCommentRegex();

    [GeneratedRegex(@"(?i)\b(xp_cmdshell|sp_oacreate|openrowset|opendatasource|pg_read_file|pg_read_binary_file|pg_execute_server_program|lo_import|lo_export|dblink_exec|pg_terminate_backend)\b", RegexOptions.CultureInvariant)]
    private static partial Regex DangerousSystemCallRegex();

    [GeneratedRegex(@"(?i)\b(TRUNCATE\s+TABLE|DROP\s+DATABASE|DROP\s+SCHEMA|ALTER\s+SYSTEM|SHUTDOWN)\b", RegexOptions.CultureInvariant)]
    private static partial Regex DestructiveDropOrTruncateRegex();

    [GeneratedRegex(@"(?i)\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([a-zA-Z0-9_.""\[\]#]+)", RegexOptions.CultureInvariant)]
    private static partial Regex DropTableTargetRegex();

    [GeneratedRegex(@"(?i)\bDELETE\s+FROM\s+([a-zA-Z0-9_.""\[\]#]+)", RegexOptions.CultureInvariant)]
    private static partial Regex DeleteTargetRegex();
}
