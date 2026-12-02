using DbMind.Application.Ports;
using DbMind.Domain.Entities;
using DbMind.Domain.ValueObjects;

namespace DbMind.Application.UseCases;

/// <summary>
/// Manages the persistent Semantic Catalog of a database connection:
/// - Reads saved table & column explanations from the database without re-running analysis on every query.
/// - Only regenerates when manually triggered, splitting the database tables into small batches (chunks)
///   and saving the resulting catalog into the database.
/// </summary>
public sealed class SemanticCatalogUseCase
{
    private const int DefaultBatchSize = 5;

    private readonly ISemanticCatalogRepository _catalogRepository;
    private readonly ISchemaExtractor _schemaExtractor;

    public SemanticCatalogUseCase(
        ISemanticCatalogRepository catalogRepository,
        ISchemaExtractor schemaExtractor)
    {
        _catalogRepository = catalogRepository;
        _schemaExtractor = schemaExtractor;
    }

    public async Task<DatabaseSemanticCatalog?> GetSavedCatalogAsync(
        Guid connectionId,
        CancellationToken cancellationToken = default)
    {
        return await _catalogRepository.GetByConnectionIdAsync(connectionId, cancellationToken);
    }

    public async Task<DatabaseSemanticCatalog> RefreshCatalogInBatchesAsync(
        Guid connectionId,
        CancellationToken cancellationToken = default)
    {
        var schemaContext = await _schemaExtractor.ExtractSchemaOnlyAsync(connectionId, cancellationToken);
        var allTables = schemaContext.Tables;

        // Build global incoming foreign key lookup so each table knows which other tables reference it
        var incomingRefsByTable = BuildIncomingForeignKeyMap(allTables);

        // Split tables into small batches (e.g., 5 tables per batch) to process cleanly
        var tableBatches = allTables
            .Chunk(DefaultBatchSize)
            .ToList();

        var processedTables = new List<TableSemanticInsight>(allTables.Count);

        foreach (var batch in tableBatches)
        {
            cancellationToken.ThrowIfCancellationRequested();

            foreach (var table in batch)
            {
                var tableInsight = AnalyzeTableAndColumns(
                    table,
                    schemaContext.DatabaseType,
                    incomingRefsByTable);

                processedTables.Add(tableInsight);
            }
        }

        var catalog = new DatabaseSemanticCatalog
        {
            ConnectionId = connectionId,
            UpdatedAt = DateTimeOffset.UtcNow,
            BatchCountProcessed = tableBatches.Count,
            Tables = processedTables
        };

        await _catalogRepository.SaveCatalogAsync(catalog, cancellationToken);
        return catalog;
    }

    private static Dictionary<string, List<string>> BuildIncomingForeignKeyMap(
        IReadOnlyList<TableSchemaMetadata> tables)
    {
        var map = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);

        foreach (var srcTable in tables)
        {
            foreach (var col in srcTable.Columns)
            {
                if (string.IsNullOrWhiteSpace(col.ForeignKeyTarget))
                {
                    continue;
                }

                // Example ForeignKeyTarget: "public"."authors"("id") or [dbo].[Authors]([Id])
                string cleaned = col.ForeignKeyTarget
                    .Replace("\"", "")
                    .Replace("[", "")
                    .Replace("]", "");
                int parenIdx = cleaned.IndexOf('(');
                string targetTableFull = parenIdx > 0 ? cleaned[..parenIdx].Trim() : cleaned.Trim();

                if (!map.TryGetValue(targetTableFull, out var list))
                {
                    list = [];
                    map[targetTableFull] = list;
                }

                list.Add($"{srcTable.SchemaName}.{srcTable.TableName}.{col.ColumnName}");
            }
        }

