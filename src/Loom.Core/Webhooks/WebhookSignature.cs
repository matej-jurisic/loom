using System.Security.Cryptography;
using System.Text;

namespace Loom.Core.Webhooks;

/// <summary>Signs a webhook body the way Operum's receivers verify it: header
/// <c>Signature: t=&lt;unix seconds&gt;,v1=&lt;lowercase hex&gt;</c>, HMAC-SHA256 keyed by the secret over
/// <c>"&lt;t&gt;.&lt;raw body&gt;"</c>. The timestamp lets the receiver refuse replays.</summary>
public static class WebhookSignature
{
    public const string HeaderName = "Signature";

    public static string ComputeHex(long timestamp, string body, string secret)
    {
        var mac = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes($"{timestamp}.{body}"));
        return Convert.ToHexString(mac).ToLowerInvariant();
    }

    public static string Header(long timestamp, string body, string secret) =>
        $"t={timestamp},v1={ComputeHex(timestamp, body, secret)}";
}
