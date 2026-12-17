using System.Text;

namespace Loom.Core.Webhooks;

public class HttpWebhookPoster : IWebhookPoster
{
    private static readonly HttpClient Client = new()
    {
        Timeout = TimeSpan.FromSeconds(15),
        DefaultRequestHeaders = { { "User-Agent", "Loom-Webhooks" } },
    };

    public async Task<WebhookPostResult> PostAsync(string url, string body, string secret, CancellationToken ct = default)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json"),
            };
            request.Headers.Add(WebhookSignature.HeaderName,
                WebhookSignature.Header(DateTimeOffset.UtcNow.ToUnixTimeSeconds(), body, secret));
            using var response = await Client.SendAsync(request, ct);
            return response.IsSuccessStatusCode
                ? WebhookPostResult.Success
                : new WebhookPostResult($"HTTP {(int)response.StatusCode} {response.ReasonPhrase}".Trim());
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            return new WebhookPostResult(ex is TaskCanceledException ? "Timed out." : ex.Message);
        }
    }
}
