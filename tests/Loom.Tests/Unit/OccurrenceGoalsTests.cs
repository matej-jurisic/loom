using Loom.Core.Common;
using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Enums;
using Loom.Core.Webhooks;

namespace Loom.Tests.Unit;

public class OccurrenceGoalsTests : IDisposable
{
    private readonly TestContext _ctx = new();
    private readonly Guid _userId;
    private readonly Goal _algebra;
    private readonly Goal _physics;

    public OccurrenceGoalsTests()
    {
        var user = new User { Username = "u", PasswordHash = "x", Timezone = "UTC" };
        _userId = user.Id;
        _algebra = new Goal { UserId = user.Id, Title = "Algebra" };
        _physics = new Goal { UserId = user.Id, Title = "Physics" };
        _ctx.Db.AddRange(user, _algebra, _physics);
        _ctx.Db.SaveChanges();
    }

    public void Dispose() => _ctx.Dispose();

    private async Task<Guid> ActivityAsync(string title, List<Guid>? goalIds = null, int? repeatEvery = null) =>
        (await _ctx.ActivityService.CreateAsync(_userId, new CreateActivityRequest(title, null, goalIds, repeatEvery))).Value!.Id;

    private async Task<OccurrenceDto> OccurrenceAsync(Guid activityId, List<Guid>? goalIds = null, DateTimeOffset? startAt = null) =>
        (await _ctx.OccurrenceService.CreateAsync(_userId, new CreateOccurrenceRequest(
            activityId, null, startAt, null, false, false, null, null, null, GoalIds: goalIds))).Value!;

    private static IEnumerable<string> Titles(OccurrenceDto o) => o.Goals.Select(g => g.Title);

    [Fact]
    public async Task CreateAsync_starts_from_the_activity_goals_unless_given_a_list()
    {
        var lecture = await ActivityAsync("Lecture", [_algebra.Id]);

        Assert.Equal(["Algebra"], Titles(await OccurrenceAsync(lecture)));
        Assert.Equal(["Physics"], Titles(await OccurrenceAsync(lecture, [_physics.Id])));
        Assert.Empty((await OccurrenceAsync(lecture, [])).Goals);
    }

    [Fact]
    public async Task CreateAsync_goal_of_another_user_returns_not_found()
    {
        var other = new User { Username = "o", PasswordHash = "x", Timezone = "UTC" };
        var theirs = new Goal { UserId = other.Id, Title = "Theirs" };
        _ctx.Db.AddRange(other, theirs);
        await _ctx.Db.SaveChangesAsync();
        var lecture = await ActivityAsync("Lecture");

        var result = await _ctx.OccurrenceService.CreateAsync(_userId, new CreateOccurrenceRequest(
            lecture, null, null, null, false, false, null, null, null, GoalIds: [theirs.Id]));

        Assert.Equal(ErrorType.NotFound, result.Error!.Type);
    }

    [Fact]
    public async Task Changing_the_activity_goals_leaves_existing_occurrences_alone()
    {
        var lecture = await ActivityAsync("Lecture", [_algebra.Id]);
        var before = await OccurrenceAsync(lecture);

        await _ctx.ActivityService.UpdateAsync(lecture, _userId, new UpdateActivityRequest("Lecture", null, [_physics.Id]));

        _ctx.Db.ChangeTracker.Clear();
        Assert.Equal(["Algebra"], Titles((await _ctx.OccurrenceService.GetAsync(before.Id, _userId)).Value!));
        Assert.Equal(["Physics"], Titles(await OccurrenceAsync(lecture)));
    }

    [Fact]
    public async Task PatchAsync_replaces_goals_only_when_sent_and_keeps_them_when_moved()
    {
        var algebraLecture = await ActivityAsync("Algebra lecture", [_algebra.Id]);
        var lecture = await ActivityAsync("Lecture");
        var o = await OccurrenceAsync(algebraLecture);

        var moved = await _ctx.OccurrenceService.PatchAsync(o.Id, _userId, new PatchOccurrenceRequest(ActivityId: new Optional<Guid?>(true, lecture)));
        Assert.Equal(lecture, moved.Value!.ActivityId);
        Assert.Equal(["Algebra"], Titles(moved.Value));

        var changed = await _ctx.OccurrenceService.PatchAsync(o.Id, _userId, new PatchOccurrenceRequest(GoalIds: [_physics.Id]));
        Assert.Equal(["Physics"], Titles(changed.Value!));

        var cleared = await _ctx.OccurrenceService.PatchAsync(o.Id, _userId, new PatchOccurrenceRequest(GoalIds: []));
        Assert.Empty(cleared.Value!.Goals);
    }

