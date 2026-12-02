using DbMind.Domain.Security;

namespace DbMind.Application.Ports;

public sealed record SafeQueryExecutionResult(
    int RowsAffected,
    double ExecutionTimeMs,
    IReadOnlyList<string> Columns,
    IReadOnlyList<IDictionary<string, object?>> Data);

/// <summary>
/// Executes SQL via Dapper/ADO.NET strictly after Pre-Flight AST Firewall approval
/// or verified diagnostic remediation guardrails.
/// </summary>
public interface ISafeSqlExecutor
{
    Task<SafeQueryExecutionResult> ExecuteValidatedQueryAsync(
        Guid connectionId,
        ValidatedSqlCommand validatedCommand,
        CancellationToken cancellationToken = default);

    Task<SafeQueryExecutionResult> ExecuteDiagnosticRemediationAsync(
        Guid connectionId,
        string remediationSql,
        CancellationToken cancellationToken = default) =>
        throw new NotSupportedException("Remediation execution not implemented.");
}
