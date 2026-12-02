using System.Text.Json;
using Dapper;
using DbMind.Application.Ports;
using DbMind.Domain.Entities;
using DbMind.Domain.ValueObjects;
using Npgsql;

namespace DbMind.Infrastructure.Persistence.AppDb;

public sealed class DapperAiProviderRepository : IAiProviderRepository
{
    private readonly string _appDbConnectionString;
    private readonly string _localFallbackPath;
    private readonly SemaphoreSlim _lock = new(1, 1);
    private volatile bool _schemaInitialized;
    private volatile bool _postgresUnavailable;

    public DapperAiProviderRepository(string appDbConnectionString)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(appDbConnectionString);
        _appDbConnectionString = appDbConnectionString;
        _localFallbackPath = Path.Combine(AppContext.BaseDirectory, "dbmind-ai-provider.encrypted.json");
    }

    public async Task<AiProviderConfiguration?> GetActiveConfigurationAsync(CancellationToken cancellationToken = default)
    {
        var localConfig = await LoadFromLocalFileAsync(cancellationToken);
        if (localConfig is not null)
        {
            return localConfig;
        }

        if (!_postgresUnavailable)
        {
            var (pgAvailable, pgConfig) = await TryGetFromPostgresAsync(cancellationToken);
            if (pgAvailable && pgConfig is not null)
            {
                return pgConfig;
            }
        }

        return null;
    }

    public async Task SaveConfigurationAsync(AiProviderConfiguration configuration, CancellationToken cancellationToken = default)
    {
        // Always save to local encrypted file first and try Postgres app-db if available
        await SaveToLocalFileAsync(configuration, cancellationToken);
        if (!_postgresUnavailable)
        {
            await TrySaveToPostgresAsync(configuration, cancellationToken);
        }
    }

    private async Task<(bool Available, AiProviderConfiguration? Config)> TryGetFromPostgresAsync(
        CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT
                provider AS Provider,
                auth_mode AS AuthMode,
                model_name AS ModelName,
                encrypted_api_key AS EncryptedApiKey,
                masked_api_key AS MaskedApiKey,
                updated_at AS UpdatedAt
            FROM ai_provider_settings
            WHERE id = 1;
            """;

        try
        {
            await using var db = new NpgsqlConnection(_appDbConnectionString);
            await db.OpenAsync(cancellationToken);
            await EnsurePostgresSchemaAsync(db, cancellationToken);

            var row = await db.QuerySingleOrDefaultAsync<AiProviderRow>(
                new CommandDefinition(sql, cancellationToken: cancellationToken));

            return (true, row?.ToEntity());
        }
        catch (Exception ex) when (ex is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
        {
            _postgresUnavailable = true;
            return (false, null);
        }
    }

    private async Task<bool> TrySaveToPostgresAsync(
        AiProviderConfiguration config,
        CancellationToken cancellationToken)
    {
        const string sql = """
            INSERT INTO ai_provider_settings (
                id,
                provider,
                auth_mode,
                model_name,
                encrypted_api_key,
                masked_api_key,
                updated_at
            )
            VALUES (
                1,
                @Provider,
                @AuthMode,
                @ModelName,
                @EncryptedApiKey,
                @MaskedApiKey,
                @UpdatedAt
            )
            ON CONFLICT (id) DO UPDATE SET
                provider = EXCLUDED.provider,
                auth_mode = EXCLUDED.auth_mode,
                model_name = EXCLUDED.model_name,
                encrypted_api_key = EXCLUDED.encrypted_api_key,
                masked_api_key = EXCLUDED.masked_api_key,
                updated_at = EXCLUDED.updated_at;
            """;

        try
        {
            await using var db = new NpgsqlConnection(_appDbConnectionString);
            await db.OpenAsync(cancellationToken);
            await EnsurePostgresSchemaAsync(db, cancellationToken);

            await db.ExecuteAsync(new CommandDefinition(
                sql,
                new
                {
                    Provider = config.Provider.ToString(),
                    AuthMode = config.AuthMode.ToString(),
                    config.ModelName,
                    config.EncryptedApiKey,
                    config.MaskedApiKey,
                    config.UpdatedAt
                },
                cancellationToken: cancellationToken));

            return true;
        }
        catch (Exception ex) when (ex is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
        {
            _postgresUnavailable = true;
            return false;
        }
    }

    private async Task EnsurePostgresSchemaAsync(NpgsqlConnection db, CancellationToken cancellationToken)
    {
        if (_schemaInitialized)
        {
            return;
        }

        const string ddl = """
            CREATE TABLE IF NOT EXISTS ai_provider_settings (
                id INT PRIMARY KEY,
                provider VARCHAR(50) NOT NULL,
                auth_mode VARCHAR(50) NOT NULL,
                model_name VARCHAR(100) NOT NULL,
                encrypted_api_key TEXT NULL,
                masked_api_key VARCHAR(64) NULL,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            """;

        await db.ExecuteAsync(new CommandDefinition(ddl, cancellationToken: cancellationToken));
        _schemaInitialized = true;
    }

    private async Task SaveToLocalFileAsync(AiProviderConfiguration config, CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken);
        try
        {
            await using var stream = File.Create(_localFallbackPath);
            await JsonSerializer.SerializeAsync(stream, config, cancellationToken: cancellationToken);
        }
        finally
        {
            _lock.Release();
        }
    }

    private async Task<AiProviderConfiguration?> LoadFromLocalFileAsync(CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken);
        try
        {
            if (!File.Exists(_localFallbackPath))
            {
                return null;
            }

            await using var stream = File.OpenRead(_localFallbackPath);
            return await JsonSerializer.DeserializeAsync<AiProviderConfiguration>(stream, cancellationToken: cancellationToken);
        }
        catch
        {
            return null;
        }
        finally
        {
            _lock.Release();
        }
    }

    private sealed class AiProviderRow
    {
        public string Provider { get; init; } = string.Empty;
        public string AuthMode { get; init; } = string.Empty;
        public string ModelName { get; init; } = string.Empty;
        public string? EncryptedApiKey { get; init; }
        public string? MaskedApiKey { get; init; }
        public DateTimeOffset UpdatedAt { get; init; }

        public AiProviderConfiguration ToEntity() =>
            new()
            {
                Provider = Enum.Parse<AiProviderType>(Provider, ignoreCase: true),
                AuthMode = Enum.Parse<AiAuthMode>(AuthMode, ignoreCase: true),
                ModelName = ModelName,
                EncryptedApiKey = EncryptedApiKey,
                MaskedApiKey = MaskedApiKey,
                UpdatedAt = UpdatedAt
            };
    }
}
