using Loom.Core.Common;
using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Enums;

namespace Loom.Tests.Unit;

public class ActivityArchiveTests : IDisposable
{
    private readonly TestContext _ctx = new();

    public void Dispose() => _ctx.Dispose();

    private async Task<Guid> CreateUserAsync()
    {
        var user = new User { Username = "u" + Guid.NewGuid().ToString("N")[..8], PasswordHash = "x", Timezone = "UTC" };
        _ctx.Db.Users.Add(user);
        await _ctx.Db.SaveChangesAsync();
        return user.Id;
    }

    private async Task<Guid> CreateActivityAsync(Guid userId, string title = "Guitar", int? repeatEvery = null) =>
        (await _ctx.ActivityService.CreateAsync(userId, new CreateActivityRequest(title, null, null, repeatEvery))).Value!.Id;

    private Task<Result<OccurrenceDto>> CreateOccurrenceAsync(Guid userId, Guid activityId) =>
        _ctx.OccurrenceService.CreateAsync(userId,
            new CreateOccurrenceRequest(activityId, null, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow.AddHours(1), false, false, null, null, null));

    [Fact]
    public async Task SetArchivedAsync_archives_and_restores()
    {
        var userId = await CreateUserAsync();
        var id = await CreateActivityAsync(userId);

        var archived = await _ctx.ActivityService.SetArchivedAsync(id, userId, true);
        Assert.True(archived.Value!.IsArchived);
        Assert.True((await _ctx.ActivityService.ListAsync(userId)).Single().IsArchived);

        var restored = await _ctx.ActivityService.SetArchivedAsync(id, userId, false);
        Assert.False(restored.Value!.IsArchived);
    }

    [Fact]
    public async Task SetArchivedAsync_keeps_existing_occurrences()
    {
        var userId = await CreateUserAsync();
        var id = await CreateActivityAsync(userId);
        var occ = (await CreateOccurrenceAsync(userId, id)).Value!;

        await _ctx.ActivityService.SetArchivedAsync(id, userId, true);

        Assert.True((await _ctx.OccurrenceService.GetAsync(occ.Id, userId)).IsSuccess);
    }

    [Fact]
    public async Task SetArchivedAsync_rejects_another_users_activity()
    {
        var owner = await CreateUserAsync();
        var other = await CreateUserAsync();
        var id = await CreateActivityAsync(owner);

        var result = await _ctx.ActivityService.SetArchivedAsync(id, other, true);

        Assert.Equal(ErrorType.NotFound, result.Error!.Type);
    }

    [Fact]
    public async Task CreateAsync_rejects_an_occurrence_on_an_archived_activity()
    {
        var userId = await CreateUserAsync();
        var id = await CreateActivityAsync(userId);
        await _ctx.ActivityService.SetArchivedAsync(id, userId, true);

        var result = await CreateOccurrenceAsync(userId, id);

        Assert.Equal(ErrorType.Validation, result.Error!.Type);
    }

    [Fact]
    public async Task PatchAsync_rejects_repointing_onto_an_archived_activity()
    {
        var userId = await CreateUserAsync();
        var source = await CreateActivityAsync(userId, "Practice");
        var archivedId = await CreateActivityAsync(userId, "Old practice");
        var occ = (await CreateOccurrenceAsync(userId, source)).Value!;
        await _ctx.ActivityService.SetArchivedAsync(archivedId, userId, true);

        var result = await _ctx.OccurrenceService.PatchAsync(occ.Id, userId,
            new PatchOccurrenceRequest(ActivityId: new Optional<Guid?>(true, archivedId)));

        Assert.Equal(ErrorType.Validation, result.Error!.Type);
    }

    [Fact]
    public async Task PatchAsync_still_edits_an_occurrence_of_an_archived_activity()
    {
        var userId = await CreateUserAsync();
        var id = await CreateActivityAsync(userId);
        var occ = (await CreateOccurrenceAsync(userId, id)).Value!;
        await _ctx.ActivityService.SetArchivedAsync(id, userId, true);

        var result = await _ctx.OccurrenceService.PatchAsync(occ.Id, userId,
            new PatchOccurrenceRequest(Title: new Optional<string?>(true, "Renamed")));

        Assert.True(result.IsSuccess);
    }

    [Fact]
    public async Task RepeatAsync_adds_nothing_for_an_archived_activity()
    {
        var userId = await CreateUserAsync();
        var id = await CreateActivityAsync(userId, repeatEvery: 7);
        var occ = (await CreateOccurrenceAsync(userId, id)).Value!;
        await _ctx.OccurrenceService.SetStatusAsync(occ.Id, userId, EventStatus.done);
        await _ctx.ActivityService.SetArchivedAsync(id, userId, true);

        var result = await _ctx.OccurrenceService.RepeatAsync(occ.Id, userId, new RepeatOccurrenceRequest());

        Assert.Equal(ErrorType.Validation, result.Error!.Type);
    }
}
