using Microsoft.EntityFrameworkCore;
using Loom.Core.Common;
using Loom.Core.Data;
using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Enums;
using Loom.Core.Webhooks;

namespace Loom.Core.Services;

public class ActivityService(LoomDbContext db)
{
    /// <summary>Window used for <see cref="ActivityDto.RecentOccurrenceCount"/>: how far back "recently used" reaches.</summary>
    public const int RecentWindowDays = 365;

    public async Task<Result<ActivityDto>> GetAsync(Guid id, Guid userId)
    {
        var a = await db.Activities
            .Include(a => a.Category)
            .Include(a => a.Goals)
            .Include(a => a.Tags)
            .Include(a => a.Subtasks)
            .FirstOrDefaultAsync(a => a.Id == id && a.UserId == userId);
        return a is null
            ? Result<ActivityDto>.Fail(new Error(ErrorType.NotFound, "Activity not found."))
            : Result<ActivityDto>.Success(ActivityDto.FromEntity(a));
    }

    public async Task<List<ActivityDto>> ListAsync(Guid userId, Guid? goalId = null, Guid? tagId = null)
    {
        var query = db.Activities
            .Include(a => a.Category)
            .Include(a => a.Goals)
            .Include(a => a.Tags)
            .Include(a => a.Subtasks)
            .Where(a => a.UserId == userId && a.Kind == ActivityKind.activity);

        if (goalId.HasValue)
            query = query.Where(a => a.Goals.Any(g => g.Id == goalId.Value)
                || db.Occurrences.Any(o => o.ActivityId == a.Id && o.Goals.Any(g => g.Id == goalId.Value)));

        if (tagId.HasValue)
            query = query.Where(a => a.Tags.Any(t => t.Id == tagId.Value));

        var all = await query.OrderBy(a => a.Title).ToListAsync();
        var counts = await RecentOccurrenceCountsAsync(userId);
        var lastTags = await LastTagIdsAsync(db, userId);
        var goalSets = await UsedGoalSetsAsync(userId);
        var spans = await db.Occurrences
            .Where(o => o.UserId == userId && o.StartAt != null && o.EndAt != null && !o.IsAllDay)
            .GroupBy(o => o.ActivityId)
            .Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.Key, g => g.Count);
        return all.Select(a => ActivityDto.FromEntity(a, counts.GetValueOrDefault(a.Id),
            lastTags.GetValueOrDefault(a.Id) ?? a.Tags.Select(t => t.Id).ToList(),
            spans.GetValueOrDefault(a.Id),
            goalSets.GetValueOrDefault(a.Id) ?? [])).ToList();
    }

    /// <summary>
    /// Per activity, the distinct sets of open goals its occurrences carry, most recently created first.
    /// Closed goals are left out of a set, and a set left empty is dropped.
    /// </summary>
    private async Task<Dictionary<Guid, List<List<GoalSummaryDto>>>> UsedGoalSetsAsync(Guid userId)
    {
        // SQLite can't ORDER BY a DateTimeOffset, so the order is made in memory.
        var rows = await db.Occurrences
            .AsNoTracking()
            .Where(o => o.UserId == userId && o.Activity.Kind == ActivityKind.activity && o.Goals.Any(g => g.Status != GoalStatus.closed))
            .Select(o => new { o.ActivityId, o.CreatedAt, Goals = o.Goals.Where(g => g.Status != GoalStatus.closed).ToList() })
            .ToListAsync();

        return rows
            .GroupBy(r => r.ActivityId)
            .ToDictionary(
                g => g.Key,
                g => g.OrderByDescending(r => r.CreatedAt)
                    .Select(r => GoalSummaryDto.FromEntities(r.Goals))
                    .DistinctBy(set => string.Join(',', set.Select(x => x.Id).Order()))
                    .ToList());
    }

    /// <summary>
    /// Per activity, the tag ids of its most recently created occurrence: what a new one starts with.
    /// An activity with no occurrences is missing from the map (it starts with all of its tags).
    /// </summary>
    internal static async Task<Dictionary<Guid, List<Guid>>> LastTagIdsAsync(LoomDbContext db, Guid userId, Guid? activityId = null)
    {
        var query = db.Occurrences.Where(o => o.UserId == userId && o.Activity.Kind == ActivityKind.activity);
        if (activityId.HasValue) query = query.Where(o => o.ActivityId == activityId.Value);

        // SQLite can't ORDER BY a DateTimeOffset, so the latest is picked in memory.
        var rows = await query.Select(o => new { o.Id, o.ActivityId, o.CreatedAt }).ToListAsync();
        var latestIds = rows.GroupBy(r => r.ActivityId).Select(g => g.MaxBy(r => r.CreatedAt)!.Id).ToList();
        if (latestIds.Count == 0) return [];

        return await db.Occurrences
            .Where(o => latestIds.Contains(o.Id))
            .Select(o => new { o.ActivityId, TagIds = o.Tags.Select(t => t.Id).ToList() })
            .ToDictionaryAsync(o => o.ActivityId, o => o.TagIds);
    }

    /// <summary>
    /// Occurrences per activity within the recent window, so pickers can offer the activities the
    /// user actually reaches for first. An occurrence counts from its start, falling back to its
    /// deadline and then to when it was created, so floating rows are not invisible here. "No date"
    /// todos are not counted: they say nothing about what the user schedules. There is no upper bound: something scheduled for tomorrow is still evidence the activity is in use.
    /// SQLite can't translate a DateTimeOffset range WHERE, so the window is applied in memory.
    /// </summary>
    private async Task<Dictionary<Guid, int>> RecentOccurrenceCountsAsync(Guid userId)
    {
        var since = DateTimeOffset.UtcNow.AddDays(-RecentWindowDays);
        var refs = await db.Occurrences
            .Where(o => o.UserId == userId && !o.IsNoDate)
            .Select(o => new { o.ActivityId, o.StartAt, o.EndAt, o.CreatedAt })
            .ToListAsync();

        return refs
            .Where(o => (o.StartAt ?? o.EndAt ?? o.CreatedAt) >= since)
            .GroupBy(o => o.ActivityId)
            .ToDictionary(g => g.Key, g => g.Count());
    }

    public async Task<Result<ActivityDto>> CreateAsync(Guid userId, CreateActivityRequest req)
    {
        var err = Validators.ValidateTitle(req.Title, "Title")
            ?? Validators.ValidateShortLabel(req.ShortLabel)
            ?? Validators.ValidateRepeat(req.RepeatEvery, req.RepeatUnit)
            ?? Validators.ValidateReminders(req.Reminders)
            ?? Validators.ValidatePlanLeadDays(req.PlanLeadDays)
            ?? (req.Subtasks ?? []).Select(t => Validators.ValidateTitle(t, "Title")).FirstOrDefault(e => e is not null);
        if (err is not null) return Result<ActivityDto>.Fail(err);

        var now = DateTimeOffset.UtcNow;
        // Children are ordered by CreatedAt, so each one gets a strictly increasing stamp.
        var a = new Activity
        {
            UserId = userId,
            Title = req.Title.Trim(),
            ShortLabel = Validators.NormalizeShortLabel(req.ShortLabel),
            RepeatEvery = req.RepeatEvery,
            RepeatUnit = req.RepeatUnit,
            ShowAsOverdue = req.ShowAsOverdue,
            Reminders = ReminderMath.Normalize(req.Reminders ?? []),
            PlanLeadDays = req.PlanLeadDays,
            NoSessionsNeeded = req.NoSessionsNeeded,
            Subtasks = (req.Subtasks ?? [])
                .Select((t, i) => new ActivitySubtask { Title = t.Trim(), CreatedAt = now.AddTicks(i) })
                .ToList(),
        };

        if (req.CategoryId.HasValue)
        {
            var cat = await db.Categories.FirstOrDefaultAsync(c => c.Id == req.CategoryId.Value && c.UserId == userId);
            if (cat is null) return Result<ActivityDto>.Fail(new Error(ErrorType.NotFound, "Category not found."));
            a.CategoryId = req.CategoryId.Value;
            a.Category = cat;
        }

        var goals = await ResolveGoalsAsync(db, userId, req.GoalIds);
        if (!goals.IsSuccess) return Result<ActivityDto>.Fail(goals.Error!);
        a.Goals = goals.Value!;

        var tags = await ResolveTagsAsync(db, userId, req.TagIds);
        if (!tags.IsSuccess) return Result<ActivityDto>.Fail(tags.Error!);
        a.Tags = tags.Value!;

        db.Activities.Add(a);
        await db.SaveChangesAsync();
        return Result<ActivityDto>.Success(ActivityDto.FromEntity(a));
    }

    public async Task<Result<ActivityDto>> UpdateAsync(Guid id, Guid userId, UpdateActivityRequest req)
    {
        var err = Validators.ValidateTitle(req.Title, "Title")
            ?? Validators.ValidateShortLabel(req.ShortLabel)
            ?? Validators.ValidateRepeat(req.RepeatEvery, req.RepeatUnit)
            ?? Validators.ValidateReminders(req.Reminders)
            ?? Validators.ValidatePlanLeadDays(req.PlanLeadDays);
        if (err is not null) return Result<ActivityDto>.Fail(err);

        var a = await db.Activities
            .Include(a => a.Category)
            .Include(a => a.Goals)
            .Include(a => a.Tags)
            .Include(a => a.Subtasks)
            .FirstOrDefaultAsync(a => a.Id == id && a.UserId == userId);
        if (a is null) return Result<ActivityDto>.Fail(new Error(ErrorType.NotFound, "Activity not found."));

        a.Title = req.Title.Trim();
        a.ShortLabel = Validators.NormalizeShortLabel(req.ShortLabel);
        a.RepeatEvery = req.RepeatEvery;
        a.RepeatUnit = req.RepeatUnit;
        a.ShowAsOverdue = req.ShowAsOverdue;
        a.Reminders = ReminderMath.Normalize(req.Reminders ?? []);
        a.PlanLeadDays = req.PlanLeadDays;
        a.NoSessionsNeeded = req.NoSessionsNeeded;

        if (req.CategoryId.HasValue)
        {
            var cat = await db.Categories.FirstOrDefaultAsync(c => c.Id == req.CategoryId.Value && c.UserId == userId);
            if (cat is null) return Result<ActivityDto>.Fail(new Error(ErrorType.NotFound, "Category not found."));
            a.CategoryId = req.CategoryId.Value;
            a.Category = cat;
        }
        else
        {
            a.CategoryId = null;
            a.Category = null;
        }

        var goals = await ResolveGoalsAsync(db, userId, req.GoalIds);
        if (!goals.IsSuccess) return Result<ActivityDto>.Fail(goals.Error!);
        SetGoals(a.Goals, goals.Value!);

        var tags = await ResolveTagsAsync(db, userId, req.TagIds);
        if (!tags.IsSuccess) return Result<ActivityDto>.Fail(tags.Error!);
        // Occurrences pick their tags from the activity's, so a tag leaving the list leaves them too.
        var removed = a.Tags.Where(t => tags.Value!.All(n => n.Id != t.Id)).Select(t => t.Id).ToList();
        if (removed.Count > 0)
        {
            var affected = await db.Occurrences
                .Include(o => o.Tags)
                .Where(o => o.ActivityId == a.Id && o.Tags.Any(t => removed.Contains(t.Id)))
                .ToListAsync();
            foreach (var o in affected) o.Tags.RemoveAll(t => removed.Contains(t.Id));
        }
        a.Tags.RemoveAll(t => removed.Contains(t.Id));
        foreach (var tag in tags.Value!)
            if (a.Tags.All(t => t.Id != tag.Id))
                a.Tags.Add(tag);

        await db.SaveChangesAsync();
        return Result<ActivityDto>.Success(ActivityDto.FromEntity(a));
    }

    internal static async Task<Result<List<Goal>>> ResolveGoalsAsync(LoomDbContext db, Guid userId, List<Guid>? goalIds)
    {
        var ids = (goalIds ?? []).Distinct().ToList();
        if (ids.Count == 0) return Result<List<Goal>>.Success([]);

        var goals = await db.Goals.Where(g => g.UserId == userId && ids.Contains(g.Id)).ToListAsync();
        return goals.Count == ids.Count
            ? Result<List<Goal>>.Success(goals)
            : Result<List<Goal>>.Fail(new Error(ErrorType.NotFound, "Goal not found."));
    }

    internal static async Task<Result<List<Tag>>> ResolveTagsAsync(LoomDbContext db, Guid userId, List<Guid>? tagIds)
    {
        var ids = (tagIds ?? []).Distinct().ToList();
        if (ids.Count == 0) return Result<List<Tag>>.Success([]);

        var tags = await db.Tags.Where(t => t.UserId == userId && ids.Contains(t.Id)).ToListAsync();
        return tags.Count == ids.Count
            ? Result<List<Tag>>.Success(tags)
            : Result<List<Tag>>.Fail(new Error(ErrorType.NotFound, "Tag not found."));
    }

    internal static void SetGoals(List<Goal> current, List<Goal> goals)
    {
        current.RemoveAll(g => goals.All(n => n.Id != g.Id));
        foreach (var goal in goals)
            if (current.All(g => g.Id != goal.Id))
                current.Add(goal);
    }

    public async Task<Result<ActivityDto>> SetArchivedAsync(Guid id, Guid userId, bool archived)
    {
        var a = await db.Activities
            .Include(a => a.Category)
            .Include(a => a.Goals)
            .Include(a => a.Tags)
            .Include(a => a.Subtasks)
            .FirstOrDefaultAsync(a => a.Id == id && a.UserId == userId && a.Kind == ActivityKind.activity);
        if (a is null) return Result<ActivityDto>.Fail(new Error(ErrorType.NotFound, "Activity not found."));

        a.IsArchived = archived;
        await db.SaveChangesAsync();
        return Result<ActivityDto>.Success(ActivityDto.FromEntity(a));
    }

    public async Task<Result> DeleteAsync(Guid id, Guid userId)
    {
        var a = await db.Activities.FirstOrDefaultAsync(a => a.Id == id && a.UserId == userId);
        if (a is null) return Result.Fail(new Error(ErrorType.NotFound, "Activity not found."));
        // Its occurrences go by cascade, so the deletes they owe are queued here.
        var occurrenceIds = await db.Occurrences.Where(o => o.ActivityId == id).Select(o => o.Id).ToListAsync();
        await WebhookOutbox.EnqueueRemovedAsync(db, occurrenceIds, DateTimeOffset.UtcNow);
        db.Activities.Remove(a);
        await db.SaveChangesAsync();
        return Result.Success();
    }
}
