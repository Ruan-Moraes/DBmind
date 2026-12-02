using DbMind.Domain.ValueObjects;

namespace DbMind.Domain.Entities;

/// <summary>
/// Stores the active AI provider configuration.
/// API keys are stored strictly encrypted with AES-256-GCM.
/// </summary>
public sealed class AiProviderConfiguration
{
    public required AiProviderType Provider { get; init; }
    public required AiAuthMode AuthMode { get; init; }
    public required string ModelName { get; init; }
    public string? EncryptedApiKey { get; init; }
    public string? MaskedApiKey { get; init; }
    public DateTimeOffset UpdatedAt { get; init; } = DateTimeOffset.UtcNow;
}
