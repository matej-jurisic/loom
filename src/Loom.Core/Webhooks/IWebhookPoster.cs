namespace Loom.Core.Webhooks;

/// <summary>POSTs one signed JSON body. Abstracted so the outbox logic is testable without HTTP.</summary>
public interface IWebhookPoster
{
    Task<WebhookPostResult> PostAsync(string url, string body, string secret, CancellationToken ct = default);
}

/// <summary><see cref="Error"/> is null on a 2xx response.</summary>
public sealed record WebhookPostResult(string? Error)
{
    public bool Ok => Error is null;
    public static readonly WebhookPostResult Success = new((string?)null);
}
