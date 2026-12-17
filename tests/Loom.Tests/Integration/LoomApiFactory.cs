using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Loom.Core.Data;

namespace Loom.Tests.Integration;

public class LoomApiFactory : WebApplicationFactory<Program>, IDisposable
{
    internal const string TestJwtSecret = "integration-test-secret-key-32-chars-minimum";

    private readonly SqliteConnection _connection;

    public LoomApiFactory()
    {
        _connection = new SqliteConnection("Data Source=:memory:");
        _connection.Open();
    }

    /// <summary>Attempts per window on login/register. High so ordinary tests never trip it.</summary>
    protected virtual int AuthPermitLimit => 1000;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("Jwt:Secret", TestJwtSecret);
        builder.UseSetting("RateLimit:Auth:PermitLimit", AuthPermitLimit.ToString());
        builder.UseSetting("Auth:RefreshCookie:Secure", "false");
        builder.UseSetting("Database:MigrateOnStartup", "false");

        builder.ConfigureServices(services =>
        {
            var descriptor = services.SingleOrDefault(d => d.ServiceType == typeof(DbContextOptions<LoomDbContext>));
            if (descriptor is not null) services.Remove(descriptor);

            services.AddDbContext<LoomDbContext>(options =>
                options.UseSqlite(_connection));

            // The outbox sender would share the test's single SQLite connection from another thread.
            var sender = services.SingleOrDefault(d => d.ImplementationType == typeof(Loom.Api.WebhookSender));
            if (sender is not null) services.Remove(sender);

            var sp = services.BuildServiceProvider();
            using var scope = sp.CreateScope();
            scope.ServiceProvider.GetRequiredService<LoomDbContext>().Database.EnsureCreated();
        });
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing) _connection.Dispose();
    }
}
