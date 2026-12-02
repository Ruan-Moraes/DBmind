using System.Text.Json;
using Dapper;
using DbMind.Application.Ports;
using DbMind.Domain.Entities;
using Npgsql;

namespace DbMind.Infrastructure.Persistence.AppDb;

/// <summary>
/// Persists the AI-generated semantic catalog of tables and columns in the internal database table
/// (schema_semantic_catalog) via Dapper, and mirrors to a local vault file so it is only re-generated
/// when the user manually triggers a refresh.
/// </summary>
public sealed class DapperSemanticCatalogRepository : ISemanticCatalogRepository
{
    private readonly string _appDbConnectionString;
    private readonly string _localCatalogPath;
    private readonly SemaphoreSlim _lock = new(1, 1);
    private volatile bool _schemaInitialized;
    private volatile bool _postgresUnavailable;

    public DapperSemanticCatalogRepository(string appDbConnectionString)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(appDbConnectionString);
        _appDbConnectionString = appDbConnectionString;
        _localCatalogPath = Path.Combine(AppContext.BaseDirectory, "dbmind-semantic-catalog.json");
    }

    public async Task<DatabaseSemanticCatalog?> GetByConnectionIdAsync(
        Guid connectionId,
        CancellationToken cancellationToken = default)
    {
        var localItems = await LoadLocalAllAsync(cancellationToken);
        var localMatch = localItems.FirstOrDefault(x => x.ConnectionId == connectionId);
        if (localMatch is not null)
        {
            return localMatch;
        }

        if (!_postgresUnavailable)
        {
            var pgMatch = await TryGetFromPostgresAsync(connectionId, cancellationToken);
            if (pgMatch is not null)
            {
                return pgMatch;
            }
        }

        return null;
    }

    public async Task SaveCatalogAsync(
        DatabaseSemanticCatalog catalog,
        CancellationToken cancellationToken = default)
    {
        await SaveLocalAsync(catalog, cancellationToken);

        if (!_postgresUnavailable)
        {
            await TrySaveToPostgresAsync(catalog, cancellationToken);
        }
    }

    private async Task<DatabaseSemanticCatalog?> TryGetFromPostgresAsync(
        Guid connectionId,
        CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT catalog_json
            FROM schema_semantic_catalog
            WHERE connection_id = @ConnectionId;
            """;

        try
        {
            await using var db = new NpgsqlConnection(_appDbConnectionString);
            await db.OpenAsync(cancellationToken);
            await EnsurePostgresSchemaAsync(db, cancellationToken);

            var json = await db.QuerySingleOrDefaultAsync<string>(
                new CommandDefinition(sql, new { ConnectionId = connectionId }, cancellationToken: cancellationToken));

            if (string.IsNullOrWhiteSpace(json))
            {
                return null;
            }

            return JsonSerializer.Deserialize<DatabaseSemanticCatalog>(json);
        }
        catch (Exception ex) when (ex is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
        {
            _postgresUnavailable = true;
            return null;
        }
    }

    private async Task TrySaveToPostgresAsync(
        DatabaseSemanticCatalog catalog,
        CancellationToken cancellationToken)
    {
        const string sql = """
            INSERT INTO schema_semantic_catalog (
                connection_id,
                batch_count_processed,
                catalog_json,
                updated_at
            )
            VALUES (
                @ConnectionId,
                @BatchCountProcessed,
                @CatalogJson::jsonb,
                @UpdatedAt
            )
            ON CONFLICT (connection_id) DO UPDATE SET
                batch_count_processed = EXCLUDED.batch_count_processed,
                catalog_json = EXCLUDED.catalog_json,
                updated_at = EXCLUDED.updated_at;
            """;

        try
        {
            await using var db = new NpgsqlConnection(_appDbConnectionString);
            await db.OpenAsync(cancellationToken);
            await EnsurePostgresSchemaAsync(db, cancellationToken);

            string json = JsonSerializer.Serialize(catalog);
            await db.ExecuteAsync(new CommandDefinition(
                sql,
                new
                {
                    catalog.ConnectionId,
                    catalog.BatchCountProcessed,
                    CatalogJson = json,
                    catalog.UpdatedAt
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
            CREATE TABLE IF NOT EXISTS schema_semantic_catalog (
                connection_id UUID PRIMARY KEY,
                batch_count_processed INT NOT NULL DEFAULT 1,
                catalog_json JSONB NOT NULL,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            """;

        await db.ExecuteAsync(new CommandDefinition(ddl, cancellationToken: cancellationToken));
        _schemaInitialized = true;
    }

    private async Task SaveLocalAsync(DatabaseSemanticCatalog catalog, CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken);
        try
        {
            var existing = await LoadLocalInternalAsync(cancellationToken);
            var updated = new List<DatabaseSemanticCatalog> { catalog };
            updated.AddRange(existing.Where(x => x.ConnectionId != catalog.ConnectionId));

            await using var stream = File.Create(_localCatalogPath);
            await JsonSerializer.SerializeAsync(stream, updated, cancellationToken: cancellationToken);
        }
        finally
        {
            _lock.Release();
        }
    }

    private async Task<List<DatabaseSemanticCatalog>> LoadLocalAllAsync(CancellationToken cancellationToken)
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

    private async Task<List<DatabaseSemanticCatalog>> LoadLocalInternalAsync(CancellationToken cancellationToken)
    {
        if (!File.Exists(_localCatalogPath))
        {
            return [];
        }

        try
        {
            await using var stream = File.OpenRead(_localCatalogPath);
            var items = await JsonSerializer.DeserializeAsync<List<DatabaseSemanticCatalog>>(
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