    [Fact]
    public async Task RepeatAsync_copies_goals_and_is_not_blocked_by_another_goals_copy()
    {
        var lecture = await ActivityAsync("Lecture", repeatEvery: 7);
        var start = DateTimeOffset.UtcNow.Date.AddDays(-1).AddHours(10);
        var startAt = new DateTimeOffset(start, TimeSpan.Zero);
        var algebra = await OccurrenceAsync(lecture, [_algebra.Id], startAt);
        var physics = await OccurrenceAsync(lecture, [_physics.Id], startAt);
        await _ctx.OccurrenceService.SetStatusAsync(algebra.Id, _userId, EventStatus.done);
        await _ctx.OccurrenceService.SetStatusAsync(physics.Id, _userId, EventStatus.done);

        var nextAlgebra = await _ctx.OccurrenceService.RepeatAsync(algebra.Id, _userId, new RepeatOccurrenceRequest());
        var nextPhysics = await _ctx.OccurrenceService.RepeatAsync(physics.Id, _userId, new RepeatOccurrenceRequest());
        var again = await _ctx.OccurrenceService.RepeatAsync(algebra.Id, _userId, new RepeatOccurrenceRequest());

        Assert.Equal(["Algebra"], Titles(nextAlgebra.Value!));
        Assert.Equal(["Physics"], Titles(nextPhysics.Value!));
        Assert.Equal(ErrorType.Conflict, again.Error!.Type);
    }

    [Fact]
    public async Task A_shared_activity_counts_each_occurrence_toward_its_own_goal()
    {
        var lecture = await ActivityAsync("Lecture");
        var unrelated = await ActivityAsync("Chores");
        var at = DateTimeOffset.UtcNow.AddHours(-1);
        var a = await OccurrenceAsync(lecture, [_algebra.Id], at);
        var b = await OccurrenceAsync(lecture, [_physics.Id], at);
        await OccurrenceAsync(unrelated);
        await _ctx.OccurrenceService.SetStatusAsync(a.Id, _userId, EventStatus.done);
        await _ctx.OccurrenceService.SetStatusAsync(b.Id, _userId, EventStatus.skipped);

        var goals = (await _ctx.GoalService.ListAsync(_userId)).ToDictionary(g => g.Title, g => g.OccurrenceStats!);

        Assert.Equal((1, 0), (goals["Algebra"].Done, goals["Algebra"].Skipped));
        Assert.Equal((0, 1), (goals["Physics"].Done, goals["Physics"].Skipped));
        Assert.Equal([a.Id], (await _ctx.OccurrenceService.ListAsync(_userId, goalId: _algebra.Id)).Select(o => o.Id));
        Assert.Equal([lecture], (await _ctx.ActivityService.ListAsync(_userId, _algebra.Id)).Select(x => x.Id));
    }

    [Fact]
    public async Task ActivityList_offers_used_open_goal_sets_latest_first()
    {
        var lecture = await ActivityAsync("Lecture");
        var chores = await ActivityAsync("Chores");
        var closed = new Goal { UserId = _userId, Title = "Closed", Status = GoalStatus.closed };
        _ctx.Db.Goals.Add(closed);
        await _ctx.Db.SaveChangesAsync();
        await OccurrenceAsync(lecture, [_algebra.Id]);
        await OccurrenceAsync(lecture, [_physics.Id]);
        await OccurrenceAsync(lecture, [_algebra.Id, closed.Id]);
        await OccurrenceAsync(lecture, [closed.Id]);
        await OccurrenceAsync(chores);

        var list = (await _ctx.ActivityService.ListAsync(_userId)).ToDictionary(a => a.Id);

        Assert.Equal(["Algebra", "Physics"], list[lecture].UsedGoalSets!.Select(s => Assert.Single(s).Title));
        Assert.Empty(list[chores].UsedGoalSets!);
    }

    [Fact]
    public void Webhook_goal_scope_uses_the_occurrence_goals()
    {
        var sub = new WebhookSubscription { UserId = _userId, Name = "x", Url = "https://x.test", Secret = "s", GoalIds = [_algebra.Id] };
        var activity = new Activity { UserId = _userId, Title = "Lecture", Goals = [_algebra] };

        Assert.True(WebhookOutbox.InScope(sub, new Occurrence { Activity = activity, Goals = [_algebra] }));
        Assert.False(WebhookOutbox.InScope(sub, new Occurrence { Activity = activity, Goals = [_physics] }));
    }
}
