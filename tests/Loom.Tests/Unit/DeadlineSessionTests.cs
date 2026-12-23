using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Enums;

namespace Loom.Tests.Unit;

public class DeadlineSessionTests : IDisposable
{
    private readonly TestContext _ctx = new();
    private static readonly DateTimeOffset Now = DateTimeOffset.UtcNow;

    public void Dispose() => _ctx.Dispose();

    private async Task<(Guid UserId, Guid ActivityId, Guid DeadlineId)> SetupAsync()
    {
        var user = new User { Username = "u" + Guid.NewGuid().ToString("N")[..8], PasswordHash = "x", Timezone = "UTC" };
        _ctx.Db.Users.Add(user);
        await _ctx.Db.SaveChangesAsync();
        var activity = (await _ctx.ActivityService.CreateAsync(user.Id, new CreateActivityRequest("Lab work", null))).Value!;
        var deadline = (await _ctx.OccurrenceService.CreateEventAsync(user.Id,
            new CreateEventRequest("Lab 3", null, null, Now.AddDays(6), null, false, false))).Value!;
        return (user.Id, activity.Id, deadline.Id);
    }

    private async Task<OccurrenceDto> AddSessionAsync(Guid userId, Guid activityId, Guid deadlineId, DateTimeOffset? startAt) =>
        (await _ctx.OccurrenceService.CreateAsync(userId, new CreateOccurrenceRequest(
            activityId, null, startAt, startAt?.AddHours(1), false, false, null, null, null, deadlineId))).Value!;

    [Fact]
    public async Task GetAsync_counts_only_sessions_still_ahead_of_the_deadline()
    {
        var (userId, activityId, deadlineId) = await SetupAsync();
        await AddSessionAsync(userId, activityId, deadlineId, Now.AddDays(-2));
        await AddSessionAsync(userId, activityId, deadlineId, Now.AddDays(9));
        var skipped = await AddSessionAsync(userId, activityId, deadlineId, Now.AddDays(1));
        await _ctx.OccurrenceService.SetStatusAsync(skipped.Id, userId, EventStatus.skipped);

        var none = (await _ctx.OccurrenceService.GetAsync(deadlineId, userId)).Value!;
        Assert.Equal(0, none.LinkedAheadCount);
        Assert.Null(none.NextLinkedAt);

        await AddSessionAsync(userId, activityId, deadlineId, Now.AddDays(4));
        var first = await AddSessionAsync(userId, activityId, deadlineId, Now.AddDays(2));

        var ahead = (await _ctx.OccurrenceService.GetAsync(deadlineId, userId)).Value!;
        Assert.Equal(2, ahead.LinkedAheadCount);
        Assert.Equal(first.StartAt, ahead.NextLinkedAt);
    }

    [Fact]
    public async Task GetAsync_ignores_a_session_starting_after_the_deadline_time()
    {
        var (userId, activityId, deadlineId) = await SetupAsync();
        await AddSessionAsync(userId, activityId, deadlineId, Now.AddDays(6).AddMinutes(1));

        var late = (await _ctx.OccurrenceService.GetAsync(deadlineId, userId)).Value!;
        Assert.Equal(0, late.LinkedAheadCount);

        await AddSessionAsync(userId, activityId, deadlineId, Now.AddDays(6).AddMinutes(-1));

        var early = (await _ctx.OccurrenceService.GetAsync(deadlineId, userId)).Value!;
        Assert.Equal(1, early.LinkedAheadCount);
    }

    [Fact]
    public async Task GetAsync_marks_a_done_session_as_recent_for_a_week()
    {
        var (userId, activityId, deadlineId) = await SetupAsync();
        var old = await AddSessionAsync(userId, activityId, deadlineId, Now.AddDays(-10));
        await _ctx.OccurrenceService.SetStatusAsync(old.Id, userId, EventStatus.done);

        var stale = (await _ctx.OccurrenceService.GetAsync(deadlineId, userId)).Value!;
        Assert.Equal(old.StartAt, stale.LastLinkedDoneAt);
        Assert.False(stale.LinkedDoneRecently);

        var recent = await AddSessionAsync(userId, activityId, deadlineId, Now.AddDays(-3));
        await _ctx.OccurrenceService.SetStatusAsync(recent.Id, userId, EventStatus.done);

        var fresh = (await _ctx.OccurrenceService.GetAsync(deadlineId, userId)).Value!;
        Assert.Equal(recent.StartAt, fresh.LastLinkedDoneAt);
        Assert.True(fresh.LinkedDoneRecently);
    }

    [Fact]
    public async Task GetAsync_counts_an_undated_session_without_a_next_date()
    {
        var (userId, activityId, deadlineId) = await SetupAsync();
        await AddSessionAsync(userId, activityId, deadlineId, null);

        var dto = (await _ctx.OccurrenceService.GetAsync(deadlineId, userId)).Value!;

        Assert.Equal(1, dto.LinkedAheadCount);
        Assert.Null(dto.NextLinkedAt);
    }

    [Fact]
    public async Task NoSessionsNeeded_is_saved_on_activities_and_events()
    {
        var (userId, activityId, deadlineId) = await SetupAsync();

        var activity = (await _ctx.ActivityService.UpdateAsync(activityId, userId,
            new UpdateActivityRequest("Lab work", null, NoSessionsNeeded: true))).Value!;
        var ev = (await _ctx.OccurrenceService.UpdateEventAsync(deadlineId, userId,
            new UpdateEventRequest("Lab 3", null, null, Now.AddDays(6), null, false, false, NoSessionsNeeded: true))).Value!;

        Assert.True(activity.NoSessionsNeeded);
        Assert.True(ev.Activity.NoSessionsNeeded);
    }
}
