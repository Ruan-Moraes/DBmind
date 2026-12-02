using DbMind.Application.Ports;
using DbMind.Application.UseCases;
using DbMind.Domain.Security;
using DbMind.Infrastructure.Ai;
using DbMind.Infrastructure.Persistence.AppDb;
using DbMind.Infrastructure.Persistence.TargetDb;
using DbMind.Infrastructure.Security.Encryption;
using DbMind.Infrastructure.Security.SqlFirewall;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace DbMind.Infrastructure;

public static class DependencyInjection
{
    private const string DefaultDevBase64Key = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="; // 32-byte key for local dev only

    public static IServiceCollection AddDbMindInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        string masterKeyBase64 = configuration["DBMIND_MASTER_ENCRYPTION_KEY"]
            ?? configuration["Security:MasterEncryptionKey"]
            ?? DefaultDevBase64Key;

        string appDbConnectionString = configuration.GetConnectionString("AppDb")
            ?? BuildAppDbConnectionStringFromEnv(configuration);

        // Security & Guardrails
        services.AddSingleton<ICredentialProtector>(_ => AesGcmCredentialProtector.FromBase64Key(masterKeyBase64));
        services.AddSingleton<ISqlFirewallValidator, CompositeSqlFirewallValidator>();

        // Persistence & Target DB Proxy (Dapper / ADO.NET - Zero EF Core)
        services.AddSingleton<IConnectionRepository>(_ => new DapperConnectionRepository(appDbConnectionString));
        services.AddSingleton<IAiProviderRepository>(_ => new DapperAiProviderRepository(appDbConnectionString));
        services.AddSingleton<ISemanticCatalogRepository>(_ => new DapperSemanticCatalogRepository(appDbConnectionString));
        services.AddSingleton<IDiagnosticActionRepository>(_ => new DapperDiagnosticActionRepository(appDbConnectionString));
        services.AddSingleton<ITargetDatabaseConnectivityTester, AdoNetConnectivityTester>();
        services.AddScoped<ISchemaExtractor, DapperSchemaExtractor>();
        services.AddScoped<ISafeSqlExecutor, DapperSafeSqlExecutor>();

        // AI Adapter (Schema-Only Context + Codex/Google Subscription & API Key)
        services.AddScoped<IAiSqlGenerator, SemanticAiSqlGenerator>();

        // Application Use Cases
        services.AddScoped<ConnectionVaultUseCase>();
        services.AddScoped<AiProviderManagementUseCase>();
        services.AddScoped<AiSqlExecutionProxyUseCase>();
        services.AddScoped<SemanticCatalogUseCase>();
        services.AddScoped<DiagnosticActionsUseCase>();

        return services;
    }

    private static string BuildAppDbConnectionStringFromEnv(IConfiguration config)
    {
        string host = config["APP_DB_HOST"] ?? "localhost";
        int port = int.TryParse(config["APP_DB_PORT"], out int parsedPort) ? parsedPort : 5435;
        string db = config["APP_DB_NAME"] ?? "dbmind_app_db";
        string user = config["APP_DB_USER"] ?? "dbmind_admin";
        string pass = config["APP_DB_PASSWORD"] ?? "dbmind_password";

        var builder = new NpgsqlConnectionStringBuilder
        {
            Host = host,
            Port = port,
            Database = db,
            Username = user,
            Password = pass,
            PersistSecurityInfo = false,
            Enlist = false
        };

        return builder.ConnectionString;
    }
}
