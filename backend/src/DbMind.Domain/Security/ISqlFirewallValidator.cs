using DbMind.Domain.ValueObjects;

namespace DbMind.Domain.Security;

public interface ISqlFirewallValidator
{
    SqlFirewallValidationResult ValidatePreFlight(string sqlScript, DatabaseType databaseType);
}
