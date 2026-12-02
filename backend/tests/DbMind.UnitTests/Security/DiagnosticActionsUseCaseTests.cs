using DbMind.Application.Ports;
using DbMind.Application.UseCases;
using DbMind.Domain.Entities;
using DbMind.Domain.Exceptions;
using DbMind.Domain.Security;
using DbMind.Domain.ValueObjects;
using DbMind.Infrastructure.Security.SqlFirewall;
using Xunit;

namespace DbMind.UnitTests.Security;

public sealed class DiagnosticActionsUseCaseTests
{
    [Fact]
    public async Task AnalyzeDatabaseAsync_ShouldDiscoverNewSchemaGroundedItems_WhenReanalyzed()
    {
        var connectionId = Guid.NewGuid();
        var tables = new List<TableSchemaMetadata>();

        // Create 12 realistic tables with unindexed FKs, temporal columns, status columns, and sensitive columns
        for (int i = 1; i <= 12; i++)
        {
            tables.Add(new TableSchemaMetadata(
                "public",
                $"orders_module_{i}",
                [
                    new ColumnSchemaMetadata("id", "bigint", IsNullable: false, IsPrimaryKey: true, ForeignKeyTarget: null),
                    new ColumnSchemaMetadata($"customer_{i}_id", "bigint", IsNullable: true, IsPrimaryKey: false, ForeignKeyTarget: "\"public\".\"customers\"(\"id\")"),
                    new ColumnSchemaMetadata("status", "varchar(40)", IsNullable: false, IsPrimaryKey: false, ForeignKeyTarget: null),
                    new ColumnSchemaMetadata("created_at", "timestamptz", IsNullable: false, IsPrimaryKey: false, ForeignKeyTarget: null),
                    new ColumnSchemaMetadata("email", "varchar(255)", IsNullable: true, IsPrimaryKey: false, ForeignKeyTarget: null)
                ],
                []));
        }

        var schema = new DatabaseSchemaContext(DatabaseType.Postgres, tables);
        var repo = new InMemoryDiagnosticActionRepository();
        var useCase = CreateUseCase(connectionId, schema, repo);

        // 1. Initial analysis returns the first wave of items (9 items)
        var initialResult = await useCase.AnalyzeDatabaseAsync(connectionId, isReanalysis: false);
        Assert.Equal(9, initialResult.TotalItemsCount);
        Assert.Contains(initialResult.Items, x => x.Category == "INDEXING");
        Assert.Contains(initialResult.Items, x => x.Category == "PERFORMANCE");
        Assert.Contains(initialResult.Items, x => x.Category == "SECURITY");

        // 2. Clicking "Reanalisar Banco Ativo" discovers NEW genuine items from the schema that were not in the first wave
        var reanalyzedResult = await useCase.AnalyzeDatabaseAsync(connectionId, isReanalysis: true);
        Assert.True(reanalyzedResult.NewlyDiscoveredCount > 0);
        Assert.Equal(9 + reanalyzedResult.NewlyDiscoveredCount, reanalyzedResult.TotalItemsCount);
        Assert.Equal(reanalyzedResult.NewlyDiscoveredCount, reanalyzedResult.Items.Count(x => x.IsNewlyDiscovered));

        // Verify zero hallucination: every TargetObject references an actual table from our schema
        foreach (var item in reanalyzedResult.Items.Where(x => x.RuleKey != "sec-temp-sandbox"))
        {
            Assert.Contains(tables, t => item.TargetObject.Contains(t.TableName, StringComparison.OrdinalIgnoreCase));
        }
    }

