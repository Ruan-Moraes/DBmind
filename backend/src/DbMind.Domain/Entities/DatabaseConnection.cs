using DbMind.Domain.ValueObjects;

namespace DbMind.Domain.Entities;

/// <summary>
/// Represents a registered database connection in the DBMind vault.
/// The connection string is stored strictly as an AES-256-GCM encrypted payload
/// and is never serialized to API responses or AI prompts.
/// </summary>
public sealed class DatabaseConnection
{
    public Guid Id { get; init; }
    public required string Name { get; init; }
    public required DatabaseType DatabaseType { get; init; }
    public required string MaskedHost { get; init; }
    public required string DatabaseName { get; init; }
    public required string EncryptedConnectionString { get; init; }
    public DateTimeOffset CreatedAt { get; init; } = DateTimeOffset.UtcNow;
}
