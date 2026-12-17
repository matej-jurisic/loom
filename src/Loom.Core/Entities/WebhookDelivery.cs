using Loom.Core.Enums;

namespace Loom.Core.Entities;

/// <summary>Outbox row: one payload for one subscription, written in the same transaction as the change.
/// Rows are kept after delivery, since the latest row per occurrence decides whether a delete is owed.
/// No foreign key to the occurrence: a delete row outlives it.</summary>
public class WebhookDelivery
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid SubscriptionId { get; set; }
    public Guid OccurrenceId { get; set; }
    public WebhookAction Action { get; set; }
    public required string Payload { get; set; }
    public int Attempts { get; set; }
    public DateTimeOffset NextAttemptAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? DeliveredAt { get; set; }
    // Set when retries are exhausted; the row leaves the queue until the user retries it.
    public DateTimeOffset? FailedAt { get; set; }
    public string? LastError { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public WebhookSubscription Subscription { get; set; } = null!;
}
