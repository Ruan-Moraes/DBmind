using System.Text.RegularExpressions;
using DbMind.Domain.Security;
using DbMind.Domain.ValueObjects;
using SqlParser;
using SqlParser.Ast;
using SqlParser.Dialects;

namespace DbMind.Infrastructure.Security.SqlFirewall;

/// <summary>
/// Stateful AST Validator for PostgreSQL using SqlParserCS (PostgreSqlDialect).
/// Tracks session temporary tables declared via CREATE [TEMP | TEMPORARY] TABLE or pg_temp.*
/// and blocks any destructive DDL/DML or dangerous server-side system functions before reaching the database.
/// </summary>
public sealed partial class PostgresFirewallValidator
{
    public SqlFirewallValidationResult Validate(string sqlScript)
    {
        if (string.IsNullOrWhiteSpace(sqlScript))
        {
            return SqlFirewallValidationResult.Rejected(
                DatabaseType.Postgres,
                [],
                [new SqlFirewallViolation("EMPTY_SQL_SCRIPT", "SQL script cannot be empty.", 1, 1)]);
        }

        Sequence<Statement>? statements;
        try
        {
            var parser = new Parser();
            statements = parser.ParseSql(sqlScript, new PostgreSqlDialect());
        }
        catch (ParserException ex)
        {
            Match rawForbiddenMatch = ForbiddenPostgresSystemFunctionRegex().Match(sqlScript);
            if (rawForbiddenMatch.Success)
            {
                string functionName = rawForbiddenMatch.Groups[1].Value;
                return SqlFirewallValidationResult.Rejected(
                    DatabaseType.Postgres,
                    [],
                    [new SqlFirewallViolation(
                        "DANGEROUS_SYSTEM_FUNCTION_FORBIDDEN",
                        $"Pre-Flight Block: Invocation of dangerous PostgreSQL system function '{functionName}' is strictly forbidden.",
                        (int)ex.Line,
                        (int)ex.Column)]);
            }

            return SqlFirewallValidationResult.Rejected(
                DatabaseType.Postgres,
                [],
                [new SqlFirewallViolation("SQL_SYNTAX_ERROR", $"PostgreSQL Syntax Error: {ex.Message}", (int)ex.Line, (int)ex.Column)]);
        }

        var sessionTempTables = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var detectedTempTables = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var violations = new List<SqlFirewallViolation>();

        int statementIndex = 0;
        foreach (var statement in statements)
        {
            statementIndex++;
            InspectStatement(statement, statementIndex, sessionTempTables, detectedTempTables, violations);
        }

        if (violations.Count > 0)
        {
            return SqlFirewallValidationResult.Rejected(
                DatabaseType.Postgres,
                detectedTempTables.ToList(),
                violations);
        }

        return SqlFirewallValidationResult.Approved(
            DatabaseType.Postgres,
            detectedTempTables.ToList());
    }

