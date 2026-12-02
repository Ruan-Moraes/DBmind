using DbMind.Domain.Entities;

namespace DbMind.Application.Ports;

public interface IDiagnosticActionRepository
{
    Task<IReadOnlyList<DiagnosticActionRecord>> ListByConnectionAsync(
        Guid connectionId,
        CancellationToken cancellationToken = default);

    Task<DiagnosticActionRecord?> GetByRuleKeyAsync(
        Guid connectionId,
        string ruleKey,
        CancellationToken cancellationToken = default);

    Task SaveOrUpdateAsync(
        DiagnosticActionRecord record,
        CancellationToken cancellationToken = default);

    Task SaveManyAsync(
        Guid connectionId,
        IReadOnlyList<DiagnosticActionRecord> records,
        CancellationToken cancellationToken = default);
}
