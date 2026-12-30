using Microsoft.EntityFrameworkCore;
using Loom.Core.Common;
using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Enums;

namespace Loom.Tests.Unit;

public class BulkEditOccurrencesTests : IDisposable
{
    private readonly TestContext _ctx = new();
    private readonly Guid _userId;
    private readonly Goal _algebra;
    private readonly Goal _physics;
    private readonly Tag _remote;

    public BulkEditOccurrencesTests()
    {
        var user = new User { Username = "u", PasswordHash = "x", Timezone = "UTC" };
        _userId = user.Id;
        _algebra = new Goal { UserId = user.Id, Title = "Algebra" };
        _physics = new Goal { UserId = user.Id, Title = "Physics" };
        _remote = new Tag { UserId = user.Id, Name = "Remote" };
        _ctx.Db.AddRange(user, _algebra, _physics, _remote);
        _ctx.Db.SaveChanges();
    }

    public void Dispose() => _ctx.Dispose();

    private async Task<Guid> ActivityAsync(string title, params Guid[] goalIds) =>
        (await _ctx.ActivityService.CreateAsync(_userId, new CreateActivityRequest(title, null, [.. goalIds]))).Value!.Id;

    private async Task<Guid> OccurrenceAsync(Guid activityId, string? title = null) =>
        (await _ctx.OccurrenceService.CreateAsync(_userId, new CreateOccurrenceRequest(
            activityId, title, null, null, false, false, null, null, null))).Value!.Id;

    private async Task<OccurrenceDto> GetAsync(Guid id)
    {
        _ctx.Db.ChangeTracker.Clear();
        return (await _ctx.OccurrenceService.GetAsync(id, _userId)).Value!;
    }

    private Task<Result> EditAsync(BulkEditOccurrencesRequest req)
    {
        _ctx.Db.ChangeTracker.Clear();
        return _ctx.OccurrenceService.BulkEditAsync(_userId, req);
    }

    [Fact]
    public async Task Moving_merges_activities_and_keeps_each_occurrences_goal_title_and_status()
    {
        var a = await OccurrenceAsync(await ActivityAsync("Algebra lab", _algebra.Id), "Lab 1");
        var p = await OccurrenceAsync(await ActivityAsync("Physics lab", _physics.Id));
        await _ctx.OccurrenceService.SetStatusAsync(a, _userId, EventStatus.done);
        var lab = await ActivityAsync("Lab");

        Assert.True((await EditAsync(new([a, p], lab))).IsSuccess);

        var (first, second) = (await GetAsync(a), await GetAsync(p));
        Assert.Equal([lab, lab], new[] { first.ActivityId, second.ActivityId });
        Assert.Equal(("Lab 1", "done", "Algebra"), (first.EffectiveTitle, first.Status, Assert.Single(first.Goals).Title));
        Assert.Equal(("Lab", "Physics"), (second.EffectiveTitle, Assert.Single(second.Goals).Title));
    }

    [Fact]
    public async Task Moving_an_event_keeps_its_title_and_removes_the_backing_row()
    {
        var ev = (await _ctx.OccurrenceService.CreateEventAsync(
            _userId, new CreateEventRequest("Recital", null, null, null, null, false, false))).Value!;
        var music = await ActivityAsync("Music", _algebra.Id);

        Assert.True((await EditAsync(new([ev.Id], music))).IsSuccess);

        var moved = await GetAsync(ev.Id);
        Assert.Equal("Recital", moved.EffectiveTitle);
        Assert.Equal("Algebra", Assert.Single(moved.Goals).Title);
        Assert.False(await _ctx.Db.Activities.AnyAsync(a => a.Id == ev.ActivityId));
    }

    [Fact]
    public async Task Goals_and_tags_can_be_added_removed_and_replaced()
    {
        var lecture = await ActivityAsync("Lecture", _algebra.Id);
        var o = await OccurrenceAsync(lecture);

        await EditAsync(new([o], Goals: new(BulkEditMode.add, [_physics.Id]), Tags: new(BulkEditMode.add, [_remote.Id])));
        var added = await GetAsync(o);
        Assert.Equal(["Algebra", "Physics"], added.Goals.Select(g => g.Title));
        Assert.Equal("Remote", Assert.Single(added.Tags).Name);
        Assert.Equal("Remote", Assert.Single(added.Activity.Tags).Name);

        await EditAsync(new([o], Goals: new(BulkEditMode.remove, [_algebra.Id])));
        Assert.Equal(["Physics"], (await GetAsync(o)).Goals.Select(g => g.Title));

        await EditAsync(new([o], Goals: new(BulkEditMode.replace, [_algebra.Id])));
        Assert.Equal(["Algebra"], (await GetAsync(o)).Goals.Select(g => g.Title));
    }

    [Fact]
    public async Task One_unknown_occurrence_changes_nothing()
    {
        var o = await OccurrenceAsync(await ActivityAsync("Algebra lab"));
        var lab = await ActivityAsync("Lab");

        var result = await EditAsync(new([o, Guid.NewGuid()], lab));

        Assert.Equal(ErrorType.NotFound, result.Error!.Type);
        Assert.NotEqual(lab, (await GetAsync(o)).ActivityId);
    }

    [Fact]
    public async Task Rejects_an_archived_or_event_target_and_an_empty_edit()
    {
        var o = await OccurrenceAsync(await ActivityAsync("Algebra lab"));
        var archived = await ActivityAsync("Old");
        await _ctx.ActivityService.SetArchivedAsync(archived, _userId, true);
        var ev = (await _ctx.OccurrenceService.CreateEventAsync(
            _userId, new CreateEventRequest("Recital", null, null, null, null, false, false))).Value!;

        Assert.Equal(ErrorType.Validation, (await EditAsync(new([o], archived))).Error!.Type);
        Assert.Equal(ErrorType.Validation, (await EditAsync(new([o], ev.ActivityId))).Error!.Type);
        Assert.Equal(ErrorType.Validation, (await EditAsync(new([o]))).Error!.Type);
        Assert.Equal(ErrorType.Validation, (await EditAsync(new([], archived))).Error!.Type);
    }
}
