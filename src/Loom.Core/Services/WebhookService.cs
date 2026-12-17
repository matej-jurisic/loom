using Microsoft.EntityFrameworkCore;
using Loom.Core.Common;
using Loom.Core.Data;
using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Webhooks;

namespace Loom.Core.Services;

/// <summary>Webhook subscriptions and the outbox sender. Rows are written by <see cref="WebhookOutbox"/>.</summary>
public class WebhookService(LoomDbContext db, IWebhookPoster poster)
{
    public const int BatchSize = 50;
    // Backoff doubles from one minute to an hour, so this gives up after roughly a day.
    public const int MaxAttempts = 30;
    private const int MaxUrlLength = 2000;
    private const int MaxSecretLength = 500;

    public async Task<List<WebhookSubscriptionDto>> ListAsync(Guid userId)
    {
        var subs = await db.WebhookSubscriptions.Where(w => w.UserId == userId).ToListAsync();
        var ids = subs.Select(w => w.Id).ToList();
        var stats = await db.WebhookDeliveries
            .Where(d => ids.Contains(d.SubscriptionId) && (d.DeliveredAt == null || d.LastError != null))
            .Select(d => new { d.SubscriptionId, d.DeliveredAt, d.FailedAt, d.LastError, d.CreatedAt })
            .ToListAsync();
        var delivered = await db.WebhookDeliveries
            .Where(d => ids.Contains(d.SubscriptionId) && d.DeliveredAt != null)
            .Select(d => new { d.SubscriptionId, d.DeliveredAt })
            .ToListAsync();

        return subs.OrderBy(w => w.CreatedAt).Select(w =>
        {
            var mine = stats.Where(s => s.SubscriptionId == w.Id).ToList();
            var open = mine.Where(s => s.DeliveredAt is null).ToList();
            return new WebhookSubscriptionDto(
                w.Id, w.Name, w.Url, w.CategoryIds, w.GoalIds, w.ActivityIds, w.TagIds,
                PendingCount: open.Count(s => s.FailedAt is null),
                FailedCount: open.Count(s => s.FailedAt is not null),
                LastError: open.OrderByDescending(s => s.CreatedAt).FirstOrDefault(s => s.LastError is not null)?.LastError,
                LastDeliveredAt: delivered.Where(d => d.SubscriptionId == w.Id).Max(d => d.DeliveredAt),
                w.CreatedAt);
        }).ToList();
    }

