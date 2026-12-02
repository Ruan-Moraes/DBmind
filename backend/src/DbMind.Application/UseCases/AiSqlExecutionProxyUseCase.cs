using System.Text.RegularExpressions;
using DbMind.Application.Ports;
using DbMind.Domain.Security;
using DbMind.Domain.ValueObjects;

namespace DbMind.Application.UseCases;

public sealed record GenerateAiSqlRequestDto(
    Guid ConnectionId,
    string UserPrompt);

public sealed record GenerateAiSqlResponseDto(
    Guid ConnectionId,
    DatabaseType DatabaseType,
    int SchemaTableCount,
    string GeneratedSql,
    SqlFirewallValidationResult FirewallValidation);

public sealed record ExecuteValidatedSqlRequestDto(
    Guid ConnectionId,
    string SqlScript);

public sealed record AiSqlExecutionRequestDto(
    Guid ConnectionId,
    string UserPrompt,
    bool ExecuteQuery = true);

public sealed record AiSqlExecutionResponseDto(
    Guid ConnectionId,
    string GeneratedSql,
    SqlFirewallValidationResult FirewallValidation,
    int RowsAffected,
    double ExecutionTimeMs,
    IReadOnlyList<string> Columns,
    IReadOnlyList<IDictionary<string, object?>> Data);

/// <summary>
/// Orchestrates the Zero-Trust AI SQL generation, Pre-Flight AST validation, and Dapper execution pipeline:
/// 1. Extracts Schema-Only metadata (no rows, no credentials).
/// 2. Scrubs any potential credential pattern from the DDL prompt.
/// 3. Invokes the configured AI provider (Codex / Google Gemini via Subscription or API Key).
/// 4. Runs Pre-Flight AST validation in application memory (before opening any DB transaction).
/// 5. Executes via Dapper/ADO.NET only if the AST issues a ValidatedSqlCommand token.
/// </summary>
public sealed partial class AiSqlExecutionProxyUseCase
{
    private readonly IConnectionRepository _connectionRepository;
    private readonly ISchemaExtractor _schemaExtractor;
    private readonly IAiSqlGenerator _aiSqlGenerator;
    private readonly ISqlFirewallValidator _sqlFirewallValidator;
    private readonly ISafeSqlExecutor _safeSqlExecutor;

    public AiSqlExecutionProxyUseCase(
        IConnectionRepository connectionRepository,
        ISchemaExtractor schemaExtractor,
        IAiSqlGenerator aiSqlGenerator,
        ISqlFirewallValidator sqlFirewallValidator,
        ISafeSqlExecutor safeSqlExecutor)
    {
        _connectionRepository = connectionRepository;
        _schemaExtractor = schemaExtractor;
        _aiSqlGenerator = aiSqlGenerator;
        _sqlFirewallValidator = sqlFirewallValidator;
        _safeSqlExecutor = safeSqlExecutor;
    }

    /// <summary>
    /// Extracts Schema-Only DDL from the target database, generates the SQL script via the configured AI provider,
    /// and pre-validates the generated script in the AST Firewall.
    /// </summary>
    public async Task<GenerateAiSqlResponseDto> GenerateSqlFromSchemaAsync(
        GenerateAiSqlRequestDto request,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(request.UserPrompt);

        DatabaseSchemaContext schemaContext = await _schemaExtractor.ExtractSchemaOnlyAsync(
            request.ConnectionId,
            cancellationToken);

        EnsureZeroCredentialLeakage(schemaContext.ToSanitizedDdlPrompt());

        string generatedSql = await _aiSqlGenerator.GenerateSqlFromSchemaAsync(
            schemaContext,
            request.UserPrompt,
            cancellationToken);

        SqlFirewallValidationResult validationResult = _sqlFirewallValidator.ValidatePreFlight(
            generatedSql,
            schemaContext.DatabaseType);

        return new GenerateAiSqlResponseDto(
            request.ConnectionId,
            schemaContext.DatabaseType,
            schemaContext.Tables.Count,
            generatedSql,
            validationResult);
    }

    /// <summary>
    /// Validates the exact SQL script provided by the user/editor in the Pre-Flight AST Firewall
    /// and, only if approved, executes it against the target database via Dapper/ADO.NET.
    /// </summary>
    public async Task<AiSqlExecutionResponseDto> ExecuteSqlThroughFirewallAsync(
        ExecuteValidatedSqlRequestDto request,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(request.SqlScript);

        var connection = await _connectionRepository.GetByIdAsync(request.ConnectionId, cancellationToken)
            ?? throw new KeyNotFoundException($"Conexão de banco de dados '{request.ConnectionId}' não encontrada.");

        // Pre-Flight AST Validation on the EXACT SQL script (zero database contact if blocked)
        SqlFirewallValidationResult validationResult = _sqlFirewallValidator.ValidatePreFlight(
            request.SqlScript,
            connection.DatabaseType);

        // Throws SqlFirewallBlockedException (HTTP 403 ProblemDetails) if any physical table is targeted by destructive DDL/DML
        var validatedCommand = ValidatedSqlCommand.CreateFromApprovedValidation(request.SqlScript, validationResult);

        SafeQueryExecutionResult executionResult = await _safeSqlExecutor.ExecuteValidatedQueryAsync(
            request.ConnectionId,
            validatedCommand,
            cancellationToken);

        return new AiSqlExecutionResponseDto(
            request.ConnectionId,
            request.SqlScript,
            validationResult,
            executionResult.RowsAffected,
            executionResult.ExecutionTimeMs,
            executionResult.Columns,
            executionResult.Data);
    }

    public async Task<AiSqlExecutionResponseDto> ExecuteAsync(
        AiSqlExecutionRequestDto request,
        CancellationToken cancellationToken = default)
    {
        var generated = await GenerateSqlFromSchemaAsync(
            new GenerateAiSqlRequestDto(request.ConnectionId, request.UserPrompt),
            cancellationToken);

        var validatedCommand = ValidatedSqlCommand.CreateFromApprovedValidation(
            generated.GeneratedSql,
            generated.FirewallValidation);

        if (!request.ExecuteQuery)
        {
            return new AiSqlExecutionResponseDto(
                request.ConnectionId,
                generated.GeneratedSql,
                generated.FirewallValidation,
                RowsAffected: 0,
                ExecutionTimeMs: 0,
                Columns: [],
                Data: []);
        }

        SafeQueryExecutionResult executionResult = await _safeSqlExecutor.ExecuteValidatedQueryAsync(
            request.ConnectionId,
            validatedCommand,
            cancellationToken);

        return new AiSqlExecutionResponseDto(
            request.ConnectionId,
            generated.GeneratedSql,
            generated.FirewallValidation,
            executionResult.RowsAffected,
            executionResult.ExecutionTimeMs,
            executionResult.Columns,
            executionResult.Data);
    }

    public static void EnsureZeroCredentialLeakage(string promptPayload)
    {
        if (CredentialLeakPattern().IsMatch(promptPayload))
        {
            throw new InvalidOperationException(
                "Security Guardrail Alert: Potential connection string or credential pattern detected in outbound AI context.");
        }
    }

    [GeneratedRegex(@"(?i)(Password\s*=|Pwd\s*=|User\s+ID\s*=|Data\s+Source\s*=|Server\s*=|jdbc:|postgres://|sqlserver://)", RegexOptions.CultureInvariant)]
    private static partial Regex CredentialLeakPattern();
}