        return map;
    }

    private static TableSemanticInsight AnalyzeTableAndColumns(
        TableSchemaMetadata table,
        DatabaseType dbType,
        Dictionary<string, List<string>> incomingRefsByTable)
    {
        string fullName = $"{table.SchemaName}.{table.TableName}";
        var pks = table.Columns.Where(c => c.IsPrimaryKey).Select(c => c.ColumnName).ToList();
        var outgoingFks = table.Columns
            .Where(c => !string.IsNullOrWhiteSpace(c.ForeignKeyTarget))
            .Select(c => $"{c.ColumnName} → {c.ForeignKeyTarget!.Replace("\"", "")}")
            .ToList();

        incomingRefsByTable.TryGetValue(fullName, out var incomingRefs);
        incomingRefs ??= [];

        // 1. Relationships Summary
        string relationshipsSummary;
        if (outgoingFks.Count == 0 && incomingRefs.Count == 0)
        {
            relationshipsSummary =
                $"Tabela independente sem chaves estrangeiras declaradas. Opera como entidade autônoma ou catálogo de domínio.";
        }
        else
        {
            var parts = new List<string>();
            if (outgoingFks.Count > 0)
            {
                parts.Add($"Depende de {outgoingFks.Count} referência(s) externa(s) ({string.Join(", ", outgoingFks)})");
            }
            if (incomingRefs.Count > 0)
            {
                parts.Add($"É referenciada por {incomingRefs.Count} coluna(s) de outras tabelas ({string.Join(", ", incomingRefs.Take(5))})");
            }
            relationshipsSummary = string.Join(". ", parts) + ".";
        }

        // 2. Architecture Summary
        string pkDesc = pks.Count > 0 ? $"Chave primária em ({string.Join(", ", pks)})" : "Sem chave primária explícita";
        int uniqueIdxCount = table.Indexes.Count(i => i.IsUnique);
        bool hasAuditTimestamps = table.Columns.Any(c =>
            c.ColumnName.Contains("created", StringComparison.OrdinalIgnoreCase) ||
            c.ColumnName.Contains("updated", StringComparison.OrdinalIgnoreCase));
        bool hasJsonb = table.Columns.Any(c =>
            c.DataType.Contains("json", StringComparison.OrdinalIgnoreCase));

        string architectureSummary =
            $"{pkDesc}, {table.Columns.Count} colunas e {table.Indexes.Count} índice(s) secundário(s) ({uniqueIdxCount} único(s)). " +
            (hasAuditTimestamps ? "Possui rastreamento temporal de ciclo de vida (created/updated). " : "") +
            (hasJsonb ? "Utiliza armazenamento híbrido com colunas JSON/JSONB para metadados flexíveis." : "Modelagem relacional estruturada e normalizada.");

        // 3. Probable Business Purpose
        string probablePurpose = InferTablePurpose(table.TableName, outgoingFks.Count, incomingRefs.Count, table.Columns);

        // 4. Column-level Insights & Suggested Queries
        string qualifiedTable = dbType == DatabaseType.SqlServer
            ? $"[{table.SchemaName}].[{table.TableName}]"
            : $"\"{table.SchemaName}\".\"{table.TableName}\"";

        var columnInsights = table.Columns
            .Select(col => AnalyzeColumn(col, table, qualifiedTable, dbType))
            .ToList();

        return new TableSemanticInsight(
            table.SchemaName,
            table.TableName,
            fullName,
            relationshipsSummary,
            architectureSummary,
            probablePurpose,
            columnInsights);
    }

    private static string InferTablePurpose(
        string tableName,
        int outgoingFkCount,
        int incomingFkCount,
        IReadOnlyList<ColumnSchemaMetadata> columns)
    {
        string lower = tableName.ToLowerInvariant();

        if (outgoingFkCount >= 2 && columns.Count <= 6)
        {
            return $"Tabela associativa (N:N) ou de vínculo relacional que conecta múltiplas entidades do domínio ({tableName}).";
        }
        if (lower.Contains("user") || lower.Contains("account") || lower.Contains("profile"))
        {
            return "Armazena identidades de usuários, credenciais de acesso e atributos de perfil da plataforma.";
        }
        if (lower.Contains("payment") || lower.Contains("invoice") || lower.Contains("subscription") || lower.Contains("plan"))
        {
            return "Gerencia transações financeiras, cobranças, planos de assinatura e histórico de faturamento.";
        }
        if (lower.Contains("event") || lower.Contains("log") || lower.Contains("audit") || lower.Contains("history"))
        {
            return "Registra eventos de negócio, cronogramas ou trilhas de auditoria para rastreabilidade histórica.";
        }
        if (lower.Contains("author") || lower.Contains("publisher") || lower.Contains("work") || lower.Contains("chapter") || lower.Contains("title"))
        {
            return $"Entidade central do catálogo editorial/conteúdo ({tableName}), armazenando metadados de obras, autores ou publicações.";
        }
        if (lower.Contains("tag") || lower.Contains("label") || lower.Contains("category") || lower.Contains("type"))
        {
            return "Tabela de taxonomia, classificação semântica e rótulos de domínio para filtragem e categorização.";
        }
        if (incomingFkCount >= 2)
        {
            return $"Entidade mestre do domínio ({tableName}) que serve como referência principal para múltiplas tabelas dependentes.";
        }

        return $"Representa os registros operacionais de '{tableName}' no domínio do banco, mantendo a integridade dos atributos de negócio.";
    }

    private static ColumnSemanticInsight AnalyzeColumn(
        ColumnSchemaMetadata col,
        TableSchemaMetadata table,
        string qualifiedTable,
        DatabaseType dbType)
    {
        string nameLower = col.ColumnName.ToLowerInvariant();
        string whyItExists;
        var queries = new List<SuggestedColumnQuery>();

        string topClause = dbType == DatabaseType.SqlServer ? "TOP 25 " : "";
        string limitClause = dbType == DatabaseType.SqlServer ? "" : "\nLIMIT 25";

        if (col.IsPrimaryKey)
        {
            whyItExists =
                $"Identificador único (Chave Primária) de cada registro em '{table.TableName}', garantindo unicidade e indexação rápida em JOINs.";
            queries.Add(new SuggestedColumnQuery(
                "Contagem total e últimos registros pela PK",
                $"SELECT {topClause}*\nFROM {qualifiedTable}\nORDER BY {col.ColumnName} DESC{limitClause};"));
        }
        else if (!string.IsNullOrWhiteSpace(col.ForeignKeyTarget))
        {
            string cleanTarget = col.ForeignKeyTarget.Replace("\"", "");
            whyItExists =
                $"Chave Estrangeira que estabelece o relacionamento relacional com {cleanTarget}, garantindo integridade referencial.";
            queries.Add(new SuggestedColumnQuery(
                $"Agrupar volume de registros por {col.ColumnName}",
                $"SELECT {topClause}{col.ColumnName}, COUNT(*) AS total_vinculados\nFROM {qualifiedTable}\nGROUP BY {col.ColumnName}\nORDER BY total_vinculados DESC{limitClause};"));
        }
        else if (nameLower.Contains("created") || nameLower.Contains("updated") || nameLower.Contains("date") || nameLower.Contains("at") || col.DataType.Contains("timestamp") || col.DataType.Contains("date"))
        {
            whyItExists =
                $"Coluna temporal ({col.DataType}) utilizada para auditoria cronológica, ordenação de eventos recentes e análise de séries temporais.";
            queries.Add(new SuggestedColumnQuery(
                $"Listar registros mais recentes por {col.ColumnName}",
                $"SELECT {topClause}*\nFROM {qualifiedTable}\nWHERE {col.ColumnName} IS NOT NULL\nORDER BY {col.ColumnName} DESC{limitClause};"));
        }
        else if (nameLower.Contains("status") || nameLower.Contains("type") || nameLower.Contains("role") || nameLower.Contains("kind") || nameLower.Contains("state") || col.DataType.Contains("bool"))
        {
            whyItExists =
                $"Atributo discriminador ou indicador de estado/categoria usado para segmentar regras de negócio e filtros operacionais.";
            queries.Add(new SuggestedColumnQuery(
                $"Distribuição por categoria ({col.ColumnName})",
                $"SELECT {col.ColumnName}, COUNT(*) AS quantidade\nFROM {qualifiedTable}\nGROUP BY {col.ColumnName}\nORDER BY quantidade DESC;"));
        }
        else if (nameLower.Contains("slug") || nameLower.Contains("email") || nameLower.Contains("code") || nameLower.Contains("external"))
        {
            whyItExists =
                $"Chave natural ou identificador de busca amigável (lookup/URL/integração externa) para localização direta de registros.";
            queries.Add(new SuggestedColumnQuery(
                $"Inspecionar valores únicos de {col.ColumnName}",
                $"SELECT {topClause}{col.ColumnName}\nFROM {qualifiedTable}\nWHERE {col.ColumnName} IS NOT NULL{limitClause};"));
        }
        else
        {
            whyItExists =
                $"Atributo descritivo de negócio ({col.DataType}, {(col.IsNullable ? "opcional/NULL" : "obrigatório/NOT NULL")}) da entidade '{table.TableName}'.";
            queries.Add(new SuggestedColumnQuery(
                $"Amostra de valores preenchidos em {col.ColumnName}",
                $"SELECT {topClause}{col.ColumnName}\nFROM {qualifiedTable}\nWHERE {col.ColumnName} IS NOT NULL{limitClause};"));
        }

        if (col.IsNullable)
        {
            queries.Add(new SuggestedColumnQuery(
                $"Verificar taxa de preenchimento vs NULL em {col.ColumnName}",
                $"SELECT\n    COUNT(*) AS total_registros,\n    COUNT({col.ColumnName}) AS preenchidos,\n    COUNT(*) - COUNT({col.ColumnName}) AS nulos\nFROM {qualifiedTable};"));
        }

        return new ColumnSemanticInsight(
            col.ColumnName,
            col.DataType,
            whyItExists,
            queries);
    }
}
