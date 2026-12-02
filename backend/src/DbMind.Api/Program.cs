using System.Text.Json.Serialization;
using DbMind.Api.ExceptionHandlers;
using DbMind.Application.Ports;
using DbMind.Application.UseCases;
using DbMind.Domain.Security;
using DbMind.Domain.ValueObjects;
using DbMind.Infrastructure;

var builder = WebApplication.CreateBuilder(args);

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
});

builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GlobalProblemDetailsExceptionHandler>();
builder.Services.AddOpenApi();

builder.Services.AddCors(options =>
{
    options.AddPolicy("AngularFrontend", policy =>
    {
        policy.WithOrigins("http://localhost:4200")
              .AllowAnyHeader()
              .AllowAnyMethod();
    });
});

builder.Services.AddDbMindInfrastructure(builder.Configuration);

var app = builder.Build();

app.UseExceptionHandler();
app.UseCors("AngularFrontend");

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

var api = app.MapGroup("/api/v1");

// 1. Connection Vault Endpoints (Zero-Trust Credential Isolation)
api.MapGet("/connections", async (
    ConnectionVaultUseCase vaultUseCase,
    CancellationToken ct) =>
{
    var list = await vaultUseCase.ListConnectionsAsync(ct);
    return Results.Ok(list);
});

api.MapPost("/connections/test", async (
    TestConnectionCommand request,
    ConnectionVaultUseCase vaultUseCase,
    CancellationToken ct) =>
{
    var testResult = await vaultUseCase.TestConnectionAsync(request, ct);
    return Results.Ok(testResult);
});

api.MapPost("/connections", async (
    RegisterConnectionCommand request,
    ConnectionVaultUseCase vaultUseCase,
    CancellationToken ct) =>
{
    var created = await vaultUseCase.RegisterConnectionAsync(request, ct);
    return Results.Created($"/api/v1/connections/{created.Id}", created);
});

api.MapDelete("/connections/{connectionId:guid}", async (
    Guid connectionId,
    ConnectionVaultUseCase vaultUseCase,
    CancellationToken ct) =>
{
    bool deleted = await vaultUseCase.DeleteConnectionAsync(connectionId, ct);
    return deleted ? Results.NoContent() : Results.NotFound();
});

// 2. AI Provider Configuration & Subscription / API Key Authentication Endpoints
api.MapGet("/ai-providers/config", async (
    AiProviderManagementUseCase aiUseCase,
    CancellationToken ct) =>
{
    var status = await aiUseCase.GetStatusAsync(ct);
    return Results.Ok(status);
});

api.MapPost("/ai-providers/config", async (
    SaveAiProviderConfigCommand request,
    AiProviderManagementUseCase aiUseCase,
    CancellationToken ct) =>
{
    var updated = await aiUseCase.SaveConfigurationAsync(request, ct);
    return Results.Ok(updated);
});

api.MapPost("/ai-providers/test", async (
    TestAiProviderCommand request,
    AiProviderManagementUseCase aiUseCase,
    CancellationToken ct) =>
{
    var result = await aiUseCase.TestConfigurationAsync(request, ct);
    return Results.Ok(result);
});

api.MapPost("/ai-providers/subscription-login", async (
    SubscriptionLoginRequest request,
    AiProviderManagementUseCase aiUseCase,
    CancellationToken ct) =>
{
    var status = await aiUseCase.InitiateSubscriptionLoginAsync(request.Provider, ct);
    return Results.Ok(status);
});

// 3. Schema-Only Metadata Extraction Endpoint
api.MapGet("/connections/{connectionId:guid}/schema", async (
    Guid connectionId,
    ISchemaExtractor schemaExtractor,
    CancellationToken ct) =>
{
    var schema = await schemaExtractor.ExtractSchemaOnlyAsync(connectionId, ct);
    var ddl = schema.ToSanitizedDdlPrompt();
    AiSqlExecutionProxyUseCase.EnsureZeroCredentialLeakage(ddl);

    return Results.Ok(new
    {
        ConnectionId = connectionId,
        DatabaseType = schema.DatabaseType,
        DdlContext = ddl,
        TableCount = schema.Tables.Count,
        Tables = schema.Tables
    });
});

api.MapGet("/connections/{connectionId:guid}/semantic-catalog", async (
    Guid connectionId,
    SemanticCatalogUseCase catalogUseCase,
    CancellationToken ct) =>
{
    var saved = await catalogUseCase.GetSavedCatalogAsync(connectionId, ct);
    return saved is not null ? Results.Ok(saved) : Results.NotFound();
});

