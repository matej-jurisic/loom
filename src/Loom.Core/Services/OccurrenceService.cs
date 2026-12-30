using Microsoft.EntityFrameworkCore;
using Loom.Core.Common;
using Loom.Core.Data;
using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Enums;
using Loom.Core.Webhooks;

namespace Loom.Core.Services;

public class OccurrenceService(LoomDbContext db, UserSettingsService settings)
{
    private const string ArchivedMessage = "This activity is archived.";

    public async Task<Result<OccurrenceDto>> CreateAsync(Guid userId, CreateOccurrenceRequest req)
    {
        var err = ValidateOptionalTitle(req.Title)
            ?? ValidateWindowAndStartAt(req.StartAt, req.WindowStart)
            ?? Validators.ValidateDateRange(req.StartAt, req.EndAt)
            ?? ValidateNoDate(req.IsNoDate, req.StartAt ?? req.WindowStart, req.EndAt, req.IsAllDay, req.IsPlanned)
            ?? Validators.ValidateReminders(req.Reminders)
            ?? Validators.ValidatePlanLeadDays(req.PlanLeadDays)
            ?? ValidateSubtaskInputs(req.Subtasks);
        if (err is not null) return Result<OccurrenceDto>.Fail(err);

        var activity = await FindActivityAsync(req.ActivityId, userId);
        if (activity is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Activity not found."));
        if (req.DeadlineOccurrenceId is { } deadlineId)
        {
            var deadlineErr = await ValidateDeadlineAsync(userId, null, deadlineId, null);
            if (deadlineErr is not null) return Result<OccurrenceDto>.Fail(deadlineErr);
        }
        if (req.SourceOccurrenceId is { } sourceId)
        {
            var sourceErr = await ValidateSourceAsync(userId, null, sourceId);
            if (sourceErr is not null) return Result<OccurrenceDto>.Fail(sourceErr);
        }
        // An event's activity is a backing row owned by exactly one occurrence, so it is never a
        // target here: CreateEventAsync is the only thing allowed to attach one.
        if (activity.Kind == ActivityKind.@event)
            return Result<OccurrenceDto>.Fail(new Error(ErrorType.Validation,
                "An occurrence cannot be created on an event."));
        if (activity.IsArchived)
            return Result<OccurrenceDto>.Fail(new Error(ErrorType.Validation, ArchivedMessage));

        // No tag list given: start from the activity's latest occurrence, else all its tags.
        var tagIds = req.TagIds
            ?? (await ActivityService.LastTagIdsAsync(db, userId, activity.Id)).GetValueOrDefault(activity.Id)
            ?? activity.Tags.Select(t => t.Id).ToList();
        var tags = await ActivityService.ResolveTagsAsync(db, userId, tagIds);
        if (!tags.IsSuccess) return Result<OccurrenceDto>.Fail(tags.Error!);

        var goals = activity.Goals.ToList();
        if (req.GoalIds is not null)
        {
            var picked = await ActivityService.ResolveGoalsAsync(db, userId, req.GoalIds);
            if (!picked.IsSuccess) return Result<OccurrenceDto>.Fail(picked.Error!);
            goals = picked.Value!;
        }

        var o = new Occurrence
        {
            UserId = userId,
            ActivityId = activity.Id,
            Activity = activity,
            Title = string.IsNullOrWhiteSpace(req.Title) ? null : req.Title.Trim(),
            StartAt = req.StartAt,
            EndAt = req.EndAt,
            IsAllDay = req.IsAllDay,
            IsPlanned = req.IsPlanned,
            IsNoDate = req.IsNoDate,
            WindowStart = req.WindowStart,
            WindowEnd = req.WindowEnd,
            WindowDurationMinutes = req.WindowDurationMinutes,
            DeadlineOccurrenceId = req.DeadlineOccurrenceId,
            SourceOccurrenceId = req.SourceOccurrenceId,
            Reminders = ReminderMath.NormalizeOrNull(req.Reminders),
            PlanLeadDays = req.PlanLeadDays,
            Goals = goals,
            Tags = tags.Value!,
        };
        AddTagsToActivity(o);

        var subtaskCopies = req.Subtasks is null
            ? activity.Subtasks
                .OrderBy(s => s.CreatedAt)
                .Select(s => new OccurrenceSubtask { OccurrenceId = o.Id, Title = s.Title })
                .ToList()
            : NewSubtasks(o, req.Subtasks);

        db.Occurrences.Add(o);
        db.OccurrenceSubtasks.AddRange(subtaskCopies);
        o.Subtasks = subtaskCopies;

        await db.SaveChangesAsync();
        return Result<OccurrenceDto>.Success(await ToDtoAsync(o, userId));
    }

    public async Task<Result<OccurrenceDto>> GetAsync(Guid id, Guid userId)
    {
        var o = await WithFullIncludes()
            .AsNoTracking()
            .FirstOrDefaultAsync(o => o.Id == id && o.UserId == userId);
        if (o is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));
        return Result<OccurrenceDto>.Success(await ToDtoAsync(o, userId));
    }

