using DbMind.Domain.ValueObjects;

namespace DbMind.Domain.Security;

public sealed record SqlFirewallViolation(
    string Code,
    string Message,
    int Line,
    int Column);

public sealed record SqlFirewallValidationResult(
    bool IsApproved,
    DatabaseType DatabaseType,
    IReadOnlyList<string> DetectedTempTables,
    IReadOnlyList<SqlFirewallViolation> Violations)
{
    public static SqlFirewallValidationResult Approved(
        DatabaseType databaseType,
        IReadOnlyList<string> detectedTempTables) =>
        new(true, databaseType, detectedTempTables, []);

    public static SqlFirewallValidationResult Rejected(
        DatabaseType databaseType,
        IReadOnlyList<string> detectedTempTables,
        IReadOnlyList<SqlFirewallViolation> violations) =>
        new(false, databaseType, detectedTempTables, violations);
}
