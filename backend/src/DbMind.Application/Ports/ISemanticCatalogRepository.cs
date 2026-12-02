using DbMind.Domain.Entities;

namespace DbMind.Application.Ports;

public interface ISemanticCatalogRepository
{
    Task<DatabaseSemanticCatalog?> GetByConnectionIdAsync(
        Guid connectionId,
        CancellationToken cancellationToken = default);

    Task SaveCatalogAsync(
        DatabaseSemanticCatalog catalog,
        CancellationToken cancellationToken = default);
}
