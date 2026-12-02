using System.Data.Common;
using Dapper;
using DbMind.Application.Ports;
using DbMind.Domain.ValueObjects;
using Microsoft.Data.SqlClient;
using Npgsql;

namespace DbMind.Infrastructure.Persistence.TargetDb;

/// <summary>
/// Extracts strictly structural metadata (Schema-Only: tables, columns, data types, PKs, FKs, indexes)
/// using Dapper against system catalogs.
/// Never queries business table rows and never exposes the decrypted connection string outside its method scope.
/// </summary>
public sealed class DapperSchemaExtractor : ISchemaExtractor
{
    private readonly IConnectionRepository _connectionRepository;
    private readonly ICredentialProtector _credentialProtector;

    public DapperSchemaExtractor(
        IConnectionRepository connectionRepository,
        ICredentialProtector credentialProtector)
    {
        _connectionRepository = connectionRepository;
        _credentialProtector = credentialProtector;
    }

    public async Task<DatabaseSchemaContext> ExtractSchemaOnlyAsync(
        Guid connectionId,
        CancellationToken cancellationToken = default)
    {
        var connectionEntity = await _connectionRepository.GetByIdAsync(connectionId, cancellationToken)
            ?? throw new KeyNotFoundException($"Database connection '{connectionId}' was not found.");

        // Decrypted strictly inside local method scope; never logged or returned
        string plainConnectionString = _credentialProtector.Decrypt(connectionEntity.EncryptedConnectionString);

        await using DbConnection dbConnection = connectionEntity.DatabaseType switch
        {
            DatabaseType.SqlServer => new SqlConnection(plainConnectionString),
            DatabaseType.Postgres => new NpgsqlConnection(plainConnectionString),
            _ => throw new ArgumentOutOfRangeException(nameof(connectionEntity.DatabaseType))
        };

        await dbConnection.OpenAsync(cancellationToken);

        var columnsRaw = await FetchColumnsMetadataAsync(dbConnection, connectionEntity.DatabaseType, cancellationToken);
        var indexesRaw = await FetchIndexesMetadataAsync(dbConnection, connectionEntity.DatabaseType, cancellationToken);

        var tables = columnsRaw
            .GroupBy(c => (c.SchemaName, c.TableName))
            .Select(tableGroup =>
            {
                var tableColumns = tableGroup
                    .Select(c => new ColumnSchemaMetadata(
                        c.ColumnName,
                        c.DataType,
                        c.IsNullable,
                        c.IsPrimaryKey,
                        c.ForeignKeyTarget))
                    .ToList();

                var tableIndexes = indexesRaw
                    .Where(idx =>
                        string.Equals(idx.SchemaName, tableGroup.Key.SchemaName, StringComparison.OrdinalIgnoreCase) &&
                        string.Equals(idx.TableName, tableGroup.Key.TableName, StringComparison.OrdinalIgnoreCase))
                    .GroupBy(idx => (idx.IndexName, idx.IsUnique))
                    .Select(idxGroup => new IndexSchemaMetadata(
                        idxGroup.Key.IndexName,
                        idxGroup.Key.IsUnique,
                        idxGroup.Select(x => x.ColumnName).ToList()))
                    .ToList();

                return new TableSchemaMetadata(
                    tableGroup.Key.SchemaName,
                    tableGroup.Key.TableName,
                    tableColumns,
                    tableIndexes);
            })
            .ToList();

        return new DatabaseSchemaContext(connectionEntity.DatabaseType, tables);
    }

    private static async Task<IReadOnlyList<CatalogColumnRow>> FetchColumnsMetadataAsync(
        DbConnection connection,
        DatabaseType databaseType,
        CancellationToken cancellationToken)
    {
        string sql = databaseType == DatabaseType.SqlServer
            ? SqlServerColumnsCatalogQuery
            : PostgresColumnsCatalogQuery;

        var rows = await connection.QueryAsync<CatalogColumnRow>(
            new CommandDefinition(sql, commandTimeout: 15, cancellationToken: cancellationToken));

        return rows.ToList();
    }

    private static async Task<IReadOnlyList<CatalogIndexRow>> FetchIndexesMetadataAsync(
        DbConnection connection,
        DatabaseType databaseType,
        CancellationToken cancellationToken)
    {
        string sql = databaseType == DatabaseType.SqlServer
            ? SqlServerIndexesCatalogQuery
            : PostgresIndexesCatalogQuery;

        var rows = await connection.QueryAsync<CatalogIndexRow>(
            new CommandDefinition(sql, commandTimeout: 15, cancellationToken: cancellationToken));

        return rows.ToList();
    }