    private static void InspectStatement(
        Statement statement,
        int statementIndex,
        HashSet<string> sessionTempTables,
        HashSet<string> detectedTempTables,
        List<SqlFirewallViolation> violations)
    {
        switch (statement)
        {
            case Statement.CreateTable createTable:
            {
                var objectName = createTable.Element.Name;
                bool isTemp = createTable.Element.Temporary || IsPgTempSchema(objectName);
                string normalized = ExtractBaseTableName(objectName);

                if (isTemp)
                {
                    sessionTempTables.Add(normalized);
                    detectedTempTables.Add(normalized);
                }
                else
                {
                    violations.Add(new SqlFirewallViolation(
                        "CREATE_PHYSICAL_TABLE_FORBIDDEN",
                        $"Pre-Flight Block: Creation of physical table '{objectName}' is forbidden. Use CREATE TEMP TABLE instead.",
                        statementIndex,
                        1));
                }
                break;
            }

            case Statement.Drop drop:
            {
                if (drop.ObjectType != ObjectType.Table)
                {
                    violations.Add(new SqlFirewallViolation(
                        $"DROP_{drop.ObjectType.ToString().ToUpperInvariant()}_FORBIDDEN",
                        $"Pre-Flight Block: DROP {drop.ObjectType} is strictly forbidden.",
                        statementIndex,
                        1));
                    break;
                }

                foreach (var targetName in drop.Names)
                {
                    string normalized = ExtractBaseTableName(targetName);
                    bool isTemp = IsPgTempSchema(targetName) || sessionTempTables.Contains(normalized);

                    if (!isTemp)
                    {
                        violations.Add(new SqlFirewallViolation(
                            "DROP_PHYSICAL_TABLE_FORBIDDEN",
                            $"Pre-Flight Block: Attempted DROP TABLE on physical table '{targetName}'. Only session temporary tables (TEMP TABLE / pg_temp) may be dropped.",
                            statementIndex,
                            1));
                    }
                    else
                    {
                        detectedTempTables.Add(normalized);
                        sessionTempTables.Remove(normalized);
                    }
                }
                break;
            }

            case Statement.Truncate truncate:
            {
                var targetNames = ExtractTruncateTargets(truncate);
                ValidateDmlTableNames(
                    targetNames,
                    "TRUNCATE_PHYSICAL_TABLE_FORBIDDEN",
                    "TRUNCATE TABLE",
                    statementIndex,
                    sessionTempTables,
                    detectedTempTables,
                    violations);
                break;
            }

            case Statement.AlterTable alterTable:
            {
                string normalized = ExtractBaseTableName(alterTable.Name);
                bool isTemp = IsPgTempSchema(alterTable.Name) || sessionTempTables.Contains(normalized);

                if (!isTemp)
                {
                    violations.Add(new SqlFirewallViolation(
                        "ALTER_PHYSICAL_TABLE_FORBIDDEN",
                        $"Pre-Flight Block: ALTER TABLE on physical table '{alterTable.Name}' is strictly forbidden.",
                        statementIndex,
                        1));
                }
                break;
            }

            case Statement.Delete deleteStmt:
            {
                ValidateDmlTableNames(
                    ExtractDeleteTargetNames(deleteStmt),
                    "DELETE_PHYSICAL_TABLE_FORBIDDEN",
                    "DELETE",
                    statementIndex,
                    sessionTempTables,
                    detectedTempTables,
                    violations);
                break;
            }

            case Statement.Update updateStmt:
            {
                var targetName = ExtractTableFactorName(updateStmt.Table.Relation);
                ValidateDmlTableNames(
                    targetName is not null ? [targetName] : [],
                    "UPDATE_PHYSICAL_TABLE_FORBIDDEN",
                    "UPDATE",
                    statementIndex,
                    sessionTempTables,
                    detectedTempTables,
                    violations);
                break;
            }

            case Statement.Insert insertStmt:
            {
                ValidateDmlTableNames(
                    ExtractInsertTargetNames(insertStmt),
                    "INSERT_PHYSICAL_TABLE_FORBIDDEN",
                    "INSERT",
                    statementIndex,
                    sessionTempTables,
                    detectedTempTables,
                    violations);
                break;
            }

            case Statement.Grant:
            case Statement.Revoke:
            case Statement.Copy:
            case Statement.AlterIndex:
            case Statement.CreateView:
            case Statement.CreateIndex:
            case Statement.Execute:
            case Statement.SetVariable:
            case Statement.Kill:
            case Statement.Analyze:
            {
                violations.Add(new SqlFirewallViolation(
                    "ADMINISTRATIVE_STATEMENT_FORBIDDEN",
                    $"Pre-Flight Block: Statement type '{statement.GetType().Name}' is forbidden by the SQL Firewall.",
                    statementIndex,
                    1));
                break;
            }
        }

        string canonicalStatementSql = statement.ToSql();
        Match forbiddenFuncMatch = ForbiddenPostgresSystemFunctionRegex().Match(canonicalStatementSql);
        if (forbiddenFuncMatch.Success)
        {
            string functionName = forbiddenFuncMatch.Groups[1].Value;
            violations.Add(new SqlFirewallViolation(
                "DANGEROUS_SYSTEM_FUNCTION_FORBIDDEN",
                $"Pre-Flight Block: Invocation of dangerous PostgreSQL system function '{functionName}' is strictly forbidden.",
                statementIndex,
                1));
        }
    }

