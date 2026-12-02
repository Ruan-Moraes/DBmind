using System.Text;

namespace DbMind.Domain.ValueObjects;

public sealed record ColumnSchemaMetadata(
    string ColumnName,
    string DataType,
    bool IsNullable,
    bool IsPrimaryKey,
    string? ForeignKeyTarget);

public sealed record IndexSchemaMetadata(
    string IndexName,
    bool IsUnique,
    IReadOnlyList<string> Columns);

public sealed record TableSchemaMetadata(
    string SchemaName,
    string TableName,
    IReadOnlyList<ColumnSchemaMetadata> Columns,
    IReadOnlyList<IndexSchemaMetadata> Indexes);

/// <summary>
/// Immutable Schema-Only representation extracted from system catalogs.
/// Contains zero rows of business data and zero connection credentials.
/// </summary>
public sealed class DatabaseSchemaContext
{
    public DatabaseType DatabaseType { get; }
    public IReadOnlyList<TableSchemaMetadata> Tables { get; }

    public DatabaseSchemaContext(DatabaseType databaseType, IReadOnlyList<TableSchemaMetadata> tables)
    {
        DatabaseType = databaseType;
        Tables = tables ?? [];
    }

    /// <summary>
    /// Renders a deterministic, token-efficient DDL representation suitable for LLM context injection.
    /// </summary>
    public string ToSanitizedDdlPrompt()
    {
        var sb = new StringBuilder();
        sb.AppendLine($"-- DIALECT: {DatabaseType.ToString().ToUpperInvariant()}");
        sb.AppendLine("-- SECURITY POLICY: Physical tables are strictly READ-ONLY.");
        sb.AppendLine("-- TEMPORARY TABLES: You may create, manipulate, and DROP session-scoped temporary tables (#temp in SQLServer, TEMP TABLE in Postgres).");
        sb.AppendLine();

        if (Tables.Count == 0)
        {
            sb.AppendLine("-- WARNING: This database currently has 0 user tables in its schemas (the database is empty).");
            sb.AppendLine("-- If the user asks about tables, you may query system catalogs (information_schema.tables / sys.tables) or create a session temporary table.");
            return sb.ToString();
        }

        foreach (var table in Tables)
        {
            string safeSchema = SanitizeIdentifier(table.SchemaName);
            string safeTable = SanitizeIdentifier(table.TableName);

            string fullTableName = DatabaseType == DatabaseType.SqlServer
                ? $"[{safeSchema}].[{safeTable}]"
                : $"\"{safeSchema}\".\"{safeTable}\"";

            sb.AppendLine($"CREATE TABLE {fullTableName} (");

            for (int i = 0; i < table.Columns.Count; i++)
            {
                var col = table.Columns[i];
                string safeColName = SanitizeIdentifier(col.ColumnName);
                string safeDataType = SanitizeIdentifier(col.DataType);
                var nullability = col.IsNullable ? "NULL" : "NOT NULL";
                var pk = col.IsPrimaryKey ? " PRIMARY KEY" : string.Empty;
                var fk = !string.IsNullOrWhiteSpace(col.ForeignKeyTarget)
                    ? $" REFERENCES {SanitizeIdentifier(col.ForeignKeyTarget)}"
                    : string.Empty;
                var comma = i < table.Columns.Count - 1 ? "," : string.Empty;

                sb.AppendLine($"    {safeColName} {safeDataType} {nullability}{pk}{fk}{comma}");
            }

            sb.AppendLine(");");

            foreach (var index in table.Indexes)
            {
                var unique = index.IsUnique ? "UNIQUE " : string.Empty;
                string safeIndexName = SanitizeIdentifier(index.IndexName);
                var safeIndexCols = index.Columns.Select(SanitizeIdentifier);
                sb.AppendLine($"-- {unique}INDEX {safeIndexName} ON {fullTableName} ({string.Join(", ", safeIndexCols)})");
            }

            sb.AppendLine();
        }

        return sb.ToString();
    }

    /// <summary>
    /// Neutralizes Indirect Prompt Injection attempts embedded in catalog metadata (newlines, SQL comments, or control chars).
    /// </summary>
    public static string SanitizeIdentifier(string rawIdentifier)
    {
        if (string.IsNullOrWhiteSpace(rawIdentifier))
        {
            return string.Empty;
        }

        string cleaned = rawIdentifier
            .Replace("\r", " ", StringComparison.Ordinal)
            .Replace("\n", " ", StringComparison.Ordinal)
            .Replace("--", "", StringComparison.Ordinal)
            .Replace("/*", "", StringComparison.Ordinal)
            .Replace("*/", "", StringComparison.Ordinal)
            .Replace(";", "", StringComparison.Ordinal);

        return cleaned.Trim();
    }
}
