using System.Data.Common;
using DbMind.Application.Ports;
using DbMind.Domain.ValueObjects;
using Microsoft.Data.SqlClient;
using Npgsql;

namespace DbMind.Infrastructure.Persistence.TargetDb;

/// <summary>
/// Builds strongly-typed ADO.NET connection strings (preventing Connection String Injection)
/// and tests connectivity before storing encrypted credentials.
/// </summary>
public sealed class AdoNetConnectivityTester : ITargetDatabaseConnectivityTester
{
    private static readonly char[] ForbiddenCredentialChars = [';', '=', '\'', '"', '\r', '\n', '\0'];

    private static readonly HashSet<string> BlockedSsrfHosts = new(StringComparer.OrdinalIgnoreCase)
    {
        "169.254.169.254",
        "metadata.google.internal",
        "metadata.goog",
        "100.100.100.200",
        "fd00:ec2::254",
        "[fd00:ec2::254]"
    };

    public string BuildSafeConnectionString(StructuredConnectionCredentials credentials)
    {
        ArgumentNullException.ThrowIfNull(credentials);
        ValidateCredentialsSafety(credentials);

        return credentials.DatabaseType switch
        {
            DatabaseType.SqlServer => BuildSqlServerConnectionString(credentials),
            DatabaseType.Postgres => BuildPostgresConnectionString(credentials),
            _ => throw new ArgumentOutOfRangeException(nameof(credentials), "Unsupported database type.")
        };
    }

    private static void ValidateCredentialsSafety(StructuredConnectionCredentials credentials)
    {
        if (credentials.Port is <= 0 or > 65535)
        {
            throw new ArgumentException("Porta de conexão inválida. Deve estar entre 1 e 65535.", nameof(credentials));
        }

        string host = credentials.Host?.Trim() ?? string.Empty;
        string dbName = credentials.DatabaseName?.Trim() ?? string.Empty;
        string username = credentials.Username?.Trim() ?? string.Empty;

        if (string.IsNullOrWhiteSpace(host) || host.IndexOfAny(ForbiddenCredentialChars) >= 0)
        {
            throw new ArgumentException("Host contém caracteres inválidos ou delimitadores de Connection String proibidos.", nameof(credentials));
        }

        if (BlockedSsrfHosts.Contains(host))
        {
            throw new ArgumentException("Host bloqueado por política de prevenção a SSRF (Cloud Metadata Endpoint).", nameof(credentials));
        }

        if (string.IsNullOrWhiteSpace(dbName) || dbName.IndexOfAny(ForbiddenCredentialChars) >= 0)
        {
            throw new ArgumentException("Nome do banco de dados contém caracteres inválidos ou delimitadores proibidos.", nameof(credentials));
        }

        if (string.IsNullOrWhiteSpace(username) || username.IndexOfAny(ForbiddenCredentialChars) >= 0)
        {
            throw new ArgumentException("Nome de usuário contém caracteres inválidos ou delimitadores proibidos.", nameof(credentials));
        }
    }

    public async Task VerifyConnectivityAsync(
        DatabaseType databaseType,
        string connectionString,
        CancellationToken cancellationToken = default)
    {
        await using DbConnection connection = databaseType switch
        {
            DatabaseType.SqlServer => new SqlConnection(connectionString),
            DatabaseType.Postgres => new NpgsqlConnection(connectionString),
            _ => throw new ArgumentOutOfRangeException(nameof(databaseType))
        };

        await connection.OpenAsync(cancellationToken);
        await using DbCommand cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT 1;";
        cmd.CommandTimeout = 5;
        await cmd.ExecuteScalarAsync(cancellationToken);
    }

    private static string BuildSqlServerConnectionString(StructuredConnectionCredentials credentials)
    {
        var builder = new SqlConnectionStringBuilder
        {
            DataSource = $"{credentials.Host.Trim()},{credentials.Port}",
            InitialCatalog = credentials.DatabaseName.Trim(),
            UserID = credentials.Username.Trim(),
            Password = credentials.Password,
            PersistSecurityInfo = false,
            Enlist = false,
            Encrypt = credentials.EncryptSsl,
            TrustServerCertificate = true,
            ConnectTimeout = 8,
            ApplicationName = "DBMind-SqlFirewallProxy"
        };

        return builder.ConnectionString;
    }

    private static string BuildPostgresConnectionString(StructuredConnectionCredentials credentials)
    {
        var builder = new NpgsqlConnectionStringBuilder
        {
            Host = credentials.Host.Trim(),
            Port = credentials.Port,
            Database = credentials.DatabaseName.Trim(),
            Username = credentials.Username.Trim(),
            Password = credentials.Password,
            PersistSecurityInfo = false,
            Enlist = false,
            SslMode = credentials.EncryptSsl ? SslMode.Prefer : SslMode.Disable,
            Timeout = 10,
            CommandTimeout = 15,
            ApplicationName = "DBMind-SqlFirewallProxy"
        };

        return builder.ConnectionString;
    }
}
