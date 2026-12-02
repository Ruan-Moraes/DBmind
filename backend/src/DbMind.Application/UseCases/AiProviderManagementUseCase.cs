using DbMind.Application.Ports;
using DbMind.Domain.Entities;
using DbMind.Domain.ValueObjects;

namespace DbMind.Application.UseCases;

public sealed record SaveAiProviderConfigCommand(
    AiProviderType Provider,
    AiAuthMode AuthMode,
    string ModelName,
    string? ApiKey);

public sealed record TestAiProviderCommand(
    AiProviderType Provider,
    AiAuthMode AuthMode,
    string ModelName,
    string? ApiKey);

public sealed record AiProviderStatusResponseDto(
    AiProviderType ActiveProvider,
    AiAuthMode ActiveAuthMode,
    string ActiveModelName,
    bool HasSavedApiKey,
    string? MaskedApiKey,
    SubscriptionSessionStatus CodexSubscription,
    SubscriptionSessionStatus GoogleSubscription,
    IReadOnlyList<AiModelOptionDto> CodexModels,
    IReadOnlyList<AiModelOptionDto> GoogleModels,
    ProviderQuotaStatusDto? CodexQuota = null,
    ProviderQuotaStatusDto? GoogleQuota = null);

public sealed class AiProviderManagementUseCase
{
    private readonly IAiProviderRepository _repository;
    private readonly ICredentialProtector _protector;
    private readonly IAiSqlGenerator _aiGenerator;

    public AiProviderManagementUseCase(
        IAiProviderRepository repository,
        ICredentialProtector protector,
        IAiSqlGenerator aiGenerator)
    {
        _repository = repository;
        _protector = protector;
        _aiGenerator = aiGenerator;
    }

    public async Task<AiProviderStatusResponseDto> GetStatusAsync(CancellationToken cancellationToken = default)
    {
        var saved = await _repository.GetActiveConfigurationAsync(cancellationToken);
        var codexStatus = _aiGenerator.CheckSubscriptionStatus(AiProviderType.OpenAiCodex);
        var googleStatus = _aiGenerator.CheckSubscriptionStatus(AiProviderType.GoogleGemini);
        var codexQuota = await _aiGenerator.GetProviderQuotaAsync(AiProviderType.OpenAiCodex, cancellationToken);
        var googleQuota = await _aiGenerator.GetProviderQuotaAsync(AiProviderType.GoogleGemini, cancellationToken);

        var codexModels = EnrichModelsWithQuota(
            _aiGenerator.GetAvailableModels(AiProviderType.OpenAiCodex),
            codexQuota);
        var googleModels = EnrichModelsWithQuota(
            _aiGenerator.GetAvailableModels(AiProviderType.GoogleGemini),
            googleQuota);

        if (saved is null)
        {
            var defaultProvider = codexStatus.IsAuthenticated
                ? AiProviderType.OpenAiCodex
                : googleStatus.IsAuthenticated
                    ? AiProviderType.GoogleGemini
                    : AiProviderType.OpenAiCodex;

            var defaultModel = defaultProvider == AiProviderType.OpenAiCodex
                ? (codexModels.FirstOrDefault()?.Id ?? "gpt-6.1-sol")
                : (googleModels.FirstOrDefault()?.Id ?? "gemini-3.1-pro");

            return new AiProviderStatusResponseDto(
                ActiveProvider: defaultProvider,
                ActiveAuthMode: AiAuthMode.SubscriptionCli,
                ActiveModelName: defaultModel,
                HasSavedApiKey: false,
                MaskedApiKey: null,
                CodexSubscription: codexStatus,
                GoogleSubscription: googleStatus,
                CodexModels: codexModels,
                GoogleModels: googleModels,
                CodexQuota: codexQuota,
                GoogleQuota: googleQuota);
        }

        return new AiProviderStatusResponseDto(
            ActiveProvider: saved.Provider,
            ActiveAuthMode: saved.AuthMode,
            ActiveModelName: saved.ModelName,
            HasSavedApiKey: !string.IsNullOrWhiteSpace(saved.EncryptedApiKey),
            MaskedApiKey: saved.MaskedApiKey,
            CodexSubscription: codexStatus,
            GoogleSubscription: googleStatus,
            CodexModels: codexModels,
            GoogleModels: googleModels,
            CodexQuota: codexQuota,
            GoogleQuota: googleQuota);
    }

