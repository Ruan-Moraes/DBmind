using System.Text.Json;
using Dapper;
using DbMind.Application.Ports;
using DbMind.Domain.Entities;
using Npgsql;

namespace DbMind.Infrastructure.Persistence.AppDb;

/// <summary>
/// Persists every diagnostic finding, inspection script execution, AI evaluation verdict,
/// and implemented database improvement in the internal PostgreSQL database (diagnostic_actions_history)
/// and mirrors to a local vault file so the user can always consult the history of actions.
/// </summary>
public sealed class DapperDiagnosticActionRepository : IDiagnosticActionRepository
{
    private readonly string _appDbConnectionString;
    private readonly string _localActionsPath;
    private readonly SemaphoreSlim _lock = new(1, 1);
    private volatile bool _schemaInitialized;
    private volatile bool _postgresUnavailable;

    public DapperDiagnosticActionRepository(string appDbConnectionString)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(appDbConnectionString);
        _appDbConnectionString = appDbConnectionString;
        _localActionsPath = Path.Combine(AppContext.BaseDirectory, "dbmind-diagnostic-actions.json");
    }

    public async Task<IReadOnlyList<DiagnosticActionRecord>> ListByConnectionAsync(
        Guid connectionId,
        CancellationToken cancellationToken = default)
    {
        var localItems = await LoadLocalAllAsync(cancellationToken);
        var localForConn = localItems
            .Where(x => x.ConnectionId == connectionId)
            .OrderByDescending(x => x.IsNewlyDiscovered)
            .ThenBy(x => x.Status == "APPLIED" ? 2 : x.Status == "INSPECTED" ? 1 : 0)
            .ThenByDescending(x => x.UpdatedAt)
            .ToList();

        if (localForConn.Count > 0)
        {
            return localForConn;
        }

        if (!_postgresUnavailable)
        {
            var pgItems = await TryListFromPostgresAsync(connectionId, cancellationToken);
            if (pgItems.Count > 0)
            {
                return pgItems;
            }
        }

        return localForConn;
    }

    public async Task<DiagnosticActionRecord?> GetByRuleKeyAsync(
        Guid connectionId,
        string ruleKey,
        CancellationToken cancellationToken = default)
    {
        var items = await ListByConnectionAsync(connectionId, cancellationToken);
        return items.FirstOrDefault(x =>
            string.Equals(x.RuleKey, ruleKey, StringComparison.OrdinalIgnoreCase));
    }

    public async Task SaveOrUpdateAsync(
        DiagnosticActionRecord record,
        CancellationToken cancellationToken = default)
    {
        await SaveLocalSingleAsync(record, cancellationToken);

        if (!_postgresUnavailable)
        {
            await TryUpsertPostgresAsync(record, cancellationToken);
        }
    }

    public async Task SaveManyAsync(
        Guid connectionId,
        IReadOnlyList<DiagnosticActionRecord> records,
        CancellationToken cancellationToken = default)
    {
        await SaveLocalManyAsync(connectionId, records, cancellationToken);

        if (!_postgresUnavailable)
        {
            foreach (var record in records)
            {
                await TryUpsertPostgresAsync(record, cancellationToken);
            }
        }
    }

    private async Task<IReadOnlyList<DiagnosticActionRecord>> TryListFromPostgresAsync(
        Guid connectionId,
        CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT record_json
            FROM diagnostic_actions_history
            WHERE connection_id = @ConnectionId
            ORDER BY updated_at DESC;
            """;

        try
        {
            await using var db = new NpgsqlConnection(_appDbConnectionString);
            await db.OpenAsync(cancellationToken);
            await EnsurePostgresSchemaAsync(db, cancellationToken);

            var rows = await db.QueryAsync<string>(
                new CommandDefinition(sql, new { ConnectionId = connectionId }, cancellationToken: cancellationToken));

            var results = new List<DiagnosticActionRecord>();
            foreach (var json in rows)
            {
                if (!string.IsNullOrWhiteSpace(json))
                {
                    var item = JsonSerializer.Deserialize<DiagnosticActionRecord>(json);
                    if (item is not null)
                    {
                        results.Add(item);
                    }
                }
            }

            return results;
        }
        catch (Exception ex) when (ex is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
        {
            _postgresUnavailable = true;
            return [];
        }
    }

    private async Task TryUpsertPostgresAsync(
        DiagnosticActionRecord record,
        CancellationToken cancellationToken)
    {
        const string sql = """
            INSERT INTO diagnostic_actions_history (
                id,
                connection_id,
                rule_key,
                category,
                severity,
                status,
                ai_verdict,
                title,
                target_object,
                analysis_sql,
                recommended_sql,
                applied_sql,
                record_json,
                inspected_at,
                applied_at,
                updated_at
            )
            VALUES (
                @Id,
                @ConnectionId,
                @RuleKey,
                @Category,
                @Severity,
                @Status,
                @AiVerdict,
                @Title,
                @TargetObject,
                @AnalysisSql,
                @RecommendedSql,
                @AppliedSqlScript,
                @RecordJson::jsonb,
                @InspectedAt,
                @AppliedAt,
                @UpdatedAt
            )
            ON CONFLICT (connection_id, rule_key) DO UPDATE SET
                status = EXCLUDED.status,
                ai_verdict = EXCLUDED.ai_verdict,
                analysis_sql = EXCLUDED.analysis_sql,
                recommended_sql = EXCLUDED.recommended_sql,
                applied_sql = EXCLUDED.applied_sql,
                record_json = EXCLUDED.record_json,
                inspected_at = EXCLUDED.inspected_at,
                applied_at = EXCLUDED.applied_at,
                updated_at = EXCLUDED.updated_at;
            """;

        try
        {
            await using var db = new NpgsqlConnection(_appDbConnectionString);
            await db.OpenAsync(cancellationToken);
            await EnsurePostgresSchemaAsync(db, cancellationToken);

            string json = JsonSerializer.Serialize(record);
            await db.ExecuteAsync(new CommandDefinition(
                sql,
                new
                {
                    record.Id,
                    record.ConnectionId,
                    record.RuleKey,
                    record.Category,
                    record.Severity,
                    record.Status,
                    record.AiVerdict,
                    record.Title,
                    record.TargetObject,
                    record.AnalysisSql,
                    record.RecommendedSql,
                    record.AppliedSqlScript,
                    RecordJson = json,
                    record.InspectedAt,
                    record.AppliedAt,
                    record.UpdatedAt
                },
                cancellationToken: cancellationToken));
        }
        catch (Exception ex) when (ex is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
        {
            _postgresUnavailable = true;
        }
    }

    private async Task EnsurePostgresSchemaAsync(NpgsqlConnection db, CancellationToken cancellationToken)
    {
        if (_schemaInitialized)
        {
            return;
        }

        const string ddl = """
            CREATE TABLE IF NOT EXISTS diagnostic_actions_history (
                id UUID PRIMARY KEY,
                connection_id UUID NOT NULL,
                rule_key VARCHAR(255) NOT NULL,
                category VARCHAR(50) NOT NULL,
                severity VARCHAR(50) NOT NULL,
                status VARCHAR(50) NOT NULL,
                ai_verdict VARCHAR(50) NOT NULL,
                title VARCHAR(500) NOT NULL,
                target_object VARCHAR(500) NOT NULL,
                analysis_sql TEXT NOT NULL,
                recommended_sql TEXT NOT NULL,
                applied_sql TEXT NULL,
                record_json JSONB NOT NULL,
                inspected_at TIMESTAMPTZ NULL,
                applied_at TIMESTAMPTZ NULL,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (connection_id, rule_key)
            );
            """;

        await db.ExecuteAsync(new CommandDefinition(ddl, cancellationToken: cancellationToken));
        _schemaInitialized = true;
    }

    private async Task SaveLocalSingleAsync(DiagnosticActionRecord record, CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken);
        try
        {
            var existing = await LoadLocalInternalAsync(cancellationToken);
            var filtered = existing
                .Where(x => !(x.ConnectionId == record.ConnectionId &&
                              string.Equals(x.RuleKey, record.RuleKey, StringComparison.OrdinalIgnoreCase)))
                .ToList();
            filtered.Insert(0, record);

            await using var stream = File.Create(_localActionsPath);
            await JsonSerializer.SerializeAsync(stream, filtered, cancellationToken: cancellationToken);
        }
        finally
        {
            _lock.Release();
        }
    }

    private async Task SaveLocalManyAsync(
        Guid connectionId,
        IReadOnlyList<DiagnosticActionRecord> records,
        CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken);
        try
        {
            var existing = await LoadLocalInternalAsync(cancellationToken);
            var otherConnections = existing.Where(x => x.ConnectionId != connectionId).ToList();
            otherConnections.AddRange(records);

            await using var stream = File.Create(_localActionsPath);
            await JsonSerializer.SerializeAsync(stream, otherConnections, cancellationToken: cancellationToken);
        }
        finally
        {
            _lock.Release();
        }
    }

    private async Task<List<DiagnosticActionRecord>> LoadLocalAllAsync(CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken);
        try
        {
            return await LoadLocalInternalAsync(cancellationToken);
        }
        finally
        {
            _lock.Release();
        }
    }

    private async Task<List<DiagnosticActionRecord>> LoadLocalInternalAsync(CancellationToken cancellationToken)
    {
        if (!File.Exists(_localActionsPath))
        {
            return [];
        }

        try
        {
            await using var stream = File.OpenRead(_localActionsPath);
            var items = await JsonSerializer.DeserializeAsync<List<DiagnosticActionRecord>>(
                stream,
                cancellationToken: cancellationToken);
            return items ?? [];
        }
        catch
        {
            return [];
        }
    }
}