    public async Task<List<OccurrenceDto>> ListAsync(
        Guid userId,
        EventStatus? status = null,
        DateTimeOffset? startFrom = null,
        DateTimeOffset? endBefore = null,
        bool floatingOnly = false,
        Guid? goalId = null,
        Guid? activityId = null,
        Guid? sourceId = null,
        bool undatedOnly = false,
        bool includeArchived = false)
    {
        var query = WithFullIncludes()
            .AsNoTracking()
            .AsSplitQuery()
            .Where(o => o.UserId == userId);

        if (status.HasValue) query = query.Where(o => o.Status == status.Value);
        // "No date" occurrences are floating in shape but stay off every surface this filter feeds
        // (the calendar's FLOAT row, the Daily Plan's Floating group).
        if (floatingOnly) query = query.Where(o => o.StartAt == null && o.EndAt == null && o.WindowStart == null && !o.IsAllDay && !o.IsNoDate
            && (!o.Goals.Any() || o.Goals.Any(g => g.Status != GoalStatus.bench)));
        if (floatingOnly && !includeArchived) query = query.Where(o => !o.IsArchived);
        if (goalId.HasValue) query = query.Where(o => o.Goals.Any(g => g.Id == goalId.Value));
        if (activityId.HasValue) query = query.Where(o => o.ActivityId == activityId.Value);
        if (sourceId.HasValue) query = query.Where(o => o.SourceOccurrenceId == sourceId.Value);
        // Floating and no-date alike, benched goals included: everything with no date to range over.
        if (undatedOnly) query = query.Where(o => o.StartAt == null && o.EndAt == null && o.WindowStart == null);

        // A ranged query never returns fully-floating (all-null anchor) occurrences: the exact
        // in-memory filter below always drops them. Excluding them in SQL is safe because it is a
        // pure null check. We cannot go further and date-bound the query itself: SQLite stores
        // DateTimeOffset as offset-bearing text, so EF cannot translate an instant-correct range
        // comparison (it throws), which is why the precise windowing stays in memory.
        if (!floatingOnly && (startFrom.HasValue || endBefore.HasValue))
            query = query.Where(o => o.WindowStart != null || o.StartAt != null || o.EndAt != null);

        var all = await query.ToListAsync();

        IEnumerable<Occurrence> occurrences = all;
        if (startFrom.HasValue || endBefore.HasValue)
        {
            occurrences = occurrences.Where(o =>
            {
                if (o.WindowStart is not null)
                {
                    var wStart = o.WindowStart.Value;
                    var wEnd = o.WindowEnd ?? o.WindowStart.Value;
                    return (!endBefore.HasValue || wStart < endBefore.Value)
                        && (!startFrom.HasValue || wEnd > startFrom.Value);
                }
                if (o.StartAt is not null && o.EndAt is not null)
                    return (!endBefore.HasValue || o.StartAt < endBefore.Value)
                        && (!startFrom.HasValue || o.EndAt > startFrom.Value);
                if (o.StartAt is not null)
                    return (!startFrom.HasValue || o.StartAt >= startFrom.Value)
                        && (!endBefore.HasValue || o.StartAt < endBefore.Value);
                if (o.EndAt is not null)
                    return (!startFrom.HasValue || o.EndAt >= startFrom.Value)
                        && (!endBefore.HasValue || o.EndAt < endBefore.Value);
                return false;
            });
        }

        var ctx = await settings.GetDayContextAsync(userId);
        var now = DateTimeOffset.UtcNow;
        var dtos = occurrences
            .OrderBy(o => o.StartAt ?? o.EndAt ?? DateTimeOffset.MaxValue)
            .ThenBy(o => o.CreatedAt)
            .Select(o => OccurrenceDto.FromEntity(o, ctx, now))
            .ToList();
        return await WithLinksAsync(dtos, userId, ctx, now);
    }

    public async Task<Result<OccurrenceDto>> PatchAsync(Guid id, Guid userId, PatchOccurrenceRequest req)
    {
        var err = (req.Title.IsSet ? ValidateOptionalTitle(req.Title.Value) : null)
            ?? (req.Notes.IsSet ? Validators.ValidateNotes(req.Notes.Value) : null)
            ?? ValidateSubtaskInputs(req.Subtasks)
            ?? (req.Reminders.IsSet ? Validators.ValidateReminders(req.Reminders.Value) : null)
            ?? (req.PlanLeadDays.IsSet ? Validators.ValidatePlanLeadDays(req.PlanLeadDays.Value) : null);
        if (err is not null) return Result<OccurrenceDto>.Fail(err);

        var o = await WithFullIncludes()
            .FirstOrDefaultAsync(o => o.Id == id && o.UserId == userId);
        if (o is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));

        var startAt = req.StartAt.IsSet ? req.StartAt.Value : o.StartAt;
        var endAt = req.EndAt.IsSet ? req.EndAt.Value : o.EndAt;
        var rangeErr = Validators.ValidateDateRange(startAt, endAt);
        if (rangeErr is not null) return Result<OccurrenceDto>.Fail(rangeErr);

        // Re-pointing at a different activity. The target must be activity-kind: an event's activity
        // is a backing row its occurrence owns outright, so nothing else may join it. An event may
        // leave its backing row (linking it to an activity after the fact); the row then has no
        // occurrence and is deleted with the save.
        Activity? orphanedBacking = null;
        if (req.ActivityId.Value is { } targetId && targetId != o.ActivityId)
        {
            var target = await FindActivityAsync(targetId, userId);
            if (target is null)
                return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Activity not found."));
            if (target.Kind == ActivityKind.@event)
                return Result<OccurrenceDto>.Fail(new Error(ErrorType.Validation,
                    "An occurrence cannot be moved onto an event."));
            if (target.IsArchived)
                return Result<OccurrenceDto>.Fail(new Error(ErrorType.Validation, ArchivedMessage));

            orphanedBacking = MoveToActivity(o, target);
        }

        if (req.Title.IsSet) o.Title = string.IsNullOrWhiteSpace(req.Title.Value) ? null : req.Title.Value.Trim();
        // A linked event carries its old title over as an override, unless it would only repeat
        // the activity's own.
        if (orphanedBacking is not null && string.Equals(o.Title, o.Activity.Title, StringComparison.OrdinalIgnoreCase))
            o.Title = null;
        if (req.Notes.IsSet) o.Notes = string.IsNullOrWhiteSpace(req.Notes.Value) ? null : req.Notes.Value.Trim();
        if (req.Reminders.IsSet) o.Reminders = ReminderMath.NormalizeOrNull(req.Reminders.Value);
        if (req.PlanLeadDays.IsSet) o.PlanLeadDays = req.PlanLeadDays.Value;
        o.StartAt = startAt;
        o.EndAt = endAt;
        if (req.IsAllDay.IsSet) o.IsAllDay = req.IsAllDay.Value;
        if (req.IsPlanned.IsSet) o.IsPlanned = req.IsPlanned.Value;
        // Giving a "no date" occurrence a date (or planning it) is what ends that state, so a patch
        // that does so without mentioning the flag clears it: scheduling and calendar drops need
        // not know about it. Asking for both at once is a contradiction and is rejected.
        if (req.IsNoDate.IsSet) o.IsNoDate = req.IsNoDate.Value;
        else if (o.StartAt is not null || o.EndAt is not null || o.IsAllDay || o.IsPlanned) o.IsNoDate = false;
        var noDateErr = ValidateNoDate(o.IsNoDate, o.StartAt, o.EndAt, o.IsAllDay, o.IsPlanned);
        if (noDateErr is not null) return Result<OccurrenceDto>.Fail(noDateErr);
        // Same shape as no date: an explicit archive must be floating, and giving it a date ends it.
        if (req.IsArchived.IsSet)
        {
            if (req.IsArchived.Value && !IsArchivable(o))
                return Result<OccurrenceDto>.Fail(new Error(ErrorType.Validation,
                    "Only an unplanned floating occurrence can be archived."));
            o.IsArchived = req.IsArchived.Value;
        }
        else if (!IsArchivable(o)) o.IsArchived = false;

        var linkErr = await ApplyDeadlineAsync(
            o, userId, req.DeadlineOccurrenceId.Value, clear: req.DeadlineOccurrenceId is { IsSet: true, Value: null });
        if (linkErr is not null) return Result<OccurrenceDto>.Fail(linkErr);

        if (req.SourceOccurrenceId.IsSet)
        {
            var sourceErr = await ApplySourceAsync(o, userId, req.SourceOccurrenceId.Value);
            if (sourceErr is not null) return Result<OccurrenceDto>.Fail(sourceErr);
        }