    [Fact]
    public async Task RunInspectionAndEvaluateAsync_And_ImplementRemediationAsync_ShouldPersistInDatabaseHistory()
    {
        var connectionId = Guid.NewGuid();
        var schema = new DatabaseSchemaContext(
            DatabaseType.Postgres,
            [
                new TableSchemaMetadata(
                    "public",
                    "books",
                    [
                        new ColumnSchemaMetadata("id", "bigint", IsNullable: false, IsPrimaryKey: true, ForeignKeyTarget: null),
                        new ColumnSchemaMetadata("author_id", "bigint", IsNullable: false, IsPrimaryKey: false, ForeignKeyTarget: "\"public\".\"authors\"(\"id\")")
                    ],
                    [])
            ]);

        var repo = new InMemoryDiagnosticActionRepository();
        var useCase = CreateUseCase(connectionId, schema, repo);

        var initial = await useCase.AnalyzeDatabaseAsync(connectionId, isReanalysis: false);
        var fkCard = Assert.Single(initial.Items, x => x.RuleKey == "fk-idx-public.books-author_id");
        Assert.Equal("PENDING", fkCard.Status);

        // Step 1: Run Inspection Script + AI Evaluation
        var inspected = await useCase.RunInspectionAndEvaluateAsync(
            connectionId,
            new RunDiagnosticInspectionRequestDto(
                RuleKey: fkCard.RuleKey,
                AnalysisSql: fkCard.AnalysisSql,
                AiInspectionPrompt: fkCard.AiInspectionPrompt,
                ProposedRemediationSql: fkCard.RecommendedSql,
                RunAiEvaluation: true));

        Assert.Equal("INSPECTED", inspected.Status);
        Assert.Equal("RECOMMENDED", inspected.AiVerdict);
        Assert.NotNull(inspected.LastInspectionResult);
        Assert.NotNull(inspected.InspectedAt);

        // Step 2: Implement the Remediation / Improvement
        var implemented = await useCase.ImplementRemediationAsync(
            connectionId,
            new ImplementDiagnosticRemediationRequestDto(
                RuleKey: fkCard.RuleKey,
                RemediationSql: inspected.RecommendedSql));

        Assert.Equal("APPLIED", implemented.Status);
        Assert.NotNull(implemented.AppliedAt);
        Assert.Equal(inspected.RecommendedSql, implemented.AppliedSqlScript);

        // Step 3: Consult saved history from repository
        var savedHistory = await useCase.ListSavedActionsAsync(connectionId);
        var savedItem = Assert.Single(savedHistory, x => x.RuleKey == fkCard.RuleKey);
        Assert.Equal("APPLIED", savedItem.Status);
        Assert.Equal(inspected.RecommendedSql, savedItem.AppliedSqlScript);
    }

    [Theory]
    [InlineData("CREATE INDEX IF NOT EXISTS idx_books_author_id ON \"public\".\"books\" (\"author_id\");")]
    [InlineData("ANALYZE \"public\".\"books\";")]
    [InlineData("REVOKE DELETE, TRUNCATE ON \"public\".\"users\" FROM PUBLIC;")]
    public void ValidateSafeRemediationScript_ShouldApprove_SafeOptimizationAndSecurityScripts(string safeSql)
    {
        var ex = Record.Exception(() =>
            DiagnosticActionsUseCase.ValidateSafeRemediationScript(safeSql, DatabaseType.Postgres));
        Assert.Null(ex);
    }

    [Theory]
    [InlineData("DROP TABLE public.users;")]
    [InlineData("TRUNCATE TABLE public.orders;")]
    [InlineData("DELETE FROM public.customers;")]
    [InlineData("-- Apenas comentario sem SQL")]
    public void ValidateSafeRemediationScript_ShouldBlock_DestructiveOrEmptyScripts(string unsafeSql)
    {
        Assert.Throws<SqlFirewallBlockedException>(() =>
            DiagnosticActionsUseCase.ValidateSafeRemediationScript(unsafeSql, DatabaseType.Postgres));
    }

    private static DiagnosticActionsUseCase CreateUseCase(
        Guid connectionId,
        DatabaseSchemaContext schema,
        InMemoryDiagnosticActionRepository repo)
    {
        var connRepo = new StubConnectionRepository(new DatabaseConnection
        {
            Id = connectionId,
            Name = "Postgres Test DB",
            DatabaseType = schema.DatabaseType,
            MaskedHost = "localhost:5432",
            DatabaseName = "test_db",
            EncryptedConnectionString = "cipher"
        });

        var schemaExtractor = new StubSchemaExtractor(schema);
        var executor = new StubSafeSqlExecutor();
        var aiGenerator = new StubAiSqlGenerator();

        return new DiagnosticActionsUseCase(
            connRepo,
            schemaExtractor,
            repo,
            executor,
            new CompositeSqlFirewallValidator(),
            aiGenerator);
    }

    private sealed class StubConnectionRepository(DatabaseConnection conn) : IConnectionRepository
    {
        public Task SaveAsync(DatabaseConnection connection, CancellationToken ct = default) => Task.CompletedTask;
        public Task<DatabaseConnection?> GetByIdAsync(Guid id, CancellationToken ct = default) => Task.FromResult<DatabaseConnection?>(conn);
        public Task<IReadOnlyList<DatabaseConnection>> ListAllAsync(CancellationToken ct = default) => Task.FromResult<IReadOnlyList<DatabaseConnection>>([conn]);
        public Task<bool> DeleteAsync(Guid id, CancellationToken ct = default) => Task.FromResult(true);
    }

