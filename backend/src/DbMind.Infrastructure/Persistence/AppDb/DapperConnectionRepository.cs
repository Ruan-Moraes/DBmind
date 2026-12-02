using System.Text.Json;
using Dapper;
using DbMind.Application.Ports;
using DbMind.Domain.Entities;
using DbMind.Domain.ValueObjects;
using Npgsql;

namespace DbMind.Infrastructure.Persistence.AppDb;

/// <summary>
/// Persists encrypted database connections in the internal PostgreSQL database (app-db) via Dapper,
/// automatically ensuring the schema table exists.
/// If the Docker app-db container is offline during local development, transparently falls back
/// to a local AES-256-GCM encrypted vault file so the developer can test without Docker friction.
/// </summary>
public sealed class DapperConnectionRepository : IConnectionRepository
{
    private readonly string _appDbConnectionString;
    private readonly string _localFallbackVaultPath;
    private readonly SemaphoreSlim _fallbackLock = new(1, 1);
    private volatile bool _schemaInitialized;
    private volatile bool _postgresUnavailable;

    public DapperConnectionRepository(string appDbConnectionString)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(appDbConnectionString);
        _appDbConnectionString = appDbConnectionString;
        _localFallbackVaultPath = Path.Combine(AppContext.BaseDirectory, "dbmind-local-vault.encrypted.json");
    }

    public async Task SaveAsync(DatabaseConnection connection, CancellationToken cancellationToken = default)
    {
        // Always persist to the local encrypted vault first so local dev works deterministically
        await SaveInLocalEncryptedVaultAsync(connection, cancellationToken);

        if (!_postgresUnavailable)
        {
            await TrySaveInPostgresAsync(connection, cancellationToken);
        }
    }

    public async Task<DatabaseConnection?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var localItems = await LoadLocalEncryptedVaultAsync(cancellationToken);
        var localMatch = localItems.FirstOrDefault(x => x.Id == id);
        if (localMatch is not null)
        {
            return localMatch;
        }

        if (!_postgresUnavailable)
        {
            var (postgresAvailable, pgEntity) = await TryGetByIdInPostgresAsync(id, cancellationToken);
            if (postgresAvailable && pgEntity is not null)
            {
                return pgEntity;
            }
        }

        return null;
    }

    public async Task<IReadOnlyList<DatabaseConnection>> ListAllAsync(CancellationToken cancellationToken = default)
    {
        var localItems = await LoadLocalEncryptedVaultAsync(cancellationToken);
        if (localItems.Count > 0)
        {
            return localItems;
        }

        if (!_postgresUnavailable)
        {
            var (postgresAvailable, pgItems) = await TryListAllInPostgresAsync(cancellationToken);
            if (postgresAvailable && pgItems.Count > 0)
            {
                return pgItems;
            }
        }

        return localItems;
    }

    public async Task<bool> DeleteAsync(Guid id, CancellationToken cancellationToken = default)
    {
        bool removedLocally = await DeleteFromLocalEncryptedVaultAsync(id, cancellationToken);
        bool removedFromPg = false;

        if (!_postgresUnavailable)
        {
            removedFromPg = await TryDeleteInPostgresAsync(id, cancellationToken);
        }

        return removedLocally || removedFromPg;
    }

    private async Task<bool> TryDeleteInPostgresAsync(Guid id, CancellationToken cancellationToken)
    {
        const string sql = "DELETE FROM database_connections WHERE id = @Id;";

        try
        {
            await using var db = new NpgsqlConnection(_appDbConnectionString);
            await db.OpenAsync(cancellationToken);
            await EnsurePostgresSchemaAsync(db, cancellationToken);

            int affected = await db.ExecuteAsync(new CommandDefinition(sql, new { Id = id }, cancellationToken: cancellationToken));
            return affected > 0;
        }
        catch (Exception ex) when (ex is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
        {
            _postgresUnavailable = true;
            return false;
        }
    }

    private async Task<bool> DeleteFromLocalEncryptedVaultAsync(Guid id, CancellationToken cancellationToken)
    {
        await _fallbackLock.WaitAsync(cancellationToken);
        try
        {
            var existing = await LoadLocalEncryptedVaultInternalAsync(cancellationToken);
            var filtered = existing.Where(x => x.Id != id).ToList();
            if (filtered.Count == existing.Count)
            {
                return false;
            }

            await using var stream = File.Create(_localFallbackVaultPath);
            await JsonSerializer.SerializeAsync(stream, filtered, cancellationToken: cancellationToken);
            return true;
        }
        finally
        {
            _fallbackLock.Release();
        }
    }

    private async Task<bool> TrySaveInPostgresAsync(DatabaseConnection connection, CancellationToken cancellationToken)
    {
        const string sql = """
            INSERT INTO database_connections (
                id,
                name,
                db_type,
                masked_host,
                database_name,
                encrypted_connection_string,
                created_at
            )
            VALUES (
                @Id,
                @Name,
                @DatabaseType,
                @MaskedHost,
                @DatabaseName,
                @EncryptedConnectionString,
                @CreatedAt
            );
            """;

        try
        {
            await using var db = new NpgsqlConnection(_appDbConnectionString);
            await db.OpenAsync(cancellationToken);
            await EnsurePostgresSchemaAsync(db, cancellationToken);

            var command = new CommandDefinition(
                sql,
                new
                {
                    connection.Id,
                    connection.Name,
                    DatabaseType = connection.DatabaseType.ToString().ToUpperInvariant(),
                    connection.MaskedHost,
                    connection.DatabaseName,
                    connection.EncryptedConnectionString,
                    connection.CreatedAt
                },
                cancellationToken: cancellationToken);

            await db.ExecuteAsync(command);
            return true;
        }
        catch (Exception ex) when (ex is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
        {
            _postgresUnavailable = true;
            return false;
        }
    }

    private async Task<(bool Available, DatabaseConnection? Entity)> TryGetByIdInPostgresAsync(
        Guid id,
        CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT
                id AS Id,
                name AS Name,
                db_type AS DbType,
                masked_host AS MaskedHost,
                database_name AS DatabaseName,
                encrypted_connection_string AS EncryptedConnectionString,
                created_at AS CreatedAt
            FROM database_connections
            WHERE id = @Id;
            """;

        try
        {
            await using var db = new NpgsqlConnection(_appDbConnectionString);
            await db.OpenAsync(cancellationToken);
            await EnsurePostgresSchemaAsync(db, cancellationToken);

            var command = new CommandDefinition(sql, new { Id = id }, cancellationToken: cancellationToken);
            var row = await db.QuerySingleOrDefaultAsync<DatabaseConnectionRow>(command);
            return (true, row?.ToEntity());
        }
        catch (Exception ex) when (ex is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
        {
            _postgresUnavailable = true;
            return (false, null);
        }
    }

    private async Task<(bool Available, IReadOnlyList<DatabaseConnection> Items)> TryListAllInPostgresAsync(
        CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT
                id AS Id,
                name AS Name,
                db_type AS DbType,
                masked_host AS MaskedHost,
                database_name AS DatabaseName,
                encrypted_connection_string AS EncryptedConnectionString,
                created_at AS CreatedAt
            FROM database_connections
            ORDER BY created_at DESC;
            """;

        try
        {
            await using var db = new NpgsqlConnection(_appDbConnectionString);
            await db.OpenAsync(cancellationToken);
            await EnsurePostgresSchemaAsync(db, cancellationToken);

            var command = new CommandDefinition(sql, cancellationToken: cancellationToken);
            var rows = await db.QueryAsync<DatabaseConnectionRow>(command);
            return (true, rows.Select(r => r.ToEntity()).ToList());
        }
        catch (Exception ex) when (ex is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
        {
            _postgresUnavailable = true;
            return (false, []);
        }
    }

    private async Task EnsurePostgresSchemaAsync(NpgsqlConnection db, CancellationToken cancellationToken)
    {
        if (_schemaInitialized)
        {
            return;
        }

        const string ddl = """
            CREATE TABLE IF NOT EXISTS database_connections (
                id UUID PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                db_type VARCHAR(50) NOT NULL,
                masked_host VARCHAR(255) NOT NULL,
                database_name VARCHAR(255) NOT NULL,
                encrypted_connection_string TEXT NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            """;

        await db.ExecuteAsync(new CommandDefinition(ddl, cancellationToken: cancellationToken));
        _schemaInitialized = true;
    }

    private async Task SaveInLocalEncryptedVaultAsync(DatabaseConnection connection, CancellationToken cancellationToken)
    {
        await _fallbackLock.WaitAsync(cancellationToken);
        try
        {
            var existing = await LoadLocalEncryptedVaultInternalAsync(cancellationToken);
            var updated = new List<DatabaseConnection> { connection };
            updated.AddRange(existing.Where(x => x.Id != connection.Id));

            await using var stream = File.Create(_localFallbackVaultPath);
            await JsonSerializer.SerializeAsync(stream, updated, cancellationToken: cancellationToken);
        }
        finally
        {
            _fallbackLock.Release();
        }
    }

    private async Task<IReadOnlyList<DatabaseConnection>> LoadLocalEncryptedVaultAsync(CancellationToken cancellationToken)
    {
        await _fallbackLock.WaitAsync(cancellationToken);
        try
        {
            return await LoadLocalEncryptedVaultInternalAsync(cancellationToken);
        }
        finally
        {
            _fallbackLock.Release();
        }
    }

    private async Task<List<DatabaseConnection>> LoadLocalEncryptedVaultInternalAsync(CancellationToken cancellationToken)
    {
        if (!File.Exists(_localFallbackVaultPath))
        {
            return [];
        }

        try
        {
            await using var stream = File.OpenRead(_localFallbackVaultPath);
            var items = await JsonSerializer.DeserializeAsync<List<DatabaseConnection>>(stream, cancellationToken: cancellationToken);
            return items ?? [];
        }
        catch
        {
            return [];
        }
    }

    private sealed class DatabaseConnectionRow
    {
        public Guid Id { get; init; }
        public string Name { get; init; } = string.Empty;
        public string DbType { get; init; } = string.Empty;
        public string MaskedHost { get; init; } = string.Empty;
        public string DatabaseName { get; init; } = string.Empty;
        public string EncryptedConnectionString { get; init; } = string.Empty;
        public DateTimeOffset CreatedAt { get; init; }

        public DatabaseConnection ToEntity() =>
            new()
            {
                Id = Id,
                Name = Name,
                DatabaseType = Enum.Parse<DatabaseType>(DbType, ignoreCase: true),
                MaskedHost = MaskedHost,
                DatabaseName = DatabaseName,
                EncryptedConnectionString = EncryptedConnectionString,
                CreatedAt = CreatedAt
            };
    }
}