        var subtaskErr = ApplySubtasks(o, req.Subtasks);
        if (subtaskErr is not null) return Result<OccurrenceDto>.Fail(subtaskErr);

        if (req.GoalIds is not null)
        {
            var goals = await ActivityService.ResolveGoalsAsync(db, userId, req.GoalIds);
            if (!goals.IsSuccess) return Result<OccurrenceDto>.Fail(goals.Error!);
            ActivityService.SetGoals(o.Goals, goals.Value!);
        }

        var tagErr = await ApplyTagsAsync(o, userId, req.TagIds);
        if (tagErr is not null) return Result<OccurrenceDto>.Fail(tagErr);
        AddTagsToActivity(o);

        if (orphanedBacking is not null) db.Activities.Remove(orphanedBacking);

        await db.SaveChangesAsync();
        return Result<OccurrenceDto>.Success(await ToDtoAsync(o, userId));
    }

    /// <summary>
    /// Wipes the user's history: every occurrence, and every event (an event's activity is a
    /// backing row owned by its single occurrence, so it goes with it). Real activities, categories,
    /// and goals stay. With <paramref name="pastOnly"/>, only occurrences dated before
    /// today are removed; today, upcoming and undated (floating) ones are kept. Returns the number
    /// of occurrences removed.
    /// </summary>
    public async Task<int> ClearAllAsync(Guid userId, bool pastOnly = false)
    {
        var rows = await db.Occurrences
            .Where(o => o.UserId == userId)
            .Select(o => new { o.Id, o.ActivityId, o.StartAt, o.EndAt, IsEvent = o.Activity.Kind == ActivityKind.@event })
            .ToListAsync();

        if (pastOnly)
        {
            // Date filtering has to run in memory (SQLite can't compare DateTimeOffset).
            var ctx = await settings.GetDayContextAsync(userId);
            var today = DayMath.Today(ctx, DateTimeOffset.UtcNow);
            // Same reference as the calendar's DUE row: a deadline-only occurrence counts by its end.
            rows = rows.Where(o => (o.StartAt ?? o.EndAt) is { } at && DayMath.DayOf(at, ctx) < today).ToList();
        }

        await using var tx = await db.Database.BeginTransactionAsync();
        await WebhookOutbox.EnqueueRemovedAsync(db, rows.Select(o => o.Id).ToList(), DateTimeOffset.UtcNow);
        await db.SaveChangesAsync();
        // Deleting an event's activity cascades to its occurrence (and subtasks).
        foreach (var chunk in rows.Where(o => o.IsEvent).Select(o => o.ActivityId).Distinct().Chunk(500))
            await db.Activities.Where(a => chunk.Contains(a.Id)).ExecuteDeleteAsync();
        foreach (var chunk in rows.Select(o => o.Id).Chunk(500))
        {
            await db.OccurrenceSubtasks.Where(s => chunk.Contains(s.OccurrenceId)).ExecuteDeleteAsync();
            await db.ReminderDeliveries.Where(d => chunk.Contains(d.OccurrenceId)).ExecuteDeleteAsync();
            await db.Occurrences.Where(o => chunk.Contains(o.Id)).ExecuteDeleteAsync();
        }
        await tx.CommitAsync();
        return rows.Count;
    }

    /// <summary>
    /// Deletes an occurrence. With <paramref name="again"/>, first adds its "Do again" copy (the same one
    /// <see cref="RepeatAsync"/> would) and returns it; null when nothing was added.
    /// </summary>
    public async Task<Result<OccurrenceDto?>> DeleteAsync(Guid id, Guid userId, bool again = false)
    {
        var o = await db.Occurrences
            .Include(o => o.Activity)
            .Include(o => o.Goals)
            .Include(o => o.Tags)
            .FirstOrDefaultAsync(o => o.Id == id && o.UserId == userId);
        if (o is null) return Result<OccurrenceDto?>.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));

        await using var tx = await db.Database.BeginTransactionAsync();
        OccurrenceDto? copy = null;
        if (again && o.Activity.Kind == ActivityKind.activity)
        {
            var next = await NextCopyAsync(o, userId, o.IsPlanned);
            if (next.IsSuccess)
            {
                var created = await CreateAsync(userId, next.Value!);
                if (!created.IsSuccess) return Result<OccurrenceDto?>.Fail(created.Error!);
                copy = created.Value;
            }
            else if (next.Error!.Type != ErrorType.Conflict)
                return Result<OccurrenceDto?>.Fail(next.Error);
        }

        await WebhookOutbox.EnqueueRemovedAsync(db, [o.Id], DateTimeOffset.UtcNow);
        // For event-kind, delete the backing activity (cascade removes the occurrence).
        if (o.Activity.Kind == ActivityKind.@event)
            db.Activities.Remove(o.Activity);
        else
            db.Occurrences.Remove(o);

        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result<OccurrenceDto?>.Success(copy);
    }

    public async Task<Result<OccurrenceDto>> CreateEventAsync(Guid userId, CreateEventRequest req)
    {
        var err = Validators.ValidateTitle(req.Title, "Title")
            ?? Validators.ValidateDateRange(req.StartAt, req.EndAt)
            ?? ValidateNoDate(req.IsNoDate, req.StartAt, req.EndAt, req.IsAllDay, req.IsPlanned)
            ?? Validators.ValidateReminders(req.Reminders)
            ?? Validators.ValidatePlanLeadDays(req.PlanLeadDays)
            ?? ValidateSubtaskInputs(req.Subtasks);
        if (err is not null) return Result<OccurrenceDto>.Fail(err);

        var a = new Activity
        {
            UserId = userId,
            Title = req.Title.Trim(),
            Kind = ActivityKind.@event,
            NoSessionsNeeded = req.NoSessionsNeeded,
        };

        if (req.CategoryId.HasValue)
        {
            var cat = await db.Categories.FirstOrDefaultAsync(c => c.Id == req.CategoryId.Value && c.UserId == userId);
            if (cat is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Category not found."));
            a.CategoryId = req.CategoryId.Value;
            a.Category = cat;
        }

        var goals = await ActivityService.ResolveGoalsAsync(db, userId, req.GoalIds);
        if (!goals.IsSuccess) return Result<OccurrenceDto>.Fail(goals.Error!);

        var tags = await ActivityService.ResolveTagsAsync(db, userId, req.TagIds);
        if (!tags.IsSuccess) return Result<OccurrenceDto>.Fail(tags.Error!);

        if (req.DeadlineOccurrenceId is { } deadlineId)
        {
            var deadlineErr = await ValidateDeadlineAsync(userId, null, deadlineId, null);
            if (deadlineErr is not null) return Result<OccurrenceDto>.Fail(deadlineErr);
        }
        if (req.SourceOccurrenceId is { } sourceId)
        {
            var sourceErr = await ValidateSourceAsync(userId, null, sourceId);
            if (sourceErr is not null) return Result<OccurrenceDto>.Fail(sourceErr);
        }

        db.Activities.Add(a);

        var o = new Occurrence
        {
            UserId = userId,
            ActivityId = a.Id,
            Activity = a,
            StartAt = req.StartAt,
            EndAt = req.EndAt,
            IsAllDay = req.IsAllDay,
            IsPlanned = req.IsPlanned,
            IsNoDate = req.IsNoDate,
            DeadlineOccurrenceId = req.DeadlineOccurrenceId,
            SourceOccurrenceId = req.SourceOccurrenceId,
            Reminders = ReminderMath.NormalizeOrNull(req.Reminders),
            PlanLeadDays = req.PlanLeadDays,
            Goals = goals.Value!,
            Tags = tags.Value!,
        };
        db.Occurrences.Add(o);
        if (req.Subtasks is not null)
        {
            var subtasks = NewSubtasks(o, req.Subtasks);
            db.OccurrenceSubtasks.AddRange(subtasks);
            o.Subtasks = subtasks;
        }
        await db.SaveChangesAsync();
        return Result<OccurrenceDto>.Success(await ToDtoAsync(o, userId));
    }

    public async Task<Result<OccurrenceDto>> UpdateEventAsync(Guid id, Guid userId, UpdateEventRequest req)
    {
        var err = Validators.ValidateTitle(req.Title, "Title")
            ?? Validators.ValidateDateRange(req.StartAt, req.EndAt)
            ?? ValidateNoDate(req.IsNoDate, req.StartAt, req.EndAt, req.IsAllDay, req.IsPlanned)
            ?? ValidateSubtaskInputs(req.Subtasks)
            ?? Validators.ValidateReminders(req.Reminders)
            ?? Validators.ValidatePlanLeadDays(req.PlanLeadDays);
        if (err is not null) return Result<OccurrenceDto>.Fail(err);

        var o = await WithFullIncludes()
            .FirstOrDefaultAsync(o => o.Id == id && o.UserId == userId);
        if (o is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));
        if (o.Activity.Kind != ActivityKind.@event)
            return Result<OccurrenceDto>.Fail(new Error(ErrorType.Validation, "Use the standard update endpoint for activity-based occurrences."));

        o.Activity.Title = req.Title.Trim();
        o.Activity.NoSessionsNeeded = req.NoSessionsNeeded;

        if (req.CategoryId.HasValue)
        {
            var cat = await db.Categories.FirstOrDefaultAsync(c => c.Id == req.CategoryId.Value && c.UserId == userId);
            if (cat is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Category not found."));
            o.Activity.CategoryId = req.CategoryId.Value;
            o.Activity.Category = cat;
        }
        else
        {
            o.Activity.CategoryId = null;
            o.Activity.Category = null;
        }

        var goals = await ActivityService.ResolveGoalsAsync(db, userId, req.GoalIds);
        if (!goals.IsSuccess) return Result<OccurrenceDto>.Fail(goals.Error!);
        ActivityService.SetGoals(o.Goals, goals.Value!);

        o.StartAt = req.StartAt;
        o.EndAt = req.EndAt;
        o.IsAllDay = req.IsAllDay;
        o.IsPlanned = req.IsPlanned;
        o.IsNoDate = req.IsNoDate;
        if (!IsArchivable(o)) o.IsArchived = false;
        o.Reminders = ReminderMath.NormalizeOrNull(req.Reminders);
        o.PlanLeadDays = req.PlanLeadDays;

        var linkErr = await ApplyDeadlineAsync(o, userId, req.DeadlineOccurrenceId, req.ClearDeadline);
        if (linkErr is not null) return Result<OccurrenceDto>.Fail(linkErr);

        var sourceErr = await ApplySourceAsync(o, userId, req.SourceOccurrenceId);
        if (sourceErr is not null) return Result<OccurrenceDto>.Fail(sourceErr);

        var subtaskErr = ApplySubtasks(o, req.Subtasks);
        if (subtaskErr is not null) return Result<OccurrenceDto>.Fail(subtaskErr);

        var tagErr = await ApplyTagsAsync(o, userId, req.TagIds);
        if (tagErr is not null) return Result<OccurrenceDto>.Fail(tagErr);

        await db.SaveChangesAsync();
        return Result<OccurrenceDto>.Success(await ToDtoAsync(o, userId));
    }

    /// <summary>
    /// Points an occurrence at another activity and returns the event backing row left without an
    /// occurrence, if any, for the caller to delete. An event's title lives on that row, so it is
    /// carried over as an override.
    /// </summary>
    private static Activity? MoveToActivity(Occurrence o, Activity target)
    {
        Activity? orphaned = null;
        if (o.Activity.Kind == ActivityKind.@event)
        {
            orphaned = o.Activity;
            o.Title ??= orphaned.Title;
        }
        o.ActivityId = target.Id;
        o.Activity = target;
        return orphaned;
    }

    public const int MaxBulkEdit = 2000;

    /// <summary>Changes the activity, goals or tags of many occurrences in one save: all of them or none.</summary>
    public async Task<Result> BulkEditAsync(Guid userId, BulkEditOccurrencesRequest req)
    {
        var ids = (req.OccurrenceIds ?? []).Distinct().ToList();
        if (ids.Count == 0) return Result.Fail(new Error(ErrorType.Validation, "Nothing selected."));
        if (ids.Count > MaxBulkEdit)
            return Result.Fail(new Error(ErrorType.Validation, $"At most {MaxBulkEdit} occurrences can be edited at once."));
        if (req.ActivityId is null && req.Goals is null && req.Tags is null)
            return Result.Fail(new Error(ErrorType.Validation, "Nothing to change."));
        if (new[] { req.Goals, req.Tags }.Any(e => e is not null && !Enum.IsDefined(e.Mode)))
            return Result.Fail(new Error(ErrorType.Validation, "Unknown edit mode."));

        Activity? target = null;
        if (req.ActivityId is { } targetId)
        {
            target = await FindActivityAsync(targetId, userId);
            if (target is null) return Result.Fail(new Error(ErrorType.NotFound, "Activity not found."));
            if (target.Kind == ActivityKind.@event)
                return Result.Fail(new Error(ErrorType.Validation, "An occurrence cannot be moved onto an event."));
            if (target.IsArchived) return Result.Fail(new Error(ErrorType.Validation, ArchivedMessage));
        }
        var goals = await ActivityService.ResolveGoalsAsync(db, userId, req.Goals?.Ids);
        if (!goals.IsSuccess) return Result.Fail(goals.Error!);
        var tags = await ActivityService.ResolveTagsAsync(db, userId, req.Tags?.Ids);
        if (!tags.IsSuccess) return Result.Fail(tags.Error!);

        var rows = await WithFullIncludes()
            .AsSplitQuery()
            .Where(o => o.UserId == userId && ids.Contains(o.Id))
            .ToListAsync();
        if (rows.Count != ids.Count) return Result.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));

        foreach (var o in rows)
        {
            if (target is not null && o.ActivityId != target.Id)
            {
                if (MoveToActivity(o, target) is { } orphaned) db.Activities.Remove(orphaned);
                if (string.Equals(o.Title, target.Title, StringComparison.OrdinalIgnoreCase)) o.Title = null;
                if (o.Goals.Count == 0) o.Goals.AddRange(target.Goals);
            }
            if (req.Goals is not null) ApplySetEdit(o.Goals, req.Goals.Mode, goals.Value!, g => g.Id);
            if (req.Tags is not null) ApplySetEdit(o.Tags, req.Tags.Mode, tags.Value!, t => t.Id);
            AddTagsToActivity(o);
        }

        await db.SaveChangesAsync();
        return Result.Success();
    }

    private static void ApplySetEdit<T>(List<T> current, BulkEditMode mode, List<T> picked, Func<T, Guid> idOf)
    {
        var ids = picked.Select(idOf).ToHashSet();
        if (mode == BulkEditMode.remove) { current.RemoveAll(x => ids.Contains(idOf(x))); return; }
        if (mode == BulkEditMode.replace) current.RemoveAll(x => !ids.Contains(idOf(x)));
        foreach (var item in picked)
            if (current.All(x => idOf(x) != idOf(item)))
                current.Add(item);
    }

    public const int MaxReorder = 2000;

    /// <summary>
    /// Puts the given occurrences in this order without moving them past anything else: they trade
    /// the sort positions they already hold, and the unranked ones take fresh positions after every
    /// ranked occurrence. Other lists that show some of them keep their place relative to the rest.
    /// </summary>
    public async Task<Result> ReorderAsync(Guid userId, ReorderOccurrencesRequest req)
    {
        var ids = req.OccurrenceIds ?? [];
        if (ids.Count == 0)
            return Result.Fail(new Error(ErrorType.Validation, "Nothing to reorder."));
        if (ids.Count > MaxReorder)
            return Result.Fail(new Error(ErrorType.Validation, $"At most {MaxReorder} occurrences can be reordered at once."));
        if (ids.Distinct().Count() != ids.Count)
            return Result.Fail(new Error(ErrorType.Validation, "An occurrence can only appear once."));

        var rows = await db.Occurrences
            .Where(o => o.UserId == userId && ids.Contains(o.Id))
            .ToDictionaryAsync(o => o.Id);
        if (rows.Count != ids.Count)
            return Result.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));

        var next = (await db.Occurrences.Where(o => o.UserId == userId).MaxAsync(o => o.SortOrder) ?? -1) + 1;
        var slots = rows.Values.Where(o => o.SortOrder is not null).Select(o => o.SortOrder!.Value).ToList();
        slots.AddRange(Enumerable.Range(next, ids.Count - slots.Count));
        slots.Sort();

        for (var i = 0; i < ids.Count; i++) rows[ids[i]].SortOrder = slots[i];
        await db.SaveChangesAsync();
        return Result.Success();
    }

    public async Task<Result<OccurrenceDto>> SetStatusAsync(Guid id, Guid userId, EventStatus status)
    {
        var o = await WithFullIncludes()
            .FirstOrDefaultAsync(o => o.Id == id && o.UserId == userId);
        if (o is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));
        var wasDone = o.Status == EventStatus.done;
        o.Status = status;
        if (status == EventStatus.done) o.IsPlanned = false;
        if (!wasDone && status == EventStatus.done)
            await WebhookOutbox.EnqueueCompletedAsync(db, o, DateTimeOffset.UtcNow);
        else if (wasDone && status != EventStatus.done)
            await WebhookOutbox.EnqueueRemovedAsync(db, [o.Id], DateTimeOffset.UtcNow);
        await db.SaveChangesAsync();
        return Result<OccurrenceDto>.Success(await ToDtoAsync(o, userId));
    }

    public async Task<Result<OccurrenceDto>> RepeatAsync(Guid id, Guid userId, RepeatOccurrenceRequest req)
    {
        var source = await db.Occurrences
            .AsNoTracking()
            .Include(o => o.Activity)
            .Include(o => o.Goals)
            .Include(o => o.Tags)
            .FirstOrDefaultAsync(o => o.Id == id && o.UserId == userId);
        if (source is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));
        if (source.Status == EventStatus.pending)
            return Result<OccurrenceDto>.Fail(new Error(ErrorType.Validation, "Only a completed or skipped occurrence can be repeated."));

        var next = await NextCopyAsync(source, userId, req.IsPlanned);
        return next.IsSuccess ? await CreateAsync(userId, next.Value!) : Result<OccurrenceDto>.Fail(next.Error!);
    }

    /// <summary>The "Do again" copy of <paramref name="source"/>, one repeat gap on from its day and after today.</summary>
    private async Task<Result<CreateOccurrenceRequest>> NextCopyAsync(Occurrence source, Guid userId, bool isPlannedReq)
    {
        if (source.Activity.Kind == ActivityKind.@event || source.Activity.RepeatEvery is not { } every)
            return Result<CreateOccurrenceRequest>.Fail(new Error(ErrorType.Validation, "This activity has no repeat interval."));
        if (source.Activity.IsArchived)
            return Result<CreateOccurrenceRequest>.Fail(new Error(ErrorType.Validation, ArchivedMessage));

        var ctx = await settings.GetDayContextAsync(userId);
        var today = DayMath.Today(ctx, DateTimeOffset.UtcNow);

        var unit = source.Activity.RepeatUnit;
        DateTimeOffset? startAt = DayMath.Midnight(RepeatMath.Step(today, 1, every, unit), ctx);
        DateTimeOffset? endAt = null;
        var isAllDay = true;
        var isPlanned = true;

        if ((source.StartAt ?? source.EndAt) is { } anchor)
        {
            var from = AnchorDay(anchor, source.IsAllDay, ctx);
            var shift = RepeatMath.Next(from, today, every, unit).DayNumber - from.DayNumber;
            startAt = source.StartAt.HasValue ? DayMath.AddLocalDays(source.StartAt.Value, shift, ctx) : null;
            endAt = source.EndAt.HasValue ? DayMath.AddLocalDays(source.EndAt.Value, shift, ctx) : null;
            if (!source.IsAllDay && startAt.HasValue && endAt.HasValue)
                endAt = startAt + (source.EndAt!.Value - source.StartAt!.Value);
            isAllDay = source.IsAllDay;
            isPlanned = isPlannedReq;
        }

        var copyDay = AnchorDay((startAt ?? endAt)!.Value, isAllDay, ctx);
        var pending = await db.Occurrences
            .AsNoTracking()
            .Where(o => o.UserId == userId && o.ActivityId == source.ActivityId && o.Status == EventStatus.pending
                && o.Id != source.Id)
            .Select(o => new { o.StartAt, o.EndAt, o.IsAllDay, GoalIds = o.Goals.Select(g => g.Id).ToList() })
            .ToListAsync();
        // One activity can serve several goals (a Lecture for each course), each repeating on its own.
        var goalIds = source.Goals.Select(g => g.Id).ToHashSet();
        if (pending.Any(o => goalIds.SetEquals(o.GoalIds) && (o.StartAt ?? o.EndAt) is { } at && AnchorDay(at, o.IsAllDay, ctx) == copyDay))
            return Result<CreateOccurrenceRequest>.Fail(new Error(ErrorType.Conflict, "The next occurrence is already there."));

        var deadlineId = source.DeadlineOccurrenceId;
        if (deadlineId.HasValue && !await db.Occurrences.AnyAsync(o =>
                o.Id == deadlineId.Value && o.UserId == userId && o.Status == EventStatus.pending))
            deadlineId = null;

        return Result<CreateOccurrenceRequest>.Success(new CreateOccurrenceRequest(
            source.ActivityId, source.Title, startAt, endAt, isAllDay, isPlanned, null, null, null, deadlineId,
            TagIds: source.Tags.Select(t => t.Id).ToList(), Reminders: source.Reminders,
            SourceOccurrenceId: source.SourceOccurrenceId, PlanLeadDays: source.PlanLeadDays,
            GoalIds: goalIds.ToList()));
    }

    private static DateOnly AnchorDay(DateTimeOffset at, bool isAllDay, DayContext ctx) =>
        isAllDay ? DayMath.LocalDate(at, ctx) : DayMath.DayOf(at, ctx);

    public async Task<Result<OccurrenceDto>> ToggleSubtaskAsync(Guid id, Guid subtaskId, Guid userId)
    {
        var o = await WithFullIncludes()
            .FirstOrDefaultAsync(o => o.Id == id && o.UserId == userId);
        if (o is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));

        var subtask = o.Subtasks.FirstOrDefault(s => s.Id == subtaskId);
        if (subtask is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Subtask not found."));

        subtask.IsDone = !subtask.IsDone;
        await db.SaveChangesAsync();
        return Result<OccurrenceDto>.Success(await ToDtoAsync(o, userId));
    }

    public async Task<Result<OccurrenceDto>> CreateSubtaskAsync(Guid id, Guid userId, CreateOccurrenceSubtaskRequest req)
    {
        var err = Validators.ValidateTitle(req.Title, "Title") ?? Validators.ValidatePlanLeadDays(req.PlanLeadDays);
        if (err is not null) return Result<OccurrenceDto>.Fail(err);

        var o = await WithFullIncludes()
            .FirstOrDefaultAsync(o => o.Id == id && o.UserId == userId);
        if (o is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));

        // Explicit Add forces the Added state (the pre-set Guid key would otherwise make
        // change detection treat it as an existing row); fixup then puts it into o.Subtasks.
        var subtask = new OccurrenceSubtask { OccurrenceId = id, Title = req.Title.Trim(), DueDate = req.DueDate, PlanLeadDays = req.DueDate is null ? null : req.PlanLeadDays };
        db.OccurrenceSubtasks.Add(subtask);
        await db.SaveChangesAsync();
        return Result<OccurrenceDto>.Success(await ToDtoAsync(o, userId));
    }

    public async Task<Result<OccurrenceDto>> UpdateSubtaskAsync(Guid id, Guid subtaskId, Guid userId, UpdateOccurrenceSubtaskRequest req)
    {
        var err = Validators.ValidateTitle(req.Title, "Title") ?? Validators.ValidatePlanLeadDays(req.PlanLeadDays);
        if (err is not null) return Result<OccurrenceDto>.Fail(err);

        var o = await WithFullIncludes()
            .FirstOrDefaultAsync(o => o.Id == id && o.UserId == userId);
        if (o is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));

        var subtask = o.Subtasks.FirstOrDefault(s => s.Id == subtaskId);
        if (subtask is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Subtask not found."));

        subtask.Title = req.Title.Trim();
        subtask.DueDate = req.DueDate;
        subtask.PlanLeadDays = req.DueDate is null ? null : req.PlanLeadDays;
        await db.SaveChangesAsync();
        return Result<OccurrenceDto>.Success(await ToDtoAsync(o, userId));
    }

    public async Task<Result<OccurrenceDto>> DeleteSubtaskAsync(Guid id, Guid subtaskId, Guid userId)
    {
        var o = await WithFullIncludes()
            .FirstOrDefaultAsync(o => o.Id == id && o.UserId == userId);
        if (o is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Occurrence not found."));

        var subtask = o.Subtasks.FirstOrDefault(s => s.Id == subtaskId);
        if (subtask is null) return Result<OccurrenceDto>.Fail(new Error(ErrorType.NotFound, "Subtask not found."));

        o.Subtasks.Remove(subtask);
        db.OccurrenceSubtasks.Remove(subtask);
        await db.SaveChangesAsync();
        return Result<OccurrenceDto>.Success(await ToDtoAsync(o, userId));
    }

    private async Task<OccurrenceDto> ToDtoAsync(Occurrence o, Guid userId)
    {
        var ctx = await settings.GetDayContextAsync(userId);
        var now = DateTimeOffset.UtcNow;
        var dto = OccurrenceDto.FromEntity(o, ctx, now);
        return (await WithLinksAsync([dto], userId, ctx, now))[0];
    }

    // How long a done session keeps a deadline from counting as having none.
    private const int RecentSessionDays = 7;

    private async Task<List<OccurrenceDto>> WithLinksAsync(List<OccurrenceDto> dtos, Guid userId, DayContext ctx, DateTimeOffset now)
    {
        var links = await db.Occurrences
            .AsNoTracking()
            .Where(o => o.UserId == userId && (o.DeadlineOccurrenceId != null || o.SourceOccurrenceId != null))
            .Select(o => new { o.DeadlineOccurrenceId, o.SourceOccurrenceId, o.Status, o.StartAt, o.EndAt, o.IsAllDay })
            .ToListAsync();

        var today = DayMath.Today(ctx, now);
        var pendingSessions = links
            .Where(l => l.DeadlineOccurrenceId != null && l.Status == EventStatus.pending)
            .ToLookup(l => l.DeadlineOccurrenceId!.Value, l => (At: l.StartAt ?? l.EndAt, l.IsAllDay));
        var doneSessions = links
            .Where(l => l.DeadlineOccurrenceId != null && l.Status == EventStatus.done)
            .ToLookup(l => l.DeadlineOccurrenceId!.Value, l => (At: l.StartAt ?? l.EndAt, l.IsAllDay));

        var stats = links
            .Where(l => l.DeadlineOccurrenceId != null && l.Status == EventStatus.done)
            .GroupBy(l => l.DeadlineOccurrenceId!.Value)
            .ToDictionary(
                g => g.Key,
                g => (Count: g.Count(), Minutes: g.Sum(l => LinkedMinutes(l.StartAt, l.EndAt))));

        var linkedCounts = links
            .Where(l => l.DeadlineOccurrenceId != null)
            .GroupBy(l => l.DeadlineOccurrenceId!.Value)
            .ToDictionary(g => g.Key, g => g.Count());

        var followUps = links
            .Where(l => l.SourceOccurrenceId != null)
            .GroupBy(l => l.SourceOccurrenceId!.Value)
            .ToDictionary(
                g => g.Key,
                g => (
                    Count: g.Count(),
                    Done: g.Count(l => l.Status == EventStatus.done),
                    Minutes: g.Where(l => l.Status == EventStatus.done).Sum(l => LinkedMinutes(l.StartAt, l.EndAt))));

        var targetIds = dtos.Where(d => d.DeadlineOccurrenceId.HasValue)
            .Select(d => d.DeadlineOccurrenceId!.Value)
            .Concat(dtos.Where(d => d.SourceOccurrenceId.HasValue).Select(d => d.SourceOccurrenceId!.Value))
            .Distinct()
            .ToList();
        var refs = targetIds.Count == 0
            ? []
            : (await db.Occurrences
                .AsNoTracking()
                .Include(o => o.Activity)
                .Where(o => o.UserId == userId && targetIds.Contains(o.Id))
                .ToListAsync())
                .ToDictionary(o => o.Id, OccurrenceRefDto.FromEntity);

        return dtos.Select(d =>
        {
            var deadline = d.DeadlineOccurrenceId is { } id && refs.TryGetValue(id, out var r) ? r : null;
            var source = d.SourceOccurrenceId is { } sid && refs.TryGetValue(sid, out var sr) ? sr : null;
            var linked = stats.TryGetValue(d.Id, out var s) ? s : default;
            var follow = followUps.TryGetValue(d.Id, out var f) ? f : default;
            var due = d.StartAt ?? d.EndAt;
            DateOnly? deadlineDay = due is { } dl ? AnchorDay(dl, d.IsAllDay, ctx) : null;
            // All-day on either side has no time to compare, so the day alone decides.
            bool BeforeDeadline(DateTimeOffset at, bool isAllDay) =>
                (deadlineDay is null || AnchorDay(at, isAllDay, ctx) <= deadlineDay)
                && (due is null || d.IsAllDay || isAllDay || at < due);
            var ahead = pendingSessions[d.Id]
                .Where(p => p.At is not { } at || (AnchorDay(at, p.IsAllDay, ctx) >= today && BeforeDeadline(at, p.IsAllDay)))
                .ToList();
            var lastDone = doneSessions[d.Id]
                .Where(p => p.At is { } at && BeforeDeadline(at, p.IsAllDay))
                .OrderByDescending(p => p.At)
                .FirstOrDefault();
            return d with
            {
                LinkedAheadCount = ahead.Count,
                NextLinkedAt = ahead.Min(p => p.At),
                LastLinkedDoneAt = lastDone.At,
                LinkedDoneRecently = lastDone.At is { } last
                    && AnchorDay(last, lastDone.IsAllDay, ctx) >= today.AddDays(-RecentSessionDays),
                Deadline = deadline,
                LinkedDoneCount = linked.Count,
                LinkedDoneMinutes = linked.Minutes,
                Source = source,
                FollowUpCount = follow.Count,
                FollowUpDoneCount = follow.Done,
                FollowUpDoneMinutes = follow.Minutes,
                LinkedCount = linkedCounts.GetValueOrDefault(d.Id),
            };
        }).ToList();
    }

    private static int LinkedMinutes(DateTimeOffset? startAt, DateTimeOffset? endAt)
    {
        if (!startAt.HasValue || !endAt.HasValue) return 0;
        return Math.Max(0, (int)(endAt.Value - startAt.Value).TotalMinutes);
    }

    private async Task<Error?> ApplyDeadlineAsync(Occurrence o, Guid userId, Guid? targetId, bool clear)
    {
        if (clear)
        {
            o.DeadlineOccurrenceId = null;
            return null;
        }
        if (targetId is not { } id || id == o.DeadlineOccurrenceId) return null;

        var err = await ValidateDeadlineAsync(userId, o.Id, id, o.DeadlineOccurrenceId);
        if (err is not null) return err;
        o.DeadlineOccurrenceId = id;
        return null;
    }

    private async Task<Error?> ApplySourceAsync(Occurrence o, Guid userId, Guid? sourceId)
    {
        if (sourceId == o.SourceOccurrenceId) return null;
        if (sourceId is { } id)
        {
            var err = await ValidateSourceAsync(userId, o.Id, id);
            if (err is not null) return err;
        }
        o.SourceOccurrenceId = sourceId;
        return null;
    }

    // One level only: the source must not follow up on anything itself, and an occurrence that
    // already has follow-ups cannot become one. That rules out loops without walking a chain.
    private async Task<Error?> ValidateSourceAsync(Guid userId, Guid? selfId, Guid sourceId)
    {
        if (sourceId == selfId)
            return new Error(ErrorType.Validation, "An occurrence cannot follow up on itself.");

        var source = await db.Occurrences
            .AsNoTracking()
            .Where(o => o.Id == sourceId && o.UserId == userId)
            .Select(o => new { o.SourceOccurrenceId })
            .FirstOrDefaultAsync();
        if (source is null) return new Error(ErrorType.NotFound, "Occurrence to follow up on not found.");
        if (source.SourceOccurrenceId is not null)
            return new Error(ErrorType.Validation, "That occurrence is itself a follow-up.");
        if (selfId is { } self && await db.Occurrences.AnyAsync(o => o.SourceOccurrenceId == self))
            return new Error(ErrorType.Validation, "An occurrence with follow-ups cannot be a follow-up.");
        return null;
    }

    private async Task<Error?> ValidateDeadlineAsync(Guid userId, Guid? selfId, Guid targetId, Guid? currentId)
    {
        if (targetId == selfId)
            return new Error(ErrorType.Validation, "An occurrence cannot be its own deadline.");

        var target = await db.Occurrences
            .AsNoTracking()
            .Where(o => o.Id == targetId && o.UserId == userId)
            .Select(o => new { o.Status, o.DeadlineOccurrenceId, o.StartAt, o.EndAt, IsEvent = o.Activity.Kind == ActivityKind.@event })
            .FirstOrDefaultAsync();
        if (target is null) return new Error(ErrorType.NotFound, "Deadline not found.");
        // Due shape: exactly one of start/end, the same test as the Daily Plan's Deadlines section.
        if (!target.IsEvent && (target.StartAt is null) == (target.EndAt is null))
            return new Error(ErrorType.Validation, "A deadline must be an event or a Due occurrence.");
        if (target.Status != EventStatus.pending && targetId != currentId)
            return new Error(ErrorType.Validation, "A deadline must be pending.");

        var next = target.DeadlineOccurrenceId;
        for (var hops = 0; selfId.HasValue && next.HasValue && hops < 100; hops++)
        {
            if (next == selfId)
                return new Error(ErrorType.Validation, "That link would make the deadlines loop.");
            next = await db.Occurrences
                .AsNoTracking()
                .Where(o => o.Id == next.Value)
                .Select(o => o.DeadlineOccurrenceId)
                .FirstOrDefaultAsync();
        }
        return null;
    }

    /// <summary>
    /// The activity an occurrence hangs off, with everything <see cref="ToDtoAsync"/> needs loaded.
    /// Shared by create and by re-pointing, so both paths return an equally complete DTO.
    /// </summary>
    private Task<Activity?> FindActivityAsync(Guid activityId, Guid userId) =>
        db.Activities
            .Include(a => a.Category)
            .Include(a => a.Goals)
            .Include(a => a.Tags)
            .Include(a => a.Subtasks)
            .FirstOrDefaultAsync(a => a.Id == activityId && a.UserId == userId);

    private IQueryable<Occurrence> WithFullIncludes() =>
        db.Occurrences
            .Include(o => o.Activity).ThenInclude(a => a.Category)
            .Include(o => o.Activity).ThenInclude(a => a.Goals)
            .Include(o => o.Activity).ThenInclude(a => a.Tags)
            .Include(o => o.Activity).ThenInclude(a => a.Subtasks)
            .Include(o => o.Subtasks)
            .Include(o => o.Goals)
            .Include(o => o.Tags);

    private static Error? ValidateSubtaskInputs(List<OccurrenceSubtaskInput>? inputs)
    {
        if (inputs is null) return null;
        foreach (var input in inputs)
        {
            var err = Validators.ValidateTitle(input.Title, "Subtask title")
                ?? Validators.ValidatePlanLeadDays(input.PlanLeadDays);
            if (err is not null) return err;
        }
        return null;
    }

    // A new occurrence's checklist from create input. Created in order a millisecond apart, since
    // subtasks are listed by CreatedAt.
    private static List<OccurrenceSubtask> NewSubtasks(Occurrence o, List<OccurrenceSubtaskInput> inputs)
    {
        var now = DateTimeOffset.UtcNow;
        return inputs
            .Select((input, i) => new OccurrenceSubtask
            {
                OccurrenceId = o.Id,
                Title = input.Title.Trim(),
                DueDate = input.DueDate,
                PlanLeadDays = input.DueDate is null ? null : input.PlanLeadDays,
                CreatedAt = now.AddMilliseconds(i),
            })
            .ToList();
    }

    // Reconciles the occurrence's subtasks with the full set from the request:
    // known ids are kept (title and stage date updated, IsDone preserved), missing ids are deleted,
    // null-id entries are created. A null list leaves subtasks untouched.
    private Error? ApplySubtasks(Occurrence o, List<OccurrenceSubtaskInput>? inputs)
    {
        if (inputs is null) return null;

        var existing = o.Subtasks.ToDictionary(s => s.Id);
        var keptIds = inputs.Where(i => i.Id.HasValue).Select(i => i.Id!.Value).ToHashSet();

        if (!keptIds.All(existing.ContainsKey))
            return new Error(ErrorType.NotFound, "Subtask not found.");

        foreach (var removed in o.Subtasks.Where(s => !keptIds.Contains(s.Id)).ToList())
        {
            o.Subtasks.Remove(removed);
            db.OccurrenceSubtasks.Remove(removed);
        }

        foreach (var input in inputs)
        {
            if (input.Id.HasValue)
            {
                existing[input.Id.Value].Title = input.Title.Trim();
                existing[input.Id.Value].DueDate = input.DueDate;
                existing[input.Id.Value].PlanLeadDays = input.DueDate is null ? null : input.PlanLeadDays;
            }
            else
                // Explicit Add forces the Added state (the pre-set Guid key would otherwise
                // make change detection treat it as an existing row); fixup adds it to o.Subtasks.
                db.OccurrenceSubtasks.Add(new OccurrenceSubtask { OccurrenceId = o.Id, Title = input.Title.Trim(), DueDate = input.DueDate, PlanLeadDays = input.DueDate is null ? null : input.PlanLeadDays });
        }

        return null;
    }

    private async Task<Error?> ApplyTagsAsync(Occurrence o, Guid userId, List<Guid>? tagIds)
    {
        if (tagIds is null) return null;

        var tags = await ActivityService.ResolveTagsAsync(db, userId, tagIds);
        if (!tags.IsSuccess) return tags.Error;

        o.Tags.RemoveAll(t => tags.Value!.All(n => n.Id != t.Id));
        foreach (var tag in tags.Value!)
            if (o.Tags.All(t => t.Id != tag.Id))
                o.Tags.Add(tag);
        return null;
    }

    /// <summary>
    /// An occurrence's tags are picked from its activity's list, so a tag it carries that the list
    /// lacks (newly created, or brought along when re-pointing) joins the list. An event's backing
    /// activity keeps no list: its tags live on the occurrence alone.
    /// </summary>
    private static void AddTagsToActivity(Occurrence o)
    {
        if (o.Activity.Kind == ActivityKind.@event) return;
        foreach (var tag in o.Tags)
            if (o.Activity.Tags.All(t => t.Id != tag.Id))
                o.Activity.Tags.Add(tag);
    }

    private static Error? ValidateWindowAndStartAt(DateTimeOffset? startAt, DateTimeOffset? windowStart) =>
        startAt.HasValue && windowStart.HasValue
            ? new Error(ErrorType.Validation, "StartAt and WindowStart cannot both be set.")
            : null;

    // "No date" is a floating occurrence that is deliberately kept off the calendar and the plan,
    // so it cannot also carry a date or be planned (planned means committed to, only missing a time).
    private static bool IsArchivable(Occurrence o) =>
        o.StartAt is null && o.EndAt is null && o.WindowStart is null && !o.IsAllDay && !o.IsPlanned && !o.IsNoDate;

    private static Error? ValidateNoDate(bool isNoDate, DateTimeOffset? startAt, DateTimeOffset? endAt, bool isAllDay, bool isPlanned) =>
        isNoDate && (startAt.HasValue || endAt.HasValue || isAllDay || isPlanned)
            ? new Error(ErrorType.Validation, "An occurrence with no date cannot have a start, an end, or be all-day or planned.")
            : null;

    private static Error? ValidateOptionalTitle(string? title) =>
        !string.IsNullOrWhiteSpace(title) && title.Length > 255
            ? new Error(ErrorType.Validation, "Title cannot exceed 255 characters.")
            : null;
}
