using Loom.Core.Common;
using Loom.Core.Entities;
using Loom.Core.Enums;

namespace Loom.Core.Dtos;

// Auth
public sealed record UserDto(Guid Id, string Username, string Timezone)
{
    public static UserDto FromEntity(User u) => new(u.Id, u.Username, u.Timezone);
}

public sealed record AuthResult(string AccessToken, UserDto User, string RefreshToken, DateTimeOffset RefreshTokenExpiry);

public sealed record RegisterRequest(string Username, string Password, string Timezone);
public sealed record LoginRequest(string Username, string Password);

// Shared summaries
public sealed record CategorySummaryDto(Guid Id, string Name, string Color, string? Icon)
{
    public static CategorySummaryDto FromEntity(Entities.Category c) => new(c.Id, c.Name, c.Color, c.Icon);
}

public sealed record GoalSummaryDto(Guid Id, string Title, string Status, string Kind, string? Color, string? Icon)
{
    public static GoalSummaryDto FromEntity(Goal g) => new(g.Id, g.Title, g.Status.ToString(), g.Kind.ToString(), g.Color, g.Icon);

    public static List<GoalSummaryDto> FromEntities(IEnumerable<Goal> goals) =>
        goals.OrderBy(g => g.Status).ThenBy(g => g.Title).Select(FromEntity).ToList();
}

public sealed record TagDto(Guid Id, string Name)
{
    public static TagDto FromEntity(Tag t) => new(t.Id, t.Name);
}

public sealed record CreateTagRequest(string Name);
public sealed record UpdateTagRequest(string Name);

// Lists — saved filter presets of the Occurrences page; the client does the filtering.
public sealed record OccurrenceListDto(
    Guid Id, string Name, string Status, string? Category, string? Tag, string? Goal, string? Deadline,
    string? Search, string? GroupBy, List<string>? Sort, bool IsPinned)
{
    public static OccurrenceListDto FromEntity(OccurrenceList l) =>
        new(l.Id, l.Name, l.Status, l.Category, l.Tag, l.Goal, l.Deadline, l.Search, l.GroupBy, l.Sort?.Split(',').ToList(),
            l.IsPinned);
}

public sealed record SaveOccurrenceListRequest(
    string Name, string? Status, string? Category, string? Tag, string? Goal, string? Search, string? GroupBy,
    List<string>? Sort = null, string? Deadline = null);

public sealed record PinOccurrenceListRequest(bool Pinned);

// Every list of the user, top to bottom.
public sealed record ReorderOccurrenceListsRequest(List<Guid> ListIds);

// Activities
public sealed record ActivityDto(
    Guid Id,
    Guid UserId,
    string Title,
    Guid? CategoryId,
    string Kind,
    DateTimeOffset CreatedAt,
    CategorySummaryDto? Category,
    List<GoalSummaryDto> Goals,
    List<TagDto> Tags,
    List<ActivitySubtaskDto> Subtasks,
    int? RepeatEvery,
    string RepeatUnit,
    bool ShowAsOverdue,
    List<int> Reminders,
    string? ShortLabel,
    bool IsArchived,
    // How many occurrences this activity has in the recent window (see ActivityService.RecentWindowDays).
    // Only the list endpoint fills it; single-activity responses leave it at 0.
    int RecentOccurrenceCount = 0,
    // The tags a new occurrence starts with: its latest occurrence's, or all of the activity's.
    // Only the list endpoint fills it.
    List<Guid>? DefaultTagIds = null,
    int? PlanLeadDays = null,
    // How many timed start-to-end occurrences it has ever had (the calendar palette lists those
    // with two or more). Only the list endpoint fills it.
    int TimedSpanCount = 0,
    bool NoSessionsNeeded = false,
    // The distinct sets of open goals its occurrences carry, latest first (the calendar palette steps
    // through them). Only the list endpoint fills it.
    List<List<GoalSummaryDto>>? UsedGoalSets = null)
{
    public static ActivityDto FromEntity(Activity a, int recentOccurrenceCount = 0, List<Guid>? defaultTagIds = null, int timedSpanCount = 0, List<List<GoalSummaryDto>>? usedGoalSets = null) => new(
        a.Id, a.UserId, a.Title, a.CategoryId, a.Kind.ToString(), a.CreatedAt,
        a.Category is not null ? CategorySummaryDto.FromEntity(a.Category) : null,
        GoalSummaryDto.FromEntities(a.Goals),
        a.Tags.OrderBy(t => t.Name).Select(TagDto.FromEntity).ToList(),
        a.Subtasks.OrderBy(s => s.CreatedAt).Select(ActivitySubtaskDto.FromEntity).ToList(),
        a.RepeatEvery,
        a.RepeatUnit.ToString(),
        a.ShowAsOverdue,
        a.Reminders,
        a.ShortLabel,
        a.IsArchived,
        recentOccurrenceCount,
        defaultTagIds,
        a.PlanLeadDays,
        timedSpanCount,
        a.NoSessionsNeeded,
        usedGoalSets);
}

