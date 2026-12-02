namespace DbMind.Domain.Entities;

public sealed record AuditResult(
    Guid Id,
    Guid ConnectionId,
    string Category,
    string Details,
    DateTimeOffset ExecutedAt);
