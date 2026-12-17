using Loom.Core.Common;
using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Enums;
using Loom.Core.Notifications;
using Loom.Core.Services;

namespace Loom.Tests.Unit;

public class StageTests : IDisposable
{
    private readonly TestContext _ctx = new();
    private readonly FakePushSender _sender = new();
    private readonly NotificationService _notifications;

    private static readonly DayContext Utc = new(TimeZoneInfo.Utc, TimeOnly.MinValue);

    public StageTests() =>
        _notifications = new NotificationService(_ctx.Db, _ctx.UserSettingsService, _sender);

    public void Dispose() => _ctx.Dispose();

    private sealed class FakePushSender : IPushSender
    {
        public List<PushMessage> Sent { get; } = [];
        public bool IsConfigured => true;

        public Task<PushSendResult> SendAsync(string token, PushMessage message, CancellationToken ct = default)
        {
            Sent.Add(message);
            return Task.FromResult(PushSendResult.Ok);
        }
    }

    private static Occurrence Deadline(params OccurrenceSubtask[] stages) => new()
    {
        Status = EventStatus.pending,
        StartAt = DateTimeOffset.Parse("2026-06-15T12:00:00Z"),
        Subtasks = [.. stages],
    };

    private static readonly DateTimeOffset Now = DateTimeOffset.Parse("2026-04-16T10:00:00Z");

    private static bool Missed(Occurrence o) => o.Subtasks.Any(s => DayMath.IsStageMissed(s, o, Utc, Now));

    [Fact]
    public void IsStageMissed_unticked_stage_before_today_is_missed_without_making_the_occurrence_behind()
    {
        var o = Deadline(new OccurrenceSubtask { Title = "Draft", DueDate = new DateOnly(2026, 4, 15) });

        Assert.True(Missed(o));
        Assert.False(DayMath.IsBehind(o, Utc, Now));
        Assert.False(DayMath.IsOverdue(o, Utc, Now));
    }

    [Fact]
    public void IsStageMissed_stage_due_today_ticked_or_undated_is_not_missed()
    {
        Assert.False(Missed(Deadline(new OccurrenceSubtask { Title = "a", DueDate = new DateOnly(2026, 4, 16) })));
        Assert.False(Missed(Deadline(new OccurrenceSubtask { Title = "b", DueDate = new DateOnly(2026, 4, 1), IsDone = true })));
        Assert.False(Missed(Deadline(new OccurrenceSubtask { Title = "c" })));
    }

    [Fact]
    public void IsStageMissed_done_occurrence_has_no_missed_stages()
    {
        var o = Deadline(new OccurrenceSubtask { Title = "Draft", DueDate = new DateOnly(2026, 4, 1) });
        o.Status = EventStatus.done;

        Assert.False(Missed(o));
    }

    [Fact]
    public async Task Dto_flags_missed_stages()
    {
        var (userId, occ) = await SetupAsync();
        var dto = (await _ctx.OccurrenceService.CreateSubtaskAsync(occ.Id, userId,
            new CreateOccurrenceSubtaskRequest("Outline", new DateOnly(2000, 1, 1)))).Value!;

        Assert.True(Assert.Single(dto.Subtasks).IsMissed);
        Assert.False(dto.IsBehind);
    }

    private async Task<(Guid UserId, OccurrenceDto Occurrence)> SetupAsync()
    {
        var user = new User { Username = "u" + Guid.NewGuid().ToString("N")[..8], PasswordHash = "x", Timezone = "UTC" };
        _ctx.Db.Users.Add(user);
        await _ctx.Db.SaveChangesAsync();
        var activity = (await _ctx.ActivityService.CreateAsync(user.Id, new CreateActivityRequest("Thesis", null))).Value!;
        var occ = (await _ctx.OccurrenceService.CreateAsync(user.Id, new CreateOccurrenceRequest(
            activity.Id, "Submit thesis", DateTimeOffset.Parse("2099-06-15T12:00:00Z"), null, false, false, null, null, null))).Value!;
        return (user.Id, occ);
    }