    public async Task<Result<WebhookSubscriptionDto>> CreateAsync(Guid userId, SaveWebhookSubscriptionRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.Secret))
            return Result<WebhookSubscriptionDto>.Fail(new Error(ErrorType.Validation, "Secret is required."));
        var sub = new WebhookSubscription { UserId = userId, Name = "", Url = "", Secret = "" };
        var err = await ApplyAsync(sub, userId, req);
        if (err is not null) return Result<WebhookSubscriptionDto>.Fail(err);
        db.WebhookSubscriptions.Add(sub);
        await db.SaveChangesAsync();
        return Result<WebhookSubscriptionDto>.Success(await GetDtoAsync(userId, sub.Id));
    }

    public async Task<Result<WebhookSubscriptionDto>> UpdateAsync(Guid id, Guid userId, SaveWebhookSubscriptionRequest req)
    {
        var sub = await db.WebhookSubscriptions.FirstOrDefaultAsync(w => w.Id == id && w.UserId == userId);
        if (sub is null) return Result<WebhookSubscriptionDto>.Fail(NotFound);
        var err = await ApplyAsync(sub, userId, req);
        if (err is not null) return Result<WebhookSubscriptionDto>.Fail(err);
        await db.SaveChangesAsync();
        return Result<WebhookSubscriptionDto>.Success(await GetDtoAsync(userId, sub.Id));
    }

    public async Task<Result> DeleteAsync(Guid id, Guid userId)
    {
        var sub = await db.WebhookSubscriptions.FirstOrDefaultAsync(w => w.Id == id && w.UserId == userId);
        if (sub is null) return Result.Fail(NotFound);
        db.WebhookSubscriptions.Remove(sub);
        await db.SaveChangesAsync();
        return Result.Success();
    }

    /// <summary>Posts an empty, signed batch marked as a test and reports what the endpoint said.</summary>
    public async Task<Result<WebhookTestResultDto>> TestAsync(Guid id, Guid userId, CancellationToken ct = default)
    {
        var sub = await db.WebhookSubscriptions.FirstOrDefaultAsync(w => w.Id == id && w.UserId == userId, ct);
        if (sub is null) return Result<WebhookTestResultDto>.Fail(NotFound);
        var res = await poster.PostAsync(sub.Url, """{"test":true,"occurrences":[]}""", sub.Secret, ct);
        return Result<WebhookTestResultDto>.Success(new WebhookTestResultDto(res.Ok, res.Error));
    }

    /// <summary>Puts rows that ran out of retries back in the queue.</summary>
    public async Task<Result> RetryAsync(Guid id, Guid userId)
    {
        if (!await db.WebhookSubscriptions.AnyAsync(w => w.Id == id && w.UserId == userId)) return Result.Fail(NotFound);
        var now = DateTimeOffset.UtcNow;
        var failed = await db.WebhookDeliveries
            .Where(d => d.SubscriptionId == id && d.DeliveredAt == null && d.FailedAt != null)
            .ToListAsync();
        foreach (var d in failed)
        {
            d.FailedAt = null;
            d.Attempts = 0;
            d.NextAttemptAt = now;
        }
        await db.SaveChangesAsync();
        return Result.Success();
    }

    /// <summary>Sends one batch per subscription whose queue head is due, oldest first. A failed batch holds
    /// back everything behind it, so an upsert and the delete that follows it never arrive out of order.
    /// Returns the number of rows delivered.</summary>
    public async Task<int> SendDueAsync(DateTimeOffset now, CancellationToken ct = default)
    {
        // Due-time filtering and ordering run in memory: SQLite can't compare or sort a DateTimeOffset.
        var open = await db.WebhookDeliveries
            .Include(d => d.Subscription)
            .Where(d => d.DeliveredAt == null && d.FailedAt == null)
            .ToListAsync(ct);

        var sent = 0;
        foreach (var queue in open.GroupBy(d => d.SubscriptionId))
        {
            var ordered = queue.OrderBy(d => d.CreatedAt).ToList();
            if (ordered[0].NextAttemptAt > now) continue;
            var batch = ordered.Take(BatchSize).ToList();
            var sub = batch[0].Subscription;
            var body = "{\"occurrences\":[" + string.Join(",", batch.Select(d => d.Payload)) + "]}";

            var res = await poster.PostAsync(sub.Url, body, sub.Secret, ct);
            foreach (var d in batch)
            {
                if (res.Ok)
                {
                    d.DeliveredAt = now;
                    d.LastError = null;
                    continue;
                }
                d.Attempts++;
                d.LastError = res.Error;
                d.NextAttemptAt = now + Backoff(d.Attempts);
                if (d.Attempts >= MaxAttempts) d.FailedAt = now;
            }
            if (res.Ok) sent += batch.Count;
            await db.SaveChangesAsync(ct);
        }
        return sent;
    }

    public static TimeSpan Backoff(int attempts) =>
        TimeSpan.FromMinutes(Math.Min(60, Math.Pow(2, Math.Max(0, attempts - 1))));

    private static readonly Error NotFound = new(ErrorType.NotFound, "Webhook not found.");

    private async Task<WebhookSubscriptionDto> GetDtoAsync(Guid userId, Guid id) =>
        (await ListAsync(userId)).First(w => w.Id == id);

    private async Task<Error?> ApplyAsync(WebhookSubscription sub, Guid userId, SaveWebhookSubscriptionRequest req)
    {
        var err = Validators.ValidateTitle(req.Name, "Name");
        if (err is not null) return err;
        var url = req.Url?.Trim() ?? "";
        if (url.Length > MaxUrlLength
            || !Uri.TryCreate(url, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
            return new Error(ErrorType.Validation, "URL must be an http or https address.");
        var secret = req.Secret?.Trim();
        if (secret is { Length: > MaxSecretLength })
            return new Error(ErrorType.Validation, $"Secret cannot exceed {MaxSecretLength} characters.");

        // Ids that no longer exist (a deleted tag, say) are dropped rather than refused.
        var wantCategory = req.CategoryIds ?? [];
        var wantGoal = req.GoalIds ?? [];
        var wantActivity = req.ActivityIds ?? [];
        var wantTag = req.TagIds ?? [];
        var categoryIds = await db.Categories.Where(c => c.UserId == userId && wantCategory.Contains(c.Id)).Select(c => c.Id).ToListAsync();
        var goalIds = await db.Goals.Where(g => g.UserId == userId && wantGoal.Contains(g.Id)).Select(g => g.Id).ToListAsync();
        var activityIds = await db.Activities.Where(a => a.UserId == userId && wantActivity.Contains(a.Id)).Select(a => a.Id).ToListAsync();
        var tagIds = await db.Tags.Where(t => t.UserId == userId && wantTag.Contains(t.Id)).Select(t => t.Id).ToListAsync();

        sub.Name = req.Name.Trim();
        sub.Url = url;
        if (!string.IsNullOrEmpty(secret)) sub.Secret = secret;
        sub.CategoryIds = categoryIds;
        sub.GoalIds = goalIds;
        sub.ActivityIds = activityIds;
        sub.TagIds = tagIds;
        return null;
    }
}
