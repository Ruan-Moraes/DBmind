using DbMind.Domain.Security;
using DbMind.Domain.ValueObjects;
using Microsoft.SqlServer.TransactSql.ScriptDom;

namespace DbMind.Infrastructure.Security.SqlFirewall;

public sealed class TSqlFirewallValidator
{
    public SqlFirewallValidationResult Validate(string sqlScript)
    {
        if (string.IsNullOrWhiteSpace(sqlScript))
        {
            return SqlFirewallValidationResult.Rejected(
                DatabaseType.SqlServer,
                [],
                [new SqlFirewallViolation("EMPTY_SQL_SCRIPT", "SQL script cannot be empty.", 1, 1)]);
        }

        var parser = new TSql170Parser(initialQuotedIdentifiers: true);
        using var reader = new StringReader(sqlScript);
        TSqlFragment fragment = parser.Parse(reader, out IList<ParseError> parseErrors);

        if (parseErrors is { Count: > 0 })
        {
            var syntaxViolations = parseErrors
                .Select(err => new SqlFirewallViolation(
                    "SQL_SYNTAX_ERROR",
                    $"T-SQL Syntax Error: {err.Message}",
                    err.Line,
                    err.Column))
                .ToList();

            return SqlFirewallValidationResult.Rejected(DatabaseType.SqlServer, [], syntaxViolations);
        }

        var visitor = new TSqlFirewallAstVisitor();
        fragment.Accept(visitor);

        if (visitor.Violations.Count > 0)
        {
            return SqlFirewallValidationResult.Rejected(
                DatabaseType.SqlServer,
                visitor.DetectedTempTables,
                visitor.Violations);
        }

        return SqlFirewallValidationResult.Approved(
            DatabaseType.SqlServer,
            visitor.DetectedTempTables);
    }
}
