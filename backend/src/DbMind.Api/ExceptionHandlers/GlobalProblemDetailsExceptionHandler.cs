using System.Data.Common;
using DbMind.Domain.Exceptions;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace DbMind.Api.ExceptionHandlers;

/// <summary>
/// Global exception handler adhering to RFC 7807 (Problem Details for HTTP APIs).
/// Guarantees that no stack traces, internal SQL exceptions, or connection strings leak to clients.
/// </summary>
public sealed class GlobalProblemDetailsExceptionHandler : IExceptionHandler
{
    private readonly ILogger<GlobalProblemDetailsExceptionHandler> _logger;

    public GlobalProblemDetailsExceptionHandler(ILogger<GlobalProblemDetailsExceptionHandler> logger)
    {
        _logger = logger;
    }

    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken)
    {
        _logger.LogError(exception, "Exception intercepted by GlobalProblemDetailsExceptionHandler: {ExceptionType}", exception.GetType().Name);

        ProblemDetails problemDetails = exception switch
        {
            SqlFirewallBlockedException firewallEx => CreateFirewallBlockedProblem(httpContext, firewallEx),
            ArgumentException argEx => new ProblemDetails
            {
                Status = StatusCodes.Status400BadRequest,
                Title = "Invalid Request Parameters",
                Detail = argEx.Message,
                Type = "https://api.dbmind.com/errors/bad-request",
                Instance = httpContext.Request.Path
            },
            KeyNotFoundException notFoundEx => new ProblemDetails
            {
                Status = StatusCodes.Status404NotFound,
                Title = "Resource Not Found",
                Detail = notFoundEx.Message,
                Type = "https://api.dbmind.com/errors/not-found",
                Instance = httpContext.Request.Path
            },
            DbException => new ProblemDetails
            {
                Status = StatusCodes.Status502BadGateway,
                Title = "Target Database Communication Error",
                Detail = "Failed to communicate with the target database. Verify credentials or network availability.",
                Type = "https://api.dbmind.com/errors/database-connection",
                Instance = httpContext.Request.Path
            },
            _ => new ProblemDetails
            {
                Status = StatusCodes.Status500InternalServerError,
                Title = "Internal Server Error",
                Detail = "An unexpected internal error occurred in DBMind.",
                Type = "https://api.dbmind.com/errors/internal-error",
                Instance = httpContext.Request.Path
            }
        };

        httpContext.Response.StatusCode = problemDetails.Status ?? StatusCodes.Status500InternalServerError;
        httpContext.Response.ContentType = "application/problem+json";
        await httpContext.Response.WriteAsJsonAsync(problemDetails, cancellationToken);
        return true;
    }

    private static ProblemDetails CreateFirewallBlockedProblem(
        HttpContext httpContext,
        SqlFirewallBlockedException firewallEx)
    {
        var problem = new ProblemDetails
        {
            Status = StatusCodes.Status403Forbidden,
            Title = "Blocked by Pre-Flight SQL Firewall (AST Policy)",
            Detail = firewallEx.Message,
            Type = "https://api.dbmind.com/errors/sql-firewall-blocked",
            Instance = httpContext.Request.Path
        };

        problem.Extensions["violations"] = firewallEx.Violations;
        return problem;
    }
}
