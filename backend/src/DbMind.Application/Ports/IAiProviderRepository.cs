using DbMind.Domain.Entities;

namespace DbMind.Application.Ports;

public interface IAiProviderRepository
{
    Task<AiProviderConfiguration?> GetActiveConfigurationAsync(CancellationToken cancellationToken = default);
    Task SaveConfigurationAsync(AiProviderConfiguration configuration, CancellationToken cancellationToken = default);
}