    private sealed class StubSchemaExtractor(DatabaseSchemaContext schema) : ISchemaExtractor
    {
        public Task<DatabaseSchemaContext> ExtractSchemaOnlyAsync(Guid connectionId, CancellationToken ct = default) =>
            Task.FromResult(schema);
    }

    private sealed class StubSafeSqlExecutor : ISafeSqlExecutor
    {
        public Task<SafeQueryExecutionResult> ExecuteValidatedQueryAsync(
            Guid connectionId,
            ValidatedSqlCommand validatedCommand,
            CancellationToken cancellationToken = default)
        {
            var row = new Dictionary<string, object?>
            {
                ["total_registros"] = 14500L,
                ["chaves_distintas"] = 1200L,
                ["valores_nulos"] = 0L,
                ["varreduras_sequenciais"] = 340L
            };
            return Task.FromResult(new SafeQueryExecutionResult(
                RowsAffected: 1,
                ExecutionTimeMs: 4.2,
                Columns: ["total_registros", "chaves_distintas", "valores_nulos", "varreduras_sequenciais"],
                Data: [row]));
        }

        public Task<SafeQueryExecutionResult> ExecuteDiagnosticRemediationAsync(
            Guid connectionId,
            string remediationSql,
            CancellationToken cancellationToken = default)
        {
            return Task.FromResult(new SafeQueryExecutionResult(
                RowsAffected: 0,
                ExecutionTimeMs: 12.8,
                Columns: [],
                Data: []));
        }
    }

    private sealed class StubAiSqlGenerator : IAiSqlGenerator
    {
        public Task<string> GenerateSqlFromSchemaAsync(DatabaseSchemaContext schemaContext, string userPrompt, CancellationToken ct = default) =>
            Task.FromResult("SELECT 1;");

        public Task<RefineVoiceResultDto> RefineVoiceTranscriptAsync(string rawTranscript, string? locale = null, CancellationToken ct = default) =>
            Task.FromResult(new RefineVoiceResultDto(rawTranscript, rawTranscript, "stub"));

        public Task<DiagnosticAiEvaluationResult> EvaluateDiagnosticInspectionAsync(
            DiagnosticAiEvaluationInput input,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(new DiagnosticAiEvaluationResult(
                "RECOMMENDED",
                "A tabela possui 14.500 registros e 340 leituras sequenciais; a criação do índice reduzirá drasticamente o custo de JOIN.",
                input.ProposedRemediationSql,
                "stub-ai"));

        public SubscriptionSessionStatus CheckSubscriptionStatus(AiProviderType provider) => new(true, "OK", "stub");
        public IReadOnlyList<AiModelOptionDto> GetAvailableModels(AiProviderType provider) => [];
        public Task<SubscriptionSessionStatus> InitiateSubscriptionLoginAsync(AiProviderType provider, CancellationToken ct = default) =>
            Task.FromResult(new SubscriptionSessionStatus(true, "OK", "stub"));
        public Task<AiConnectivityTestResult> TestConnectivityAsync(AiProviderConfiguration configurationToTest, CancellationToken ct = default) =>
            Task.FromResult(new AiConnectivityTestResult(true, 1.0, "Stub", "Stub", "Stub", "OK"));
    }

    private sealed class InMemoryDiagnosticActionRepository : IDiagnosticActionRepository
    {
        private readonly List<DiagnosticActionRecord> _items = [];

        public Task<IReadOnlyList<DiagnosticActionRecord>> ListByConnectionAsync(Guid connectionId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<DiagnosticActionRecord>>(
                _items.Where(x => x.ConnectionId == connectionId).ToList());

        public Task<DiagnosticActionRecord?> GetByRuleKeyAsync(Guid connectionId, string ruleKey, CancellationToken ct = default) =>
            Task.FromResult(_items.FirstOrDefault(x =>
                x.ConnectionId == connectionId &&
                string.Equals(x.RuleKey, ruleKey, StringComparison.OrdinalIgnoreCase)));

        public Task SaveOrUpdateAsync(DiagnosticActionRecord record, CancellationToken ct = default)
        {
            _items.RemoveAll(x =>
                x.ConnectionId == record.ConnectionId &&
                string.Equals(x.RuleKey, record.RuleKey, StringComparison.OrdinalIgnoreCase));
            _items.Add(record);
            return Task.CompletedTask;
        }

        public Task SaveManyAsync(Guid connectionId, IReadOnlyList<DiagnosticActionRecord> records, CancellationToken ct = default)
        {
            _items.RemoveAll(x => x.ConnectionId == connectionId);
            _items.AddRange(records);
            return Task.CompletedTask;
        }
    }
}
