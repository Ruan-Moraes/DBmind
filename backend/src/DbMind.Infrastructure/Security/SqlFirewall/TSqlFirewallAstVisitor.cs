using DbMind.Domain.Security;
using Microsoft.SqlServer.TransactSql.ScriptDom;

namespace DbMind.Infrastructure.Security.SqlFirewall;

/// <summary>
/// Stateful AST Visitor for T-SQL (SQL Server) using Microsoft.SqlServer.TransactSql.ScriptDom.
/// Differentiates physical database objects from session-local temporary tables (#temp)
/// and table variables (@temp) purely in application memory without opening a DB connection.
/// </summary>
public sealed class TSqlFirewallAstVisitor : TSqlFragmentVisitor
{
    private readonly HashSet<string> _sessionTempTables = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _detectedTempTables = new(StringComparer.OrdinalIgnoreCase);
    private readonly List<SqlFirewallViolation> _violations = [];

    public IReadOnlyList<SqlFirewallViolation> Violations => _violations;
    public IReadOnlyList<string> DetectedTempTables => _detectedTempTables.ToList();

    public override void ExplicitVisit(CreateTableStatement node)
    {
        var tableName = node.SchemaObjectName;
        if (IsGlobalTempTable(tableName))
        {
            AddViolation(node, "GLOBAL_TEMP_TABLE_FORBIDDEN",
                $"Global temporary table '{FormatName(tableName)}' (##) is forbidden to prevent cross-session interference. Use session-local '#temp' instead.");
        }
        else if (IsLocalTempTable(tableName))
        {
            var normalized = NormalizeIdentifier(tableName);
            _sessionTempTables.Add(normalized);
            _detectedTempTables.Add(normalized);
        }
        else
        {
            AddViolation(node, "CREATE_PHYSICAL_TABLE_FORBIDDEN",
                $"Creation of physical table '{FormatName(tableName)}' is blocked by the SQL Firewall. Only local temporary tables (#temp) are allowed.");
        }

        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(DeclareTableVariableBody node)
    {
        if (node.VariableName?.Value is { Length: > 0 } varName)
        {
            _detectedTempTables.Add(varName);
        }

        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(SelectStatement node)
    {
        if (node.Into is not null)
        {
            if (IsGlobalTempTable(node.Into))
            {
                AddViolation(node, "GLOBAL_TEMP_TABLE_FORBIDDEN",
                    $"SELECT INTO global temporary table '{FormatName(node.Into)}' (##) is forbidden.");
            }
            else if (IsLocalTempTable(node.Into))
            {
                var normalized = NormalizeIdentifier(node.Into);
                _sessionTempTables.Add(normalized);
                _detectedTempTables.Add(normalized);
            }
            else
            {
                AddViolation(node, "SELECT_INTO_PHYSICAL_TABLE_FORBIDDEN",
                    $"SELECT INTO physical table '{FormatName(node.Into)}' is blocked by the SQL Firewall.");
            }
        }

        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(DropTableStatement node)
    {
        foreach (var schemaObject in node.Objects)
        {
            if (IsGlobalTempTable(schemaObject))
            {
                AddViolation(node, "DROP_GLOBAL_TEMP_TABLE_FORBIDDEN",
                    $"DROP TABLE on global temporary table '{FormatName(schemaObject)}' (##) is forbidden.");
                continue;
            }

            var normalized = NormalizeIdentifier(schemaObject);
            bool isTemp = IsLocalTempTable(schemaObject) || _sessionTempTables.Contains(normalized);

            if (!isTemp)
            {
                AddViolation(node, "DROP_PHYSICAL_TABLE_FORBIDDEN",
                    $"Pre-Flight Block: Attempted DROP TABLE on physical table '{FormatName(schemaObject)}'. Only session-local temporary tables (#temp) may be dropped.");
            }
            else
            {
                _detectedTempTables.Add(normalized);
                _sessionTempTables.Remove(normalized);
            }
        }

        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(TruncateTableStatement node)
    {
        if (!IsLocalTempTable(node.TableName))
        {
            AddViolation(node, "TRUNCATE_PHYSICAL_TABLE_FORBIDDEN",
                $"Pre-Flight Block: TRUNCATE TABLE on physical table '{FormatName(node.TableName)}' is strictly forbidden.");
        }
        else
        {
            _detectedTempTables.Add(NormalizeIdentifier(node.TableName));
        }

        base.ExplicitVisit(node);
    }

    public override void Visit(AlterTableStatement node)
    {
        if (!IsLocalTempTable(node.SchemaObjectName))
        {
            AddViolation(node, "ALTER_PHYSICAL_TABLE_FORBIDDEN",
                $"Pre-Flight Block: ALTER TABLE on physical table '{FormatName(node.SchemaObjectName)}' is strictly forbidden.");
        }
        else
        {
            _detectedTempTables.Add(NormalizeIdentifier(node.SchemaObjectName));
        }

        base.Visit(node);
    }

    public override void ExplicitVisit(DeleteSpecification node)
    {
        ValidateDmlTarget(node, node.Target, "DELETE");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(UpdateSpecification node)
    {
        ValidateDmlTarget(node, node.Target, "UPDATE");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(InsertSpecification node)
    {
        ValidateDmlTarget(node, node.Target, "INSERT");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(MergeSpecification node)
    {
        ValidateDmlTarget(node, node.Target, "MERGE");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(DropDatabaseStatement node)
    {
        AddViolation(node, "DROP_DATABASE_FORBIDDEN", "Pre-Flight Block: DROP DATABASE is strictly forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(DropSchemaStatement node)
    {
        AddViolation(node, "DROP_SCHEMA_FORBIDDEN", "Pre-Flight Block: DROP SCHEMA is strictly forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(DropViewStatement node)
    {
        AddViolation(node, "DROP_VIEW_FORBIDDEN", "Pre-Flight Block: DROP VIEW is strictly forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(DropProcedureStatement node)
    {
        AddViolation(node, "DROP_PROCEDURE_FORBIDDEN", "Pre-Flight Block: DROP PROCEDURE is strictly forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(GrantStatement node)
    {
        AddViolation(node, "GRANT_FORBIDDEN", "Pre-Flight Block: GRANT permission statements are forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(RevokeStatement node)
    {
        AddViolation(node, "REVOKE_FORBIDDEN", "Pre-Flight Block: REVOKE permission statements are forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(ExecuteStatement node)
    {
        AddViolation(node, "EXECUTE_STATEMENT_FORBIDDEN",
            "Pre-Flight Block: Dynamic EXEC / stored procedure execution is forbidden for AI-generated scripts.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(BulkInsertStatement node)
    {
        AddViolation(node, "BULK_INSERT_FORBIDDEN",
            "Pre-Flight Block: BULK INSERT statements are strictly forbidden to prevent arbitrary server file reads and physical table mutation.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(WaitForStatement node)
    {
        AddViolation(node, "WAITFOR_STATEMENT_FORBIDDEN",
            "Pre-Flight Block: WAITFOR statements are forbidden to prevent time-based denial of service.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(OpenRowsetTableReference node)
    {
        AddViolation(node, "AD_HOC_REMOTE_QUERY_FORBIDDEN",
            "Pre-Flight Block: OPENROWSET ad-hoc queries are strictly forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(OpenQueryTableReference node)
    {
        AddViolation(node, "AD_HOC_REMOTE_QUERY_FORBIDDEN",
            "Pre-Flight Block: OPENQUERY linked-server queries are strictly forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(AdHocTableReference node)
    {
        AddViolation(node, "AD_HOC_REMOTE_QUERY_FORBIDDEN",
            "Pre-Flight Block: OPENDATASOURCE ad-hoc remote connections are strictly forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(ShutdownStatement node)
    {
        AddViolation(node, "ADMINISTRATIVE_COMMAND_FORBIDDEN",
            "Pre-Flight Block: SHUTDOWN command is strictly forbidden.");
        base.ExplicitVisit(node);
    }

    public override void Visit(BackupStatement node)
    {
        AddViolation(node, "ADMINISTRATIVE_COMMAND_FORBIDDEN",
            "Pre-Flight Block: BACKUP statements are strictly forbidden.");
        base.Visit(node);
    }

    public override void Visit(RestoreStatement node)
    {
        AddViolation(node, "ADMINISTRATIVE_COMMAND_FORBIDDEN",
            "Pre-Flight Block: RESTORE statements are strictly forbidden.");
        base.Visit(node);
    }

    public override void ExplicitVisit(DbccStatement node)
    {
        AddViolation(node, "ADMINISTRATIVE_COMMAND_FORBIDDEN",
            "Pre-Flight Block: DBCC administrative statements are strictly forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(KillStatement node)
    {
        AddViolation(node, "ADMINISTRATIVE_COMMAND_FORBIDDEN",
            "Pre-Flight Block: KILL session statements are strictly forbidden.");
        base.ExplicitVisit(node);
    }

    public override void ExplicitVisit(ReconfigureStatement node)
    {
        AddViolation(node, "ADMINISTRATIVE_COMMAND_FORBIDDEN",
            "Pre-Flight Block: RECONFIGURE statements are strictly forbidden.");
        base.ExplicitVisit(node);
    }

    private void ValidateDmlTarget(TSqlFragment statementNode, TableReference? target, string commandName)
    {
        if (target is NamedTableReference namedTable)
        {
            if (IsGlobalTempTable(namedTable.SchemaObject))
            {
                AddViolation(statementNode, $"{commandName}_GLOBAL_TEMP_TABLE_FORBIDDEN",
                    $"Pre-Flight Block: {commandName} on global temporary table '{FormatName(namedTable.SchemaObject)}' is forbidden.");
                return;
            }

            if (!IsLocalTempTable(namedTable.SchemaObject))
            {
                AddViolation(statementNode, $"{commandName}_PHYSICAL_TABLE_FORBIDDEN",
                    $"Pre-Flight Block: {commandName} on physical table '{FormatName(namedTable.SchemaObject)}' is forbidden. Only #temp tables may be modified.");
            }
            else
            {
                _detectedTempTables.Add(NormalizeIdentifier(namedTable.SchemaObject));
            }
        }
        else if (target is VariableTableReference variableTable)
        {
            if (variableTable.Variable?.Name is { Length: > 0 } varName)
            {
                _detectedTempTables.Add(varName);
            }
        }
        else
        {
            AddViolation(statementNode, $"{commandName}_TARGET_UNVERIFIED",
                $"Pre-Flight Block: {commandName} target could not be verified as a session-local temporary table.");
        }
    }

    private static bool IsLocalTempTable(SchemaObjectName? name)
    {
        if (name?.BaseIdentifier?.Value is not { Length: > 1 } identifier)
        {
            return false;
        }

        return identifier.StartsWith('#') && !identifier.StartsWith("##", StringComparison.Ordinal);
    }

    private static bool IsGlobalTempTable(SchemaObjectName? name)
    {
        if (name?.BaseIdentifier?.Value is not { Length: > 2 } identifier)
        {
            return false;
        }

        return identifier.StartsWith("##", StringComparison.Ordinal);
    }

    private static string NormalizeIdentifier(SchemaObjectName name) =>
        name.BaseIdentifier.Value.Trim();

    private static string FormatName(SchemaObjectName? name) =>
        name is null ? "<unknown>" : string.Join('.', name.Identifiers.Select(i => i.Value));

    private void AddViolation(TSqlFragment node, string code, string message) =>
        _violations.Add(new SqlFirewallViolation(code, message, node.StartLine, node.StartColumn));
}