public sealed record CreateActivityRequest(string Title, Guid? CategoryId, List<Guid>? GoalIds = null, int? RepeatEvery = null, List<Guid>? TagIds = null, bool ShowAsOverdue = true, List<int>? Reminders = null, List<string>? Subtasks = null, string? ShortLabel = null, RepeatUnit RepeatUnit = RepeatUnit.day, int? PlanLeadDays = null, bool NoSessionsNeeded = false);
public sealed record SetActivityArchivedRequest(bool Archived);
public sealed record UpdateActivityRequest(string Title, Guid? CategoryId, List<Guid>? GoalIds = null, int? RepeatEvery = null, List<Guid>? TagIds = null, bool ShowAsOverdue = true, List<int>? Reminders = null, string? ShortLabel = null, RepeatUnit RepeatUnit = RepeatUnit.day, int? PlanLeadDays = null, bool NoSessionsNeeded = false);

// Activity subtasks (template)
public sealed record ActivitySubtaskDto(Guid Id, Guid ActivityId, string Title, DateTimeOffset CreatedAt)
{
    public static ActivitySubtaskDto FromEntity(ActivitySubtask s) => new(s.Id, s.ActivityId, s.Title, s.CreatedAt);
}

public sealed record CreateActivitySubtaskRequest(string Title);
public sealed record UpdateActivitySubtaskRequest(string Title);
// Pending occurrences that would gain (GET) or gained (POST) template subtasks.
public sealed record ApplySubtasksDto(int OccurrenceCount);

/// <summary>The occurrences of one list section, top to bottom, after a drag.</summary>
public sealed record ReorderOccurrencesRequest(List<Guid> OccurrenceIds);

// Occurrence subtasks (per-occurrence copy)
// IsMissed: a stage of a pending occurrence, unticked after its day. Server-decided like IsBehind.
public sealed record OccurrenceSubtaskDto(Guid Id, Guid OccurrenceId, string Title, bool IsDone, DateOnly? DueDate, int? PlanLeadDays, DateTimeOffset CreatedAt, bool IsMissed = false)
{
    public static OccurrenceSubtaskDto FromEntity(OccurrenceSubtask s) => new(s.Id, s.OccurrenceId, s.Title, s.IsDone, s.DueDate, s.PlanLeadDays, s.CreatedAt);
}

public sealed record CreateOccurrenceSubtaskRequest(string Title, DateOnly? DueDate = null, int? PlanLeadDays = null);
public sealed record UpdateOccurrenceSubtaskRequest(string Title, DateOnly? DueDate = null, int? PlanLeadDays = null);

// Full-set subtask input for occurrence updates: Id set = keep existing (IsDone preserved),
// Id null = create new. Existing subtasks missing from the list are deleted. Null list = leave untouched.
public sealed record OccurrenceSubtaskInput(Guid? Id, string Title, DateOnly? DueDate = null, int? PlanLeadDays = null);

