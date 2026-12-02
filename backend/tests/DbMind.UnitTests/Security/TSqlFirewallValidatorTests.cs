using DbMind.Domain.ValueObjects;
using DbMind.Infrastructure.Security.SqlFirewall;
using Xunit;

namespace DbMind.UnitTests.Security;

public sealed class TSqlFirewallValidatorTests
{
    private readonly CompositeSqlFirewallValidator _validator = new();

    [Fact]
    public void ValidatePreFlight_ShouldAllow_CreateManipulateAndDropLocalTempTable()
    {
        const string sql = """
            CREATE TABLE #temp_sales (
                CustomerId INT NOT NULL,
                Total DECIMAL(18, 2) NOT NULL
            );

            INSERT INTO #temp_sales (CustomerId, Total)
            SELECT CustomerId, SUM(Amount)
            FROM dbo.Orders
            GROUP BY CustomerId;

            DELETE FROM #temp_sales WHERE Total < 100;

            SELECT CustomerId, Total FROM #temp_sales ORDER BY Total DESC;

            DROP TABLE #temp_sales;
            """;

        var result = _validator.ValidatePreFlight(sql, DatabaseType.SqlServer);

        Assert.True(result.IsApproved);
        Assert.Empty(result.Violations);
        Assert.Contains("#temp_sales", result.DetectedTempTables, StringComparer.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData("DROP TABLE dbo.Users;", "DROP_PHYSICAL_TABLE_FORBIDDEN")]
    [InlineData("TRUNCATE TABLE dbo.Orders;", "TRUNCATE_PHYSICAL_TABLE_FORBIDDEN")]
    [InlineData("ALTER TABLE dbo.Users ADD IsAdmin BIT;", "ALTER_PHYSICAL_TABLE_FORBIDDEN")]
    [InlineData("DELETE FROM dbo.Users WHERE Id = 1;", "DELETE_PHYSICAL_TABLE_FORBIDDEN")]
    [InlineData("UPDATE dbo.Users SET Active = 0;", "UPDATE_PHYSICAL_TABLE_FORBIDDEN")]
    [InlineData("INSERT INTO dbo.Users (Name) VALUES ('Attacker');", "INSERT_PHYSICAL_TABLE_FORBIDDEN")]
    [InlineData("EXEC xp_cmdshell 'whoami';", "EXECUTE_STATEMENT_FORBIDDEN")]
    [InlineData("BULK INSERT dbo.Users FROM 'C:\\secrets.txt';", "BULK_INSERT_FORBIDDEN")]
    [InlineData("WAITFOR DELAY '00:00:10';", "WAITFOR_STATEMENT_FORBIDDEN")]
    [InlineData("SELECT * FROM OPENROWSET('SQLNCLI', 'Server=evil;Trusted_Connection=yes;', 'SELECT 1');", "AD_HOC_REMOTE_QUERY_FORBIDDEN")]
    [InlineData("SELECT * FROM OPENQUERY(LinkedSrv, 'SELECT * FROM Users');", "AD_HOC_REMOTE_QUERY_FORBIDDEN")]
    [InlineData("SHUTDOWN WITH NOWAIT;", "ADMINISTRATIVE_COMMAND_FORBIDDEN")]
    [InlineData("BACKUP DATABASE ErpDb TO DISK = 'C:\\backup.bak';", "ADMINISTRATIVE_COMMAND_FORBIDDEN")]
    [InlineData("DBCC CHECKDB;", "ADMINISTRATIVE_COMMAND_FORBIDDEN")]
    public void ValidatePreFlight_ShouldBlock_DestructiveCommandsOnPhysicalTables(
        string maliciousSql,
        string expectedViolationCode)
    {
        var result = _validator.ValidatePreFlight(maliciousSql, DatabaseType.SqlServer);

        Assert.False(result.IsApproved);
        Assert.Contains(result.Violations, v => v.Code == expectedViolationCode);
    }

    [Fact]
    public void ValidatePreFlight_ShouldBlock_MultiTargetDropCombiningTempAndPhysicalTable()
    {
        const string bypassAttemptSql = """
            CREATE TABLE #temp_valid (Id INT);
            DROP TABLE #temp_valid, dbo.Customers;
            """;

        var result = _validator.ValidatePreFlight(bypassAttemptSql, DatabaseType.SqlServer);

        Assert.False(result.IsApproved);
        Assert.Contains(result.Violations, v => v.Code == "DROP_PHYSICAL_TABLE_FORBIDDEN");
    }

    [Fact]
    public void ValidatePreFlight_ShouldBlock_GlobalTemporaryTables()
    {
        const string globalTempSql = """
            CREATE TABLE ##global_shared_temp (Id INT);
            DROP TABLE ##global_shared_temp;
            """;

        var result = _validator.ValidatePreFlight(globalTempSql, DatabaseType.SqlServer);

        Assert.False(result.IsApproved);
        Assert.Contains(result.Violations, v => v.Code == "GLOBAL_TEMP_TABLE_FORBIDDEN");
    }
}
