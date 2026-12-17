using Loom.Core.Entities;
using Loom.Core.Enums;

namespace Loom.Core.Common;

/// <summary>The user's local-time context: IANA timezone plus the configurable day boundary.</summary>
public sealed record DayContext(TimeZoneInfo TimeZone, TimeOnly DayBoundary);

/// <summary>
/// Pure day-bucketing rules. All "which day is this?" and overdue decisions go through here
/// so the recommendation engine, DTO mapping, and (later) recurrence agree on what "today" means.
/// A day runs from the day boundary to the next day's boundary in the user's timezone.
/// </summary>
public static class DayMath
{
    public static TimeZoneInfo ResolveTimeZone(string? timezoneId)
    {
        if (string.IsNullOrWhiteSpace(timezoneId)) return TimeZoneInfo.Utc;
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById(timezoneId);
        }
        catch (TimeZoneNotFoundException)
        {
            return TimeZoneInfo.Utc;
        }
        catch (InvalidTimeZoneException)
        {
            return TimeZoneInfo.Utc;
        }
    }

    /// <summary>The local day an instant belongs to. Instants before the boundary belong to the previous day.</summary>
    public static DateOnly DayOf(DateTimeOffset instant, DayContext ctx)
    {
        var local = TimeZoneInfo.ConvertTime(instant, ctx.TimeZone);
        var date = DateOnly.FromDateTime(local.DateTime);
        return TimeOnly.FromDateTime(local.DateTime) < ctx.DayBoundary ? date.AddDays(-1) : date;
    }

    public static DateOnly Today(DayContext ctx, DateTimeOffset nowUtc) => DayOf(nowUtc, ctx);

    /// <summary>The instant at which the given day starts: the boundary time on that date.</summary>
    public static DateTimeOffset StartOfDay(DateOnly day, DayContext ctx) =>
        LocalToInstant(day.ToDateTime(ctx.DayBoundary), ctx.TimeZone);

    /// <summary>The instant at which the given day ends: the boundary time on the following date.</summary>
    public static DateTimeOffset EndOfDay(DateOnly day, DayContext ctx) =>
        LocalToInstant(day.AddDays(1).ToDateTime(ctx.DayBoundary), ctx.TimeZone);

    public static DateOnly LocalDate(DateTimeOffset instant, DayContext ctx) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(instant, ctx.TimeZone).DateTime);

    public static DateTimeOffset Midnight(DateOnly date, DayContext ctx) => AtLocalTime(date, TimeOnly.MinValue, ctx);

    public static DateTimeOffset AtLocalTime(DateOnly date, TimeOnly time, DayContext ctx) =>
        LocalToInstant(date.ToDateTime(time), ctx.TimeZone);

    public static DateTimeOffset AddLocalDays(DateTimeOffset instant, int days, DayContext ctx) =>
        LocalToInstant(TimeZoneInfo.ConvertTime(instant, ctx.TimeZone).DateTime.AddDays(days), ctx.TimeZone);

    /// <summary>
    /// A wall-clock time that a spring-forward transition skips never happens, so the boundary is the
    /// first instant that does: the end of the gap. (Using the pre-gap offset instead would land the
    /// boundary after the gap ends, and DayOf would disagree with it for the instants in between.)
    /// An ambiguous fall-back time resolves to its second occurrence, the standard offset.
    /// </summary>
    private static DateTimeOffset LocalToInstant(DateTime local, TimeZoneInfo tz)
    {
        while (tz.IsInvalidTime(local)) local = local.AddMinutes(1);
        return new DateTimeOffset(local, tz.GetUtcOffset(local));
    }

    /// <summary>An occurrence's day is the day it starts on. Floating occurrences have no day.</summary>
    public static DateOnly? OccurrenceDay(Occurrence o, DayContext ctx) =>
        o.StartAt.HasValue ? DayOf(o.StartAt.Value, ctx) : null;

    /// <summary>
    /// Overdue: pending, and either the end datetime has passed, or (start-only) the occurrence's day has ended.
    /// All-day occurrences are overdue when the calendar date has passed (ignoring day boundary).
    /// Floating occurrences are never overdue.
    /// </summary>
    public static bool IsOverdue(Occurrence o, DayContext ctx, DateTimeOffset nowUtc)
    {
        if (o.Status != EventStatus.pending) return false;
        if (o.IsPlanned) return false;
        if (o.StartAt is null) return false;
        if (o.EndAt.HasValue) return o.EndAt.Value < nowUtc;
        if (o.IsAllDay)
        {
            var occDate = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(o.StartAt.Value, ctx.TimeZone).DateTime);
            return occDate < Today(ctx, nowUtc);
        }
        return EndOfDay(DayOf(o.StartAt.Value, ctx), ctx) <= nowUtc;
    }

    /// <summary>
    /// A stage (dated subtask) of a pending occurrence, still unticked after its day. It never makes the
    /// occurrence itself behind or overdue: the occurrence's own date is untouched.
    /// </summary>
    public static bool IsStageMissed(OccurrenceSubtask s, Occurrence o, DayContext ctx, DateTimeOffset nowUtc) =>
        o.Status == EventStatus.pending && !s.IsDone && s.DueDate is { } due && due < Today(ctx, nowUtc);

    public static bool IsBehind(Occurrence o, DayContext ctx, DateTimeOffset nowUtc)
    {
        if (o.Status != EventStatus.pending) return false;
        if (o.IsAllDay && o.StartAt.HasValue)
        {
            var occDate = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(o.StartAt.Value, ctx.TimeZone).DateTime);
            return occDate < Today(ctx, nowUtc);
        }
        var reference = o.StartAt ?? o.EndAt;
        if (reference is null) return false;
        if (DayOf(reference.Value, ctx) < Today(ctx, nowUtc)) return true;
        return o.StartAt is null && o.EndAt!.Value < nowUtc;
    }
}
