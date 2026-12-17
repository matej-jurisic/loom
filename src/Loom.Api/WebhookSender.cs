using Loom.Core.Services;

namespace Loom.Api;

/// <summary>Drains the webhook outbox every 15 seconds.</summary>
public class WebhookSender(IServiceScopeFactory scopes, ILogger<WebhookSender> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromSeconds(15);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval);
        do
        {
            try
            {
                using var scope = scopes.CreateScope();
                var webhooks = scope.ServiceProvider.GetRequiredService<WebhookService>();
                var sent = await webhooks.SendDueAsync(DateTimeOffset.UtcNow, stoppingToken);
                if (sent > 0) logger.LogInformation("Delivered {Count} webhook item(s).", sent);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Webhook send failed; retrying next tick.");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
