using DbMind.Domain.ValueObjects;

namespace DbMind.Application.Ports;

public sealed record StructuredConnectionCredentials(
    DatabaseType DatabaseType,
    string Host,
    int Port,
    string DatabaseName,
    string Username,
    string Password,
    bool EncryptSsl = true);

public interface ITargetDatabaseConnectivityTester
{
    string BuildSafeConnectionString(StructuredConnectionCredentials credentials);
    Task VerifyConnectivityAsync(DatabaseType databaseType, string connectionString, CancellationToken cancellationToken = default);
}