api.MapPost("/connections/{connectionId:guid}/semantic-catalog/refresh", async (
    Guid connectionId,
    SemanticCatalogUseCase catalogUseCase,
    CancellationToken ct) =>
{
    var refreshed = await catalogUseCase.RefreshCatalogInBatchesAsync(connectionId, ct);
    return Results.Ok(refreshed);
});

// 3b. AI Diagnostics, Inspection, Remediation & Persistent Action History Endpoints
api.MapGet("/connections/{connectionId:guid}/diagnostics", async (
    Guid connectionId,
    DiagnosticActionsUseCase diagnosticUseCase,
    CancellationToken ct) =>
{
    var items = await diagnosticUseCase.ListSavedActionsAsync(connectionId, ct);
    return Results.Ok(items);
});

api.MapPost("/connections/{connectionId:guid}/diagnostics/analyze", async (
    Guid connectionId,
    AnalyzeDiagnosticsRequestDto? request,
    DiagnosticActionsUseCase diagnosticUseCase,
    CancellationToken ct) =>
{
    var result = await diagnosticUseCase.AnalyzeDatabaseAsync(
        connectionId,
        isReanalysis: request?.IsReanalysis ?? false,
        ct);
    return Results.Ok(result);
});

api.MapPost("/connections/{connectionId:guid}/diagnostics/inspect", async (
    Guid connectionId,
    RunDiagnosticInspectionRequestDto request,
    DiagnosticActionsUseCase diagnosticUseCase,
    CancellationToken ct) =>
{
    var updated = await diagnosticUseCase.RunInspectionAndEvaluateAsync(connectionId, request, ct);
    return Results.Ok(updated);
});

api.MapPost("/connections/{connectionId:guid}/diagnostics/implement", async (
    Guid connectionId,
    ImplementDiagnosticRemediationRequestDto request,
    DiagnosticActionsUseCase diagnosticUseCase,
    CancellationToken ct) =>
{
    var updated = await diagnosticUseCase.ImplementRemediationAsync(connectionId, request, ct);
    return Results.Ok(updated);
});

// 4. Pre-Flight AST SQL Firewall Validation & Safe Execution Endpoints
api.MapPost("/sql-firewall/validate", (
    SqlPreFlightRequest request,
    ISqlFirewallValidator firewallValidator) =>
{
    var result = firewallValidator.ValidatePreFlight(request.SqlScript, request.DatabaseType);
    return Results.Ok(result);
});

api.MapPost("/sql-firewall/execute", async (
    ExecuteValidatedSqlRequestDto request,
    AiSqlExecutionProxyUseCase proxyUseCase,
    CancellationToken ct) =>
{
    var response = await proxyUseCase.ExecuteSqlThroughFirewallAsync(request, ct);
    return Results.Ok(response);
});

// 5. AI SQL Generation (Schema-Only Context) & Voice Prompt Refinement
api.MapPost("/ai-query/refine-voice", async (
    RefineVoiceRequest request,
    IAiSqlGenerator aiGenerator,
    CancellationToken ct) =>
{
    var result = await aiGenerator.RefineVoiceTranscriptAsync(request.RawTranscript, request.Locale, ct);
    return Results.Ok(result);
});

api.MapPost("/ai-query/generate", async (
    GenerateAiSqlRequestDto request,
    AiSqlExecutionProxyUseCase proxyUseCase,
    CancellationToken ct) =>
{
    var response = await proxyUseCase.GenerateSqlFromSchemaAsync(request, ct);
    return Results.Ok(response);
});

api.MapPost("/ai-query/generate-and-execute", async (
    AiSqlExecutionRequestDto request,
    AiSqlExecutionProxyUseCase proxyUseCase,
    CancellationToken ct) =>
{
    var response = await proxyUseCase.ExecuteAsync(request, ct);
    return Results.Ok(response);
});

// 6. On-Demand Audit Endpoint
api.MapPost("/audits", (AuditTriggerRequest request) =>
{
    return Results.Accepted($"/api/v1/audits/{Guid.NewGuid()}", new
    {
        Status = "QUEUED",
        request.ConnectionId,
        request.DatabaseType
    });
});

app.Run();

public sealed record SubscriptionLoginRequest(AiProviderType Provider);
public sealed record SqlPreFlightRequest(string SqlScript, DatabaseType DatabaseType);
public sealed record AuditTriggerRequest(Guid ConnectionId, DatabaseType DatabaseType);
public sealed record RefineVoiceRequest(string RawTranscript, string? Locale);