public sealed record CreateEventRequest(
    string Title,
    Guid? CategoryId,
    List<Guid>? GoalIds,
    DateTimeOffset? StartAt,
    DateTimeOffset? EndAt,
    bool IsAllDay,
    bool IsPlanned,
    Guid? DeadlineOccurrenceId = null,
    bool IsNoDate = false,
    List<Guid>? TagIds = null,
    List<int>? Reminders = null,
    Guid? SourceOccurrenceId = null,
    int? PlanLeadDays = null,
    List<OccurrenceSubtaskInput>? Subtasks = null,
    bool NoSessionsNeeded = false);

// A full replace: an omitted SourceOccurrenceId clears the follow-up link.
public sealed record UpdateEventRequest(
    string Title,
    Guid? CategoryId,
    List<Guid>? GoalIds,
    DateTimeOffset? StartAt,
    DateTimeOffset? EndAt,
    bool IsAllDay,
    bool IsPlanned,
    List<OccurrenceSubtaskInput>? Subtasks = null,
    Guid? DeadlineOccurrenceId = null,
    bool ClearDeadline = false,
    bool IsNoDate = false,
    List<Guid>? TagIds = null,
    List<int>? Reminders = null,
    Guid? SourceOccurrenceId = null,
    int? PlanLeadDays = null,
    bool NoSessionsNeeded = false);

// Occurrences
public sealed record OccurrenceDto(
    Guid Id,
    Guid UserId,
    Guid ActivityId,
    string? Title,
    string? Notes,
    string EffectiveTitle,
    DateTimeOffset? StartAt,
    DateTimeOffset? EndAt,
    string Status,
    DateTimeOffset CreatedAt,
    bool IsOverdue,
    bool IsAllDay,
    bool IsPlanned,
    DateTimeOffset? WindowStart,
    DateTimeOffset? WindowEnd,
    int? WindowDurationMinutes,
    List<OccurrenceSubtaskDto> Subtasks,
    List<GoalSummaryDto> Goals,
    List<TagDto> Tags,
    ActivityDto Activity,
    Guid? DeadlineOccurrenceId = null,
    OccurrenceRefDto? Deadline = null,
    int LinkedDoneCount = 0,
    int LinkedDoneMinutes = 0,
    bool IsBehind = false,
    bool IsNoDate = false,
    // The occurrence's own reminders: null inherits the activity's. EffectiveReminders is what fires.
    List<int>? Reminders = null,
    List<int>? EffectiveReminders = null,
    int? SortOrder = null,
    Guid? SourceOccurrenceId = null,
    OccurrenceRefDto? Source = null,
    int FollowUpCount = 0,
    int FollowUpDoneCount = 0,
    int FollowUpDoneMinutes = 0,
    // Every occurrence whose deadline link points here, whatever its status.
    int LinkedCount = 0,
    // The occurrence's own lead time: null inherits the activity's.
    int? PlanLeadDays = null,
    bool IsArchived = false,
    int LinkedAheadCount = 0,
    DateTimeOffset? NextLinkedAt = null,
    // Done sessions dated before the deadline: the latest one, and whether it is within the last week.
    DateTimeOffset? LastLinkedDoneAt = null,
    bool LinkedDoneRecently = false)
{
    public static OccurrenceDto FromEntity(Occurrence o, DayContext ctx, DateTimeOffset nowUtc) => new(
        o.Id, o.UserId, o.ActivityId, o.Title, o.Notes,
        o.Title ?? o.Activity.Title,
        o.StartAt, o.EndAt,
        o.Status.ToString(), o.CreatedAt,
        o.Activity.ShowAsOverdue && DayMath.IsOverdue(o, ctx, nowUtc),
        o.IsAllDay,
        o.IsPlanned,
        o.WindowStart, o.WindowEnd, o.WindowDurationMinutes,
        o.Subtasks.OrderBy(s => s.DueDate is null).ThenBy(s => s.DueDate).ThenBy(s => s.CreatedAt).Select(s => OccurrenceSubtaskDto.FromEntity(s) with
        {
            IsMissed = o.Activity.ShowAsOverdue && DayMath.IsStageMissed(s, o, ctx, nowUtc),
        }).ToList(),
        GoalSummaryDto.FromEntities(o.Goals),
        o.Tags.OrderBy(t => t.Name).Select(TagDto.FromEntity).ToList(),
        ActivityDto.FromEntity(o.Activity),
        o.DeadlineOccurrenceId,
        IsBehind: o.Activity.ShowAsOverdue && DayMath.IsBehind(o, ctx, nowUtc),
        IsNoDate: o.IsNoDate,
        Reminders: o.Reminders,
        EffectiveReminders: ReminderMath.Effective(o),
        SortOrder: o.SortOrder,
        SourceOccurrenceId: o.SourceOccurrenceId,
        PlanLeadDays: o.PlanLeadDays,
        IsArchived: o.IsArchived);
}

