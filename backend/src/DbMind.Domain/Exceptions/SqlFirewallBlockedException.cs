using DbMind.Domain.Security;

namespace DbMind.Domain.Exceptions;

public sealed class SqlFirewallBlockedException : Exception
{
    public IReadOnlyList<SqlFirewallViolation> Violations { get; }

    public SqlFirewallBlockedException(IReadOnlyList<SqlFirewallViolation> violations)
        : base($"SQL execution blocked by Pre-Flight AST Firewall ({violations.Count} violation(s) detected).")
    {
        Violations = violations;
    }
}
