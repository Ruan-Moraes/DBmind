using DbMind.Domain.Entities;
using DbMind.Domain.ValueObjects;

namespace DbMind.Application.Ports;

public sealed record SubscriptionSessionStatus(
    bool IsAuthenticated,
    string StatusMessage,
    string? CredentialSource);

public sealed record AiModelOptionDto(
    string Id,
    string DisplayName,
    string Description,
    int? RemainingQuotaPercent = null);

public sealed record ProviderQuotaStatusDto(
    AiProviderType Provider,
    int RemainingPercent,
    int UsedPercent,
    bool IsExhausted,
    string? PlanType,
    DateTimeOffset? ResetAt,
    string? StatusMessage,
    IReadOnlyDictionary<string, int>? ModelRemainingPercent = null);

public sealed record AiConnectivityTestResult(
    bool IsSuccess,
    double LatencyMs,
    string ProviderName,
    string AuthModeName,
    string ModelName,
    string Message);

public sealed record RefineVoiceResultDto(
    string RawTranscript,
    string RefinedPrompt,
    string ModelUsed);

public sealed record DiagnosticAiEvaluationInput(
    DatabaseSchemaContext SchemaContext,
    string Category,
    string Title,
    string TargetObject,
    string PendingActionExplanation,
    string AnalysisSql,
    string AiInspectionPrompt,
    string ProposedRemediationSql,
    SafeQueryExecutionResult InspectionQueryResult);

public sealed record DiagnosticAiEvaluationResult(
    string Verdict, // RECOMMENDED | OPTIONAL | NOT_NEEDED
    string EvaluationSummary,
    string RefinedRemediationSql,
    string ModelUsed);

/// <summary>
/// Port for blind SQL generation, diagnostic inspection evaluation, and AI provider authentication verification.
/// Architectural Guardrail: GenerateSqlFromSchemaAsync accepts ONLY the sanitized
/// DatabaseSchemaContext and user prompt. It never receives a connectionId or ConnectionString.
/// </summary>
public interface IAiSqlGenerator
{
    Task<string> GenerateSqlFromSchemaAsync(
        DatabaseSchemaContext schemaContext,
        string userPrompt,
        CancellationToken cancellationToken = default);

    Task<RefineVoiceResultDto> RefineVoiceTranscriptAsync(
        string rawTranscript,
        string? locale = null,
        CancellationToken cancellationToken = default);

    Task<DiagnosticAiEvaluationResult> EvaluateDiagnosticInspectionAsync(
        DiagnosticAiEvaluationInput input,
        CancellationToken cancellationToken = default) =>
        Task.FromResult(new DiagnosticAiEvaluationResult(
            "RECOMMENDED",
            "Inspeção técnica validada com base nos metadados do esquema.",
            input.ProposedRemediationSql,
            "heuristic-analyzer"));

    SubscriptionSessionStatus CheckSubscriptionStatus(AiProviderType provider);

    Task<ProviderQuotaStatusDto> GetProviderQuotaAsync(
        AiProviderType provider,
        CancellationToken cancellationToken = default) =>
        Task.FromResult(new ProviderQuotaStatusDto(
            Provider: provider,
            RemainingPercent: 100,
            UsedPercent: 0,
            IsExhausted: false,
            PlanType: null,
            ResetAt: null,
            StatusMessage: null));

    IReadOnlyList<AiModelOptionDto> GetAvailableModels(AiProviderType provider);

    Task<SubscriptionSessionStatus> InitiateSubscriptionLoginAsync(
        AiProviderType provider,
        CancellationToken cancellationToken = default);

    Task<AiConnectivityTestResult> TestConnectivityAsync(
        AiProviderConfiguration configurationToTest,
        CancellationToken cancellationToken = default);
}