    private static void ValidateDmlTableNames(
        IReadOnlyList<ObjectName> targetNames,
        string violationCode,
        string commandName,
        int statementIndex,
        HashSet<string> sessionTempTables,
        HashSet<string> detectedTempTables,
        List<SqlFirewallViolation> violations)
    {
        if (targetNames.Count == 0)
        {
            violations.Add(new SqlFirewallViolation(
                $"{commandName}_TARGET_UNVERIFIED",
                $"Pre-Flight Block: {commandName} target could not be verified as a temporary table.",
                statementIndex,
                1));
            return;
        }

        foreach (var targetName in targetNames)
        {
            string normalized = ExtractBaseTableName(targetName);
            bool isTemp = IsPgTempSchema(targetName) || sessionTempTables.Contains(normalized);

            if (!isTemp)
            {
                violations.Add(new SqlFirewallViolation(
                    violationCode,
                    $"Pre-Flight Block: {commandName} on physical table '{targetName}' is forbidden. Only TEMP tables may be modified.",
                    statementIndex,
                    1));
            }
            else
            {
                detectedTempTables.Add(normalized);
            }
        }
    }

    private static IReadOnlyList<ObjectName> ExtractTruncateTargets(Statement.Truncate truncate)
    {
        return truncate.Name is { } tableName ? [tableName] : [];
    }

    private static IReadOnlyList<ObjectName> ExtractInsertTargetNames(Statement.Insert insertStmt)
    {
        return insertStmt.InsertOperation.Name is { } tableName ? [tableName] : [];
    }

    private static IReadOnlyList<ObjectName> ExtractDeleteTargetNames(Statement.Delete deleteStmt)
    {
        var results = new List<ObjectName>();
        var fromTables = deleteStmt.DeleteOperation.From switch
        {
            FromTable.WithFromKeyword withFrom => withFrom.From,
            FromTable.WithoutKeyword withoutKeyword => withoutKeyword.From,
            _ => null
        };

        if (fromTables is not null)
        {
            foreach (var tableWithJoins in fromTables)
            {
                var name = ExtractTableFactorName(tableWithJoins.Relation);
                if (name is not null)
                {
                    results.Add(name);
                }
            }
        }

        return results;
    }

    private static ObjectName? ExtractTableFactorName(TableFactor? factor) =>
        factor is TableFactor.Table table ? table.Name : null;

    private static bool IsPgTempSchema(ObjectName name) =>
        name.Values.Count >= 2 &&
        name.Values[0].Value.StartsWith("pg_temp", StringComparison.OrdinalIgnoreCase);

    private static string ExtractBaseTableName(ObjectName name) =>
        name.Values.Count > 0 ? name.Values[^1].Value.Trim('"') : string.Empty;

    [GeneratedRegex(
        @"(?i)\b(pg_read_file|pg_read_binary_file|pg_stat_file|pg_ls_dir|pg_ls_logdir|pg_ls_waldir|pg_ls_tmpdir|pg_ls_archive_statusdir|pg_execute_server_program|lo_import|lo_export|lo_unlink|lo_from_bytea|lo_put|dblink|dblink_exec|dblink_connect|dblink_send_query|pg_sleep|pg_sleep_for|pg_sleep_until|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|pg_rotate_logfile|set_config)\s*\(",
        RegexOptions.CultureInvariant)]
    private static partial Regex ForbiddenPostgresSystemFunctionRegex();
}