    private static IReadOnlyList<AiModelOptionDto> EnrichModelsWithQuota(
        IReadOnlyList<AiModelOptionDto> models,
        ProviderQuotaStatusDto quota)
    {
        return models
            .Select(m =>
            {
                int modelPct = quota.RemainingPercent;
                if (quota.ModelRemainingPercent is not null &&
                    quota.ModelRemainingPercent.TryGetValue(m.Id.ToLowerInvariant(), out int specificPct))
                {
                    modelPct = Math.Min(modelPct, specificPct);
                }

                return m with { RemainingQuotaPercent = modelPct };
            })
            .ToList();
    }

    public async Task<AiProviderStatusResponseDto> SaveConfigurationAsync(
        SaveAiProviderConfigCommand command,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(command.ModelName);

        var existing = await _repository.GetActiveConfigurationAsync(cancellationToken);

        string? encryptedKey = existing?.EncryptedApiKey;
        string? maskedKey = existing?.MaskedApiKey;

        if (!string.IsNullOrWhiteSpace(command.ApiKey))
        {
            string trimmedKey = command.ApiKey.Trim();
            encryptedKey = _protector.Encrypt(trimmedKey);
            maskedKey = MaskApiKey(trimmedKey);
        }
        else if (command.AuthMode == AiAuthMode.ApiKey && string.IsNullOrWhiteSpace(encryptedKey))
        {
            throw new ArgumentException("Para o modo Chave de API (API Key), informe uma chave válida.");
        }

        var config = new AiProviderConfiguration
        {
            Provider = command.Provider,
            AuthMode = command.AuthMode,
            ModelName = command.ModelName.Trim(),
            EncryptedApiKey = encryptedKey,
            MaskedApiKey = maskedKey,
            UpdatedAt = DateTimeOffset.UtcNow
        };

        await _repository.SaveConfigurationAsync(config, cancellationToken);
        return await GetStatusAsync(cancellationToken);
    }

    public Task<SubscriptionSessionStatus> InitiateSubscriptionLoginAsync(
        AiProviderType provider,
        CancellationToken cancellationToken = default) =>
        _aiGenerator.InitiateSubscriptionLoginAsync(provider, cancellationToken);

    public async Task<AiConnectivityTestResult> TestConfigurationAsync(
        TestAiProviderCommand command,
        CancellationToken cancellationToken = default)
    {
        var existing = await _repository.GetActiveConfigurationAsync(cancellationToken);

        string? encryptedKey = existing?.EncryptedApiKey;
        string? maskedKey = existing?.MaskedApiKey;

        if (!string.IsNullOrWhiteSpace(command.ApiKey))
        {
            string trimmed = command.ApiKey.Trim();
            encryptedKey = _protector.Encrypt(trimmed);
            maskedKey = MaskApiKey(trimmed);
        }

        var tempConfig = new AiProviderConfiguration
        {
            Provider = command.Provider,
            AuthMode = command.AuthMode,
            ModelName = string.IsNullOrWhiteSpace(command.ModelName)
                ? (command.Provider == AiProviderType.OpenAiCodex ? "gpt-6.1-sol" : "gemini-3.1-pro")
                : command.ModelName.Trim(),
            EncryptedApiKey = encryptedKey,
            MaskedApiKey = maskedKey
        };

        return await _aiGenerator.TestConnectivityAsync(tempConfig, cancellationToken);
    }

    private static string MaskApiKey(string rawKey)
    {
        if (rawKey.Length <= 8)
        {
            return "****";
        }

        return $"{rawKey[..4]}...{rawKey[^4..]}";
    }
}
