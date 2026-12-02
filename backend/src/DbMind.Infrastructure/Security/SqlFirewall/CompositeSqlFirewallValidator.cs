using DbMind.Domain.Security;
using DbMind.Domain.ValueObjects;

namespace DbMind.Infrastructure.Security.SqlFirewall;

/// <summary>
/// Selects the appropriate AST parser strategy (T-SQL ScriptDom vs PostgreSQL AST)
/// to enforce Pre-Flight SQL Firewall guardrails without contacting the database.
/// </summary>
public sealed class CompositeSqlFirewallValidator : ISqlFirewallValidator
{
    private readonly TSqlFirewallValidator _tSqlValidator = new();
    private readonly PostgresFirewallValidator _postgresValidator = new();

    public SqlFirewallValidationResult ValidatePreFlight(string sqlScript, DatabaseType databaseType) =>
        databaseType switch
        {
            DatabaseType.SqlServer => _tSqlValidator.Validate(sqlScript),
            DatabaseType.Postgres => _postgresValidator.Validate(sqlScript),
            _ => throw new ArgumentOutOfRangeException(nameof(databaseType), databaseType, "Unsupported database dialect for AST validation.")
        };
}
