using DbMind.Domain.Entities;

namespace DbMind.Application.Ports;

public interface IConnectionRepository
{
    Task SaveAsync(DatabaseConnection connection, CancellationToken cancellationToken = default);
    Task<DatabaseConnection?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<DatabaseConnection>> ListAllAsync(CancellationToken cancellationToken = default);
    Task<bool> DeleteAsync(Guid id, CancellationToken cancellationToken = default);
}