// A linked occurrence as another one shows it: the deadline target, or the follow-up source.
public sealed record OccurrenceRefDto(
    Guid Id,
    string EffectiveTitle,
    DateTimeOffset? StartAt,
    DateTimeOffset? EndAt,
    bool IsAllDay,
    string Status)
{
    public static OccurrenceRefDto FromEntity(Occurrence d) => new(
        d.Id, d.Title ?? d.Activity.Title, d.StartAt, d.EndAt, d.IsAllDay, d.Status.ToString());
}

public sealed record CreateOccurrenceRequest(
    Guid ActivityId,
    string? Title,
    DateTimeOffset? StartAt,
    DateTimeOffset? EndAt,
    bool IsAllDay,
    bool IsPlanned,
    DateTimeOffset? WindowStart,
    DateTimeOffset? WindowEnd,
    int? WindowDurationMinutes,
    Guid? DeadlineOccurrenceId = null,
    bool IsNoDate = false,
    List<Guid>? TagIds = null,
    List<int>? Reminders = null,
    Guid? SourceOccurrenceId = null,
    int? PlanLeadDays = null,
    // Null copies the activity's template; a list is the whole checklist (ids ignored).
    List<OccurrenceSubtaskInput>? Subtasks = null,
    // Null starts from the activity's goals; a list, even an empty one, replaces them.
    List<Guid>? GoalIds = null);

public sealed record PatchOccurrenceRequest(
    Optional<Guid?> ActivityId = default,
    Optional<string?> Title = default,
    Optional<DateTimeOffset?> StartAt = default,
    Optional<DateTimeOffset?> EndAt = default,
    Optional<bool> IsAllDay = default,
    Optional<bool> IsPlanned = default,
    Optional<Guid?> DeadlineOccurrenceId = default,
    List<OccurrenceSubtaskInput>? Subtasks = null,
    Optional<string?> Notes = default,
    Optional<bool> IsNoDate = default,
    List<Guid>? TagIds = null,
    Optional<List<int>?> Reminders = default,
    Optional<Guid?> SourceOccurrenceId = default,
    Optional<int?> PlanLeadDays = default,
    Optional<bool> IsArchived = default,
    List<Guid>? GoalIds = null);

/// <summary>One change applied to many occurrences at once. Whatever is null stays as it is.</summary>
public sealed record BulkEditOccurrencesRequest(
    List<Guid> OccurrenceIds, Guid? ActivityId = null, BulkSetEdit? Goals = null, BulkSetEdit? Tags = null);

public sealed record BulkSetEdit(BulkEditMode Mode, List<Guid> Ids);

public sealed record RegisterPushDeviceRequest(string Token);

public sealed record SetOccurrenceStatusRequest(EventStatus Status);
public sealed record RepeatOccurrenceRequest(bool IsPlanned = false);

// Goals
public sealed record GoalOccurrenceStats(int Done, int Skipped, int Pending);

