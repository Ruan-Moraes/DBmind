using DbMind.Domain.Exceptions;
using DbMind.Domain.ValueObjects;

namespace DbMind.Domain.Security;

/// <summary>
/// Capability token representing a SQL script that has passed Pre-Flight AST validation.
/// ISafeSqlExecutor only accepts ValidatedSqlCommand, making it impossible to execute
/// raw unvalidated SQL strings against the target database.
/// </summary>
public sealed class ValidatedSqlCommand
{
    public string SqlScript { get; }
    public DatabaseType DatabaseType { get; }
    public SqlFirewallValidationResult ValidationResult { get; }

    private ValidatedSqlCommand(
        string sqlScript,
        DatabaseType databaseType,
        SqlFirewallValidationResult validationResult)
    {
        SqlScript = sqlScript;
        DatabaseType = databaseType;
        ValidationResult = validationResult;
    }

    public static ValidatedSqlCommand CreateFromApprovedValidation(
        string sqlScript,
        SqlFirewallValidationResult validationResult)
    {
        if (!validationResult.IsApproved)
        {
            throw new SqlFirewallBlockedException(validationResult.Violations);
        }

        return new ValidatedSqlCommand(sqlScript, validationResult.DatabaseType, validationResult);
    }
}