    private const string SqlServerColumnsCatalogQuery = """
        SELECT
            s.name AS SchemaName,
            t.name AS TableName,
            c.name AS ColumnName,
            tp.name AS DataType,
            c.is_nullable AS IsNullable,
            CAST(CASE WHEN pk.column_id IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS IsPrimaryKey,
            fk_target.TargetRef AS ForeignKeyTarget
        FROM sys.tables t
        INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
        INNER JOIN sys.columns c ON t.object_id = c.object_id
        INNER JOIN sys.types tp ON c.user_type_id = tp.user_type_id
        LEFT JOIN (
            SELECT ic.object_id, ic.column_id
            FROM sys.indexes i
            INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
            WHERE i.is_primary_key = 1
        ) pk ON t.object_id = pk.object_id AND c.column_id = pk.column_id
        OUTER APPLY (
            SELECT TOP 1 CONCAT('[', rs.name, '].[', rt.name, ']([', rc.name, '])') AS TargetRef
            FROM sys.foreign_key_columns fkc
            INNER JOIN sys.tables rt ON fkc.referenced_object_id = rt.object_id
            INNER JOIN sys.schemas rs ON rt.schema_id = rs.schema_id
            INNER JOIN sys.columns rc ON fkc.referenced_object_id = rc.object_id AND fkc.referenced_column_id = rc.column_id
            WHERE fkc.parent_object_id = t.object_id AND fkc.parent_column_id = c.column_id
        ) fk_target
        WHERE t.is_ms_shipped = 0
        ORDER BY s.name, t.name, c.column_id;
        """;

    private const string SqlServerIndexesCatalogQuery = """
        SELECT
            s.name AS SchemaName,
            t.name AS TableName,
            i.name AS IndexName,
            i.is_unique AS IsUnique,
            c.name AS ColumnName
        FROM sys.indexes i
        INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
        INNER JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
        INNER JOIN sys.tables t ON i.object_id = t.object_id
        INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
        WHERE t.is_ms_shipped = 0 AND i.name IS NOT NULL AND i.is_primary_key = 0
        ORDER BY s.name, t.name, i.name, ic.key_ordinal;
        """;

    private const string PostgresColumnsCatalogQuery = """
        SELECT
            ns.nspname AS SchemaName,
            cls.relname AS TableName,
            attr.attname AS ColumnName,
            pg_catalog.format_type(attr.atttypid, attr.atttypmod) AS DataType,
            NOT attr.attnotnull AS IsNullable,
            EXISTS (
                SELECT 1
                FROM pg_catalog.pg_constraint pk
                WHERE pk.conrelid = cls.oid
                  AND pk.contype = 'p'
                  AND attr.attnum = ANY(pk.conkey)
            ) AS IsPrimaryKey,
            (
                SELECT CONCAT('"', ref_ns.nspname, '"."', ref_cls.relname, '"("', ref_attr.attname, '")')
                FROM pg_catalog.pg_constraint fk
                INNER JOIN pg_catalog.pg_class ref_cls ON ref_cls.oid = fk.confrelid
                INNER JOIN pg_catalog.pg_namespace ref_ns ON ref_ns.oid = ref_cls.relnamespace
                INNER JOIN pg_catalog.pg_attribute ref_attr
                    ON ref_attr.attrelid = fk.confrelid
                   AND ref_attr.attnum = fk.confkey[array_position(fk.conkey, attr.attnum)]
                WHERE fk.conrelid = cls.oid
                  AND fk.contype = 'f'
                  AND attr.attnum = ANY(fk.conkey)
                LIMIT 1
            ) AS ForeignKeyTarget
        FROM pg_catalog.pg_class cls
        INNER JOIN pg_catalog.pg_namespace ns ON ns.oid = cls.relnamespace
        INNER JOIN pg_catalog.pg_attribute attr ON attr.attrelid = cls.oid
        WHERE cls.relkind IN ('r', 'p', 'v', 'm')
          AND ns.nspname NOT IN ('pg_catalog', 'information_schema')
          AND ns.nspname NOT LIKE 'pg_toast%'
          AND attr.attnum > 0
          AND NOT attr.attisdropped
        ORDER BY ns.nspname, cls.relname, attr.attnum;
        """;

    private const string PostgresIndexesCatalogQuery = """
        SELECT
            ns.nspname AS SchemaName,
            t.relname AS TableName,
            i.relname AS IndexName,
            ix.indisunique AS IsUnique,
            a.attname AS ColumnName
        FROM pg_catalog.pg_class t
        INNER JOIN pg_catalog.pg_namespace ns ON t.relnamespace = ns.oid
        INNER JOIN pg_catalog.pg_index ix ON t.oid = ix.indrelid
        INNER JOIN pg_catalog.pg_class i ON i.oid = ix.indexrelid
        INNER JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey)
        WHERE t.relkind IN ('r', 'p', 'm')
          AND ns.nspname NOT IN ('pg_catalog', 'information_schema')
          AND ns.nspname NOT LIKE 'pg_toast%'
          AND NOT ix.indisprimary
        ORDER BY ns.nspname, t.relname, i.relname;
        """;

    private sealed class CatalogColumnRow
    {
        public string SchemaName { get; init; } = string.Empty;
        public string TableName { get; init; } = string.Empty;
        public string ColumnName { get; init; } = string.Empty;
        public string DataType { get; init; } = string.Empty;
        public bool IsNullable { get; init; }
        public bool IsPrimaryKey { get; init; }
        public string? ForeignKeyTarget { get; init; }
    }

    private sealed class CatalogIndexRow
    {
        public string SchemaName { get; init; } = string.Empty;
        public string TableName { get; init; } = string.Empty;
        public string IndexName { get; init; } = string.Empty;
        public bool IsUnique { get; init; }
        public string ColumnName { get; init; } = string.Empty;
    }
}
