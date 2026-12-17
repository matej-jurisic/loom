using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Loom.Core.Data;
using Loom.Core.Entities;
using Loom.Core.Enums;

namespace Loom.Core.Webhooks;

/// <summary>Writes outbox rows. Callers add them before their own SaveChanges, so the row and the change it
/// reports commit together. Only two things are reported: an occurrence becoming done (an upsert to each
/// subscription in scope), and a done occurrence stopping being done or being deleted (a delete to each
/// subscription whose latest row for it was an upsert).</summary>
public static class WebhookOutbox
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary><paramref name="o"/> needs its activity (with category and goals), tags and subtasks loaded.</summary>
    public static async Task EnqueueCompletedAsync(LoomDbContext db, Occurrence o, DateTimeOffset now)
    {
        var subs = await db.WebhookSubscriptions.Where(w => w.UserId == o.UserId).ToListAsync();
        var matching = subs.Where(w => InScope(w, o)).ToList();
        if (matching.Count == 0) return;

        var payload = JsonSerializer.Serialize(WebhookOccurrencePayload.From(o, now), Json);
        foreach (var sub in matching)
            db.WebhookDeliveries.Add(new WebhookDelivery
            {
                SubscriptionId = sub.Id, OccurrenceId = o.Id, Action = WebhookAction.upsert,
                Payload = payload, NextAttemptAt = now, CreatedAt = now,
            });
    }

    public static async Task EnqueueRemovedAsync(LoomDbContext db, IReadOnlyCollection<Guid> occurrenceIds, DateTimeOffset now)
    {
        if (occurrenceIds.Count == 0) return;
        foreach (var chunk in occurrenceIds.Distinct().Chunk(500))
        {
            // Latest row per (subscription, occurrence) picked in memory: SQLite can't order a DateTimeOffset.
            var rows = await db.WebhookDeliveries
                .Where(d => chunk.Contains(d.OccurrenceId))
                .Select(d => new { d.SubscriptionId, d.OccurrenceId, d.Action, d.CreatedAt })
                .ToListAsync();
            var owed = rows
                .GroupBy(r => (r.SubscriptionId, r.OccurrenceId))
                .Select(g => g.MaxBy(r => r.CreatedAt)!)
                .Where(r => r.Action == WebhookAction.upsert);
            foreach (var r in owed)
                db.WebhookDeliveries.Add(new WebhookDelivery
                {
                    SubscriptionId = r.SubscriptionId, OccurrenceId = r.OccurrenceId, Action = WebhookAction.delete,
                    Payload = JsonSerializer.Serialize(new { id = r.OccurrenceId, deleted = true, at = now }, Json),
                    NextAttemptAt = now, CreatedAt = now,
                });
        }
    }

    /// <summary>Any one listed category, goal, activity or tag matches; with nothing listed, everything does.</summary>
    public static bool InScope(WebhookSubscription w, Occurrence o)
    {
        if (w.CategoryIds.Count == 0 && w.GoalIds.Count == 0 && w.ActivityIds.Count == 0 && w.TagIds.Count == 0)
            return true;
        return (o.Activity.CategoryId is { } c && w.CategoryIds.Contains(c))
            || o.Activity.Goals.Any(g => w.GoalIds.Contains(g.Id))
            || w.ActivityIds.Contains(o.ActivityId)
            || o.Tags.Any(t => w.TagIds.Contains(t.Id));
    }
}

/// <summary>The occurrence as it stood when it was completed.</summary>
public sealed record WebhookOccurrencePayload(
    Guid Id,
    Guid ActivityId,
    string Title,
    string Activity,
    string? Label,
    string? Category,
    List<string> Goals,
    List<string> Tags,
    DateTimeOffset? Start,
    DateTimeOffset? End,
    bool IsAllDay,
    int? DurationMinutes,
    string Status,
    int SubtasksDone,
    int SubtasksTotal,
    DateTimeOffset CompletedAt)
{
    public static WebhookOccurrencePayload From(Occurrence o, DateTimeOffset now) => new(
        o.Id, o.ActivityId,
        o.Title ?? o.Activity.Title,
        o.Activity.Title,
        o.Activity.ShortLabel,
        o.Activity.Category?.Name,
        o.Activity.Goals.Select(g => g.Title).OrderBy(t => t).ToList(),
        o.Tags.Select(t => t.Name).OrderBy(t => t).ToList(),
        o.StartAt, o.EndAt, o.IsAllDay,
        !o.IsAllDay && o.StartAt is { } s && o.EndAt is { } e && e > s ? (int)Math.Round((e - s).TotalMinutes) : null,
        o.Status.ToString(),
        o.Subtasks.Count(x => x.IsDone), o.Subtasks.Count,
        now);
}
