using DbMind.Domain.ValueObjects;

namespace DbMind.Application.Ports;

public interface ISchemaExtractor
{
    Task<DatabaseSchemaContext> ExtractSchemaOnlyAsync(
        Guid connectionId,
        CancellationToken cancellationToken = default);
}
