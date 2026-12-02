using System.Data.Common;
using System.Diagnostics;
using DbMind.Application.Ports;
using DbMind.Application.UseCases;
using DbMind.Domain.Security;
using DbMind.Domain.ValueObjects;
using Microsoft.Data.SqlClient;
using Npgsql;

namespace DbMind.Infrastructure.Persistence.TargetDb;

/// <summary>
/// Executes dynamic SQL scripts via ADO.NET strictly after Pre-Flight AST approval
/// or verified diagnostic remediation guardrails.
/// Supports multi-statement batches (e.g., CREATE TABLE #temp; INSERT INTO #temp; SELECT * FROM #temp; DROP TABLE #temp;)
/// by iterating over all result sets and capturing the tabular result set with columns and rows.
/// </summary>
public sealed class DapperSafeSqlExecutor : ISafeSqlExecutor
{
    private readonly IConnectionRepository _connectionRepository;
    private readonly ICredentialProtector _credentialProtector;

    public DapperSafeSqlExecutor(
        IConnectionRepository connectionRepository,
        ICredentialProtector credentialProtector)
    {
        _connectionRepository = connectionRepository;
        _credentialProtector = credentialProtector;
    }

    public async Task<SafeQueryExecutionResult> ExecuteValidatedQueryAsync(
        Guid connectionId,
        ValidatedSqlCommand validatedCommand,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(validatedCommand);

        var connectionEntity = await _connectionRepository.GetByIdAsync(connectionId, cancellationToken)
            ?? throw new KeyNotFoundException($"Conexão de banco de dados '{connectionId}' não encontrada.");

        string plainConnectionString = _credentialProtector.Decrypt(connectionEntity.EncryptedConnectionString);

        await using DbConnection dbConnection = connectionEntity.DatabaseType switch
        {
            DatabaseType.SqlServer => new SqlConnection(plainConnectionString),
            DatabaseType.Postgres => new NpgsqlConnection(plainConnectionString),
            _ => throw new ArgumentOutOfRangeException(nameof(connectionEntity.DatabaseType))
        };

        var stopwatch = Stopwatch.StartNew();
        await dbConnection.OpenAsync(cancellationToken);

        // Defense-in-depth: When no session temporary tables are used in PostgreSQL, enforce a READ ONLY session
        if (connectionEntity.DatabaseType == DatabaseType.Postgres &&
            validatedCommand.ValidationResult.DetectedTempTables.Count == 0)
        {
            await using DbCommand readOnlyGuard = dbConnection.CreateCommand();
            readOnlyGuard.CommandText = "SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY;";
            readOnlyGuard.CommandTimeout = 5;
            await readOnlyGuard.ExecuteNonQueryAsync(cancellationToken);
        }

        return await RunCommandAndReadResultsAsync(
            dbConnection,
            validatedCommand.SqlScript,
            stopwatch,
            cancellationToken);
    }

    public async Task<SafeQueryExecutionResult> ExecuteDiagnosticRemediationAsync(
        Guid connectionId,
        string remediationSql,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(remediationSql);

        var connectionEntity = await _connectionRepository.GetByIdAsync(connectionId, cancellationToken)
            ?? throw new KeyNotFoundException($"Conexão de banco de dados '{connectionId}' não encontrada.");

        // Defense-in-depth check ensuring destructive operations on physical tables are blocked
        DiagnosticActionsUseCase.ValidateSafeRemediationScript(remediationSql, connectionEntity.DatabaseType);

        string plainConnectionString = _credentialProtector.Decrypt(connectionEntity.EncryptedConnectionString);

        await using DbConnection dbConnection = connectionEntity.DatabaseType switch
        {
            DatabaseType.SqlServer => new SqlConnection(plainConnectionString),
            DatabaseType.Postgres => new NpgsqlConnection(plainConnectionString),
            _ => throw new ArgumentOutOfRangeException(nameof(connectionEntity.DatabaseType))
        };

        var stopwatch = Stopwatch.StartNew();
        await dbConnection.OpenAsync(cancellationToken);

        return await RunCommandAndReadResultsAsync(
            dbConnection,
            remediationSql,
            stopwatch,
            cancellationToken);
    }

    private static async Task<SafeQueryExecutionResult> RunCommandAndReadResultsAsync(
        DbConnection dbConnection,
        string sqlScript,
        Stopwatch stopwatch,
        CancellationToken cancellationToken)
    {
        await using DbCommand command = dbConnection.CreateCommand();
        command.CommandText = sqlScript;
        command.CommandTimeout = 45;

        var columns = new List<string>();
        var resultRows = new List<IDictionary<string, object?>>();

        await using DbDataReader reader = await command.ExecuteReaderAsync(cancellationToken);

        do
        {
            if (reader.FieldCount > 0)
            {
                var currentColumns = new List<string>(reader.FieldCount);
                for (int i = 0; i < reader.FieldCount; i++)
                {
                    string colName = reader.GetName(i);
                    currentColumns.Add(string.IsNullOrWhiteSpace(colName) ? $"Column_{i + 1}" : colName);
                }

                var currentRows = new List<IDictionary<string, object?>>();
                while (await reader.ReadAsync(cancellationToken))
                {
                    var rowDict = new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase);
                    for (int i = 0; i < reader.FieldCount; i++)
                    {
                        object? val = reader.IsDBNull(i) ? null : reader.GetValue(i);
                        rowDict[currentColumns[i]] = val;
                    }
                    currentRows.Add(rowDict);
                }

                columns = currentColumns;
                resultRows = currentRows;
            }
        }
        while (await reader.NextResultAsync(cancellationToken));

        stopwatch.Stop();

        int rowsAffected = resultRows.Count > 0
            ? resultRows.Count
            : Math.Max(0, reader.RecordsAffected);

        return new SafeQueryExecutionResult(
            RowsAffected: rowsAffected,
            ExecutionTimeMs: Math.Round(stopwatch.Elapsed.TotalMilliseconds, 2),
            Columns: columns,
            Data: resultRows);
    }
}
