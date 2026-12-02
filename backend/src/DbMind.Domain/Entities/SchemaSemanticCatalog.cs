namespace DbMind.Domain.Entities;

public sealed record SuggestedColumnQuery(
    string Title,
    string SqlScript);

public sealed record ColumnSemanticInsight(
    string ColumnName,
    string DataType,
    string WhyItExists,
    IReadOnlyList<SuggestedColumnQuery> SuggestedQueries);

public sealed record TableSemanticInsight(
    string SchemaName,
    string TableName,
    string FullName,
    string RelationshipsSummary,
    string ArchitectureSummary,
    string ProbablePurpose,
    IReadOnlyList<ColumnSemanticInsight> Columns);

public sealed class DatabaseSemanticCatalog
{
    public Guid ConnectionId { get; init; }
    public DateTimeOffset UpdatedAt { get; init; }
    public int BatchCountProcessed { get; init; }
    public IReadOnlyList<TableSemanticInsight> Tables { get; init; } = [];
}