    [Fact]
    public async Task Patch_sets_and_keeps_stage_dates()
    {
        var (userId, occ) = await SetupAsync();
        var due = new DateOnly(2026, 4, 15);

        var created = (await _ctx.OccurrenceService.PatchAsync(occ.Id, userId,
            new PatchOccurrenceRequest(Subtasks: [new(null, "Draft", due)]))).Value!;
        var stage = Assert.Single(created.Subtasks);
        Assert.Equal(due, stage.DueDate);

        var cleared = (await _ctx.OccurrenceService.PatchAsync(occ.Id, userId,
            new PatchOccurrenceRequest(Subtasks: [new(stage.Id, "Draft v2", null)]))).Value!;
        Assert.Null(Assert.Single(cleared.Subtasks).DueDate);
    }

    [Fact]
    public async Task SendDueRemindersAsync_sends_a_stage_push_once_at_nine_on_its_day()
    {
        var (userId, occ) = await SetupAsync();
        await _notifications.RegisterDeviceAsync(userId, "tok");
        await _ctx.OccurrenceService.CreateSubtaskAsync(occ.Id, userId, new CreateOccurrenceSubtaskRequest("Draft", new DateOnly(2026, 4, 15)));
        await _ctx.OccurrenceService.CreateSubtaskAsync(occ.Id, userId, new CreateOccurrenceSubtaskRequest("Figures", new DateOnly(2026, 4, 15)));

        Assert.Equal(0, await _notifications.SendDueRemindersAsync(DateTimeOffset.Parse("2026-04-15T08:59:00Z")));
        Assert.Equal(1, await _notifications.SendDueRemindersAsync(DateTimeOffset.Parse("2026-04-15T09:00:00Z")));
        Assert.Equal(0, await _notifications.SendDueRemindersAsync(DateTimeOffset.Parse("2026-04-15T09:05:00Z")));

        var message = Assert.Single(_sender.Sent);
        Assert.Equal("Submit thesis", message.Title);
        Assert.Equal("Stage due today: Draft, Figures", message.Body);
        Assert.Equal($"/plan?occurrence={occ.Id}", message.Url);
    }

    [Fact]
    public async Task SendDueRemindersAsync_skips_ticked_stages_and_finished_occurrences()
    {
        var (userId, occ) = await SetupAsync();
        await _notifications.RegisterDeviceAsync(userId, "tok");
        var withStage = (await _ctx.OccurrenceService.CreateSubtaskAsync(occ.Id, userId,
            new CreateOccurrenceSubtaskRequest("Draft", new DateOnly(2026, 4, 15)))).Value!;
        await _ctx.OccurrenceService.ToggleSubtaskAsync(occ.Id, withStage.Subtasks[0].Id, userId);

        Assert.Equal(0, await _notifications.SendDueRemindersAsync(DateTimeOffset.Parse("2026-04-15T09:00:00Z")));
        Assert.Empty(_sender.Sent);
    }

    [Fact]
    public async Task CreateSubtask_keeps_lead_days_only_with_a_date()
    {
        var (userId, occ) = await SetupAsync();
        await _ctx.OccurrenceService.CreateSubtaskAsync(occ.Id, userId,
            new CreateOccurrenceSubtaskRequest("Draft", new DateOnly(2026, 5, 1), 14));
        var dto = (await _ctx.OccurrenceService.CreateSubtaskAsync(occ.Id, userId,
            new CreateOccurrenceSubtaskRequest("Undated", null, 14))).Value!;

        Assert.Equal(14, dto.Subtasks.Single(s => s.Title == "Draft").PlanLeadDays);
        Assert.Null(dto.Subtasks.Single(s => s.Title == "Undated").PlanLeadDays);
    }

    [Fact]
    public async Task CreateSubtask_rejects_lead_days_out_of_range()
    {
        var (userId, occ) = await SetupAsync();
        var result = await _ctx.OccurrenceService.CreateSubtaskAsync(occ.Id, userId,
            new CreateOccurrenceSubtaskRequest("Draft", new DateOnly(2026, 5, 1), 366));

        Assert.Equal(ErrorType.Validation, result.Error!.Type);
    }
}