/// <summary>One day of a goal's history. Days with nothing on them are not sent.</summary>
public sealed record GoalHeatmapDay(DateOnly Date, int Done, int Skipped);

/// <summary>
/// Trailing window of per-day done/skipped counts for a goal. <c>Start</c> and <c>End</c>
/// are days in the user's timezone offset by the day boundary, so the client lays the grid out from
/// them rather than recomputing "today" locally.
/// </summary>
public sealed record GoalHeatmap(DateOnly Start, DateOnly End, List<GoalHeatmapDay> Days);

public sealed record GoalDto(
    Guid Id,
    Guid UserId,
    string Title,
    string? Description,
    string? Notes,
    string Status,
    string Kind,
    DateOnly? EndDate,
    string? Color,
    string? Icon,
    DateTimeOffset CreatedAt,
    GoalOccurrenceStats? OccurrenceStats = null,
    DateTimeOffset? LastOccurrenceAt = null,
    GoalHeatmap? Heatmap = null,
    int? DaysSinceLastOccurrence = null,
    // EndDate minus the user's today: 0 on the last day, negative once it has passed.
    int? DaysUntilEnd = null)
{
    public static GoalDto FromEntity(
        Goal g,
        GoalOccurrenceStats? stats = null,
        DateTimeOffset? lastOccurrenceAt = null,
        GoalHeatmap? heatmap = null,
        int? daysSinceLastOccurrence = null,
        int? daysUntilEnd = null) => new(
        g.Id, g.UserId, g.Title, g.Description, g.Notes,
        g.Status.ToString(), g.Kind.ToString(), g.EndDate, g.Color, g.Icon, g.CreatedAt,
        stats, lastOccurrenceAt, heatmap, daysSinceLastOccurrence, daysUntilEnd);
}

public sealed record CreateGoalRequest(
    string Title, string? Description, string? Notes = null,
    GoalKind Kind = GoalKind.goal, DateOnly? EndDate = null, string? Color = null, string? Icon = null);
public sealed record UpdateGoalRequest(
    string Title, string? Description, string? Notes = null,
    GoalKind Kind = GoalKind.goal, DateOnly? EndDate = null, string? Color = null, string? Icon = null);
public sealed record SetGoalStatusRequest(GoalStatus Status);

// Categories
public sealed record CategoryDto(Guid Id, Guid UserId, string Name, string Color, string? Icon, DateTimeOffset CreatedAt)
{
    public static CategoryDto FromEntity(Entities.Category c) => new(c.Id, c.UserId, c.Name, c.Color, c.Icon, c.CreatedAt);
}

public sealed record CreateCategoryRequest(string Name, string Color, string? Icon);
public sealed record UpdateCategoryRequest(string Name, string Color, string? Icon);

// Insights — server-side day bucketing; floating occurrences (no StartAt) are excluded.
// Time = EndAt-StartAt when both set, else 0.
//
// Every stat here sums only what the user chose to log. Nothing divides by the length of a day or
// reads meaning into unlogged time: the app does not assume the calendar is complete, so a stat that
// needed it to be would simply be wrong.
public sealed record InsightsActivityDto(Guid ActivityId, string Title, string? CategoryColor, int TimeMinutes, int Count);

public sealed record InsightsCategoryDto(Guid? CategoryId, string? Name, string? Color, string? Icon, int Done, int TimeMinutes);

public sealed record InsightsGoalDto(Guid GoalId, string Title, string? Color, string? Icon, int Done, int TimeMinutes, int Skipped = 0);

public sealed record InsightsTagDto(Guid TagId, string Name, int Done, int TimeMinutes);

public sealed record InsightsSummaryDto(int TimeMinutes, int Done, int ActiveDays, int PreviousTimeMinutes, int PreviousDone);

public sealed record InsightsDto(
    InsightsSummaryDto Summary,
    List<InsightsActivityDto> Activities,
    List<InsightsCategoryDto> Categories,
    List<InsightsGoalDto> Goals,
    List<InsightsTagDto> Tags);

