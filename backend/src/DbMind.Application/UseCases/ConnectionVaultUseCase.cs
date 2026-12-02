using System.Data.Common;
using System.Diagnostics;
using DbMind.Application.Ports;
using DbMind.Domain.Entities;
using DbMind.Domain.ValueObjects;

namespace DbMind.Application.UseCases;

public sealed record RegisterConnectionCommand(
    string Name,
    DatabaseType DatabaseType,
    string Host,
    int Port,
    string DatabaseName,
    string Username,
    string Password,
    bool EncryptSsl = true);

public sealed record TestConnectionCommand(
    DatabaseType DatabaseType,
    string Host,
    int Port,
    string DatabaseName,
    string Username,
    string Password,
    bool EncryptSsl = true);

public sealed record ConnectionTestResultDto(
    bool IsReachable,
    double LatencyMs,
    string Message);

public sealed record ConnectionSummaryDto(
    Guid Id,
    string Name,
    DatabaseType DatabaseType,
    string MaskedHost,
    string DatabaseName,
    DateTimeOffset CreatedAt);

public sealed class ConnectionVaultUseCase
{
    private readonly IConnectionRepository _connectionRepository;
    private readonly ICredentialProtector _credentialProtector;
    private readonly ITargetDatabaseConnectivityTester _connectivityTester;

    public ConnectionVaultUseCase(
        IConnectionRepository connectionRepository,
        ICredentialProtector credentialProtector,
        ITargetDatabaseConnectivityTester connectivityTester)
    {
        _connectionRepository = connectionRepository;
        _credentialProtector = credentialProtector;
        _connectivityTester = connectivityTester;
    }

    public async Task<ConnectionTestResultDto> TestConnectionAsync(
        TestConnectionCommand command,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(command.Host) ||
            string.IsNullOrWhiteSpace(command.DatabaseName) ||
            string.IsNullOrWhiteSpace(command.Username) ||
            string.IsNullOrWhiteSpace(command.Password))
        {
            return new ConnectionTestResultDto(
                IsReachable: false,
                LatencyMs: 0,
                Message: "Preencha Host, Porta, Database, Usuário e Senha para testar a conexão.");
        }

        var credentials = new StructuredConnectionCredentials(
            command.DatabaseType,
            command.Host,
            command.Port,
            command.DatabaseName,
            command.Username,
            command.Password,
            command.EncryptSsl);

        string safeConnectionString = _connectivityTester.BuildSafeConnectionString(credentials);
        var stopwatch = Stopwatch.StartNew();

        try
        {
            await _connectivityTester.VerifyConnectivityAsync(
                command.DatabaseType,
                safeConnectionString,
                cancellationToken);
            stopwatch.Stop();

            return new ConnectionTestResultDto(
                IsReachable: true,
                LatencyMs: Math.Round(stopwatch.Elapsed.TotalMilliseconds, 2),
                Message: $"Conexão estabelecida com sucesso em {command.Host}:{command.Port}/{command.DatabaseName} ({command.DatabaseType}).");
        }
        catch (Exception ex) when (ex is DbException or InvalidOperationException or TimeoutException)
        {
            stopwatch.Stop();
            return new ConnectionTestResultDto(
                IsReachable: false,
                LatencyMs: Math.Round(stopwatch.Elapsed.TotalMilliseconds, 2),
                Message: $"Não foi possível conectar em {command.Host}:{command.Port}/{command.DatabaseName}: {ex.Message}");
        }
    }

    public async Task<ConnectionSummaryDto> RegisterConnectionAsync(
        RegisterConnectionCommand command,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(command.Name);
        ArgumentException.ThrowIfNullOrWhiteSpace(command.Host);
        ArgumentException.ThrowIfNullOrWhiteSpace(command.DatabaseName);
        ArgumentException.ThrowIfNullOrWhiteSpace(command.Username);
        ArgumentException.ThrowIfNullOrWhiteSpace(command.Password);

        var credentials = new StructuredConnectionCredentials(
            command.DatabaseType,
            command.Host,
            command.Port,
            command.DatabaseName,
            command.Username,
            command.Password,
            command.EncryptSsl);

        // 1. Build a safe connection string using strongly-typed ADO.NET builders (prevents Connection String Injection)
        string safeConnectionString = _connectivityTester.BuildSafeConnectionString(credentials);

        // 2. Verify connectivity before persisting
        await _connectivityTester.VerifyConnectivityAsync(command.DatabaseType, safeConnectionString, cancellationToken);

        // 3. Encrypt the connection string in memory using AES-256-GCM before touching app-db
        string encryptedConnectionString = _credentialProtector.Encrypt(safeConnectionString);

        var entity = new DatabaseConnection
        {
            Id = Guid.NewGuid(),
            Name = command.Name.Trim(),
            DatabaseType = command.DatabaseType,
            MaskedHost = MaskHostAndPort(command.Host, command.Port),
            DatabaseName = command.DatabaseName.Trim(),
            EncryptedConnectionString = encryptedConnectionString,
            CreatedAt = DateTimeOffset.UtcNow
        };

        await _connectionRepository.SaveAsync(entity, cancellationToken);

        return MapToSummary(entity);
    }

    public async Task<IReadOnlyList<ConnectionSummaryDto>> ListConnectionsAsync(
        CancellationToken cancellationToken = default)
    {
        var connections = await _connectionRepository.ListAllAsync(cancellationToken);
        return connections.Select(MapToSummary).ToList();
    }

    public async Task<bool> DeleteConnectionAsync(
        Guid id,
        CancellationToken cancellationToken = default)
    {
        return await _connectionRepository.DeleteAsync(id, cancellationToken);
    }

    public static string MaskHostAndPort(string host, int port)
    {
        var trimmed = host.Trim();
        var parts = trimmed.Split('.');
        if (parts.Length == 4)
        {
            return $"{parts[0]}.{parts[1]}.***.***:{port}";
        }

        if (trimmed.Length <= 4)
        {
            return $"***:{port}";
        }

        return $"{trimmed[..3]}***{trimmed[^2..]}:{port}";
    }

    private static ConnectionSummaryDto MapToSummary(DatabaseConnection entity) =>
        new(
            entity.Id,
            entity.Name,
            entity.DatabaseType,
            entity.MaskedHost,
            entity.DatabaseName,
            entity.CreatedAt);
}
