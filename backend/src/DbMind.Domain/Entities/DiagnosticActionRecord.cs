namespace DbMind.Domain.Entities;

public sealed record DiagnosticInspectionResult(
    DateTimeOffset ExecutedAt,
    double ExecutionTimeMs,
    int RowsReturned,
    IReadOnlyList<string> Columns,
    IReadOnlyList<IDictionary<string, object?>> SampleRows);

public sealed class DiagnosticActionRecord
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ConnectionId { get; init; }
    public string RuleKey { get; init; } = string.Empty;
    public string Category { get; init; } = "PERFORMANCE"; // PERFORMANCE | SECURITY | INDEXING
    public string Severity { get; init; } = "MEDIUM";      // HIGH | MEDIUM | LOW
    public string Title { get; init; } = string.Empty;
    public string TargetObject { get; init; } = string.Empty;
    public string Explanation { get; init; } = string.Empty;
    public string PendingActionExplanation { get; init; } = string.Empty;
    public string ExpectedGain { get; init; } = string.Empty;
    public string AnalysisSql { get; set; } = string.Empty;
    public string AiInspectionPrompt { get; set; } = string.Empty;
    public string RecommendedSql { get; set; } = string.Empty;

    // Lifecycle Status: PENDING | INSPECTED | APPLIED
    public string Status { get; set; } = "PENDING";

    // AI Evaluation after running AnalysisSql: PENDING | RECOMMENDED | OPTIONAL | NOT_NEEDED
    public string AiVerdict { get; set; } = "PENDING";
    public string? AiEvaluationSummary { get; set; }

    public string? LastInspectionSqlExecuted { get; set; }
    public DiagnosticInspectionResult? LastInspectionResult { get; set; }

    public string? AppliedSqlScript { get; set; }
    public string? ImplementationNotes { get; set; }
    public double? AppliedExecutionTimeMs { get; set; }

    public bool IsNewlyDiscovered { get; set; }
    public DateTimeOffset CreatedAt { get; init; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? InspectedAt { get; set; }
    public DateTimeOffset? AppliedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