// Export — flat JSON snapshot of all user data, meant for external analysis.
// Not a backup format: there is no import path and the shape may change freely.
public sealed record ExportOccurrenceDto(
    Guid Id,
    Guid ActivityId,
    string Title,
    string? Notes,
    string Status,
    DateTimeOffset? StartAt,
    DateTimeOffset? EndAt,
    bool IsAllDay,
    bool IsPlanned,
    DateTimeOffset? WindowStart,
    DateTimeOffset? WindowEnd,
    int? WindowDurationMinutes,
    DateTimeOffset CreatedAt,
    List<OccurrenceSubtaskDto> Subtasks,
    Guid? DeadlineOccurrenceId,
    bool IsNoDate,
    List<GoalSummaryDto> Goals,
    List<TagDto> Tags,
    Guid? SourceOccurrenceId)
{
    public static ExportOccurrenceDto FromEntity(Occurrence o) => new(
        o.Id, o.ActivityId, o.Title ?? o.Activity.Title, o.Notes, o.Status.ToString(),
        o.StartAt, o.EndAt, o.IsAllDay, o.IsPlanned,
        o.WindowStart, o.WindowEnd, o.WindowDurationMinutes, o.CreatedAt,
        o.Subtasks.OrderBy(s => s.CreatedAt).Select(OccurrenceSubtaskDto.FromEntity).ToList(),
        o.DeadlineOccurrenceId,
        o.IsNoDate,
        GoalSummaryDto.FromEntities(o.Goals),
        o.Tags.OrderBy(t => t.Name).Select(TagDto.FromEntity).ToList(),
        o.SourceOccurrenceId);
}

public sealed record ExportDto(
    DateTimeOffset ExportedAt,
    UserDto User,
    UserSettingsDto Settings,
    List<CategoryDto> Categories,
    List<TagDto> Tags,
    List<GoalDto> Goals,
    List<ActivityDto> Activities,
    List<ExportOccurrenceDto> Occurrences);

// UserSettings
public sealed record UserSettingsDto(
    Guid UserId, int MaxFocusGoals, string DayBoundaryTime, string Timezone, string CalendarColorBy,
    string? DailyDigestTime = null, int? DeadlineHorizonDays = null)
{
    public static UserSettingsDto FromEntity(UserSettings us, string timezone) => new(
        us.UserId, us.MaxFocusGoals, us.DayBoundaryTime.ToString("HH:mm"), timezone, us.CalendarColorBy.ToString(),
        us.DailyDigestTime?.ToString("HH:mm"), us.DeadlineHorizonDays);
}

// CalendarColorBy null keeps the stored value, so a client that predates it can still save settings.
// DailyDigestTime absent keeps it, an explicit null turns the digest off.
// DeadlineHorizonDays absent keeps it, an explicit null shows every upcoming deadline.
public sealed record UpdateUserSettingsRequest(
    int MaxFocusGoals, string DayBoundaryTime, string Timezone, CalendarColorBy? CalendarColorBy = null,
    Optional<string?> DailyDigestTime = default, Optional<int?> DeadlineHorizonDays = default);

// Webhooks. The secret is write-only: it never comes back. On update a blank secret keeps the stored one.
public sealed record WebhookSubscriptionDto(
    Guid Id, string Name, string Url,
    List<Guid> CategoryIds, List<Guid> GoalIds, List<Guid> ActivityIds, List<Guid> TagIds,
    int PendingCount, int FailedCount, string? LastError, DateTimeOffset? LastDeliveredAt, DateTimeOffset CreatedAt);

public sealed record SaveWebhookSubscriptionRequest(
    string Name, string Url, string? Secret,
    List<Guid>? CategoryIds, List<Guid>? GoalIds, List<Guid>? ActivityIds, List<Guid>? TagIds);

public sealed record WebhookTestResultDto(bool Ok, string? Error);
