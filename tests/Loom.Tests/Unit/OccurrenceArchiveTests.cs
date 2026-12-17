using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Common;

namespace Loom.Tests.Unit;

public class OccurrenceArchiveTests : IDisposable
{
    private readonly TestContext _ctx = new();

    public void Dispose() => _ctx.Dispose();

    private static readonly DateTimeOffset Start = new(2026, 7, 7, 14, 0, 0, TimeSpan.Zero);

    private async Task<(Guid UserId, Guid ActivityId)> SetupAsync()
    {
        var user = new User { Username = "u" + Guid.NewGuid().ToString("N")[..8], PasswordHash = "x", Timezone = "UTC" };
        _ctx.Db.Users.Add(user);
        await _ctx.Db.SaveChangesAsync();
        var activityId = (await _ctx.ActivityService.CreateAsync(user.Id, new CreateActivityRequest("Read", null, null))).Value!.Id;
        return (user.Id, activityId);
    }

    private async Task<OccurrenceDto> CreateFloatingAsync(Guid userId, Guid activityId) =>
        (await _ctx.OccurrenceService.CreateAsync(userId,
            new CreateOccurrenceRequest(activityId, null, null, null, false, false, null, null, null))).Value!;

    [Fact]
    public async Task PatchAsync_archives_a_floating_occurrence()
    {
        var (userId, activityId) = await SetupAsync();
        var occ = await CreateFloatingAsync(userId, activityId);

        var result = await _ctx.OccurrenceService.PatchAsync(occ.Id, userId, new PatchOccurrenceRequest(IsArchived: new(true, true)));

        Assert.True(result.IsSuccess);
        Assert.True(result.Value!.IsArchived);
    }

    [Fact]
    public async Task PatchAsync_rejects_archiving_a_dated_occurrence()
    {
        var (userId, activityId) = await SetupAsync();
        var occ = (await _ctx.OccurrenceService.CreateAsync(userId,
            new CreateOccurrenceRequest(activityId, null, Start, Start.AddHours(1), false, false, null, null, null))).Value!;

        var result = await _ctx.OccurrenceService.PatchAsync(occ.Id, userId, new PatchOccurrenceRequest(IsArchived: new(true, true)));

        Assert.False(result.IsSuccess);
        Assert.Equal(ErrorType.Validation, result.Error!.Type);
    }

    [Fact]
    public async Task PatchAsync_giving_a_date_unarchives()
    {
        var (userId, activityId) = await SetupAsync();
        var occ = await CreateFloatingAsync(userId, activityId);
        await _ctx.OccurrenceService.PatchAsync(occ.Id, userId, new PatchOccurrenceRequest(IsArchived: new(true, true)));

        var result = await _ctx.OccurrenceService.PatchAsync(occ.Id, userId,
            new PatchOccurrenceRequest(StartAt: new(true, Start), EndAt: new(true, Start.AddHours(1))));

        Assert.True(result.IsSuccess);
        Assert.False(result.Value!.IsArchived);
    }

    [Fact]
    public async Task ListAsync_floating_leaves_out_archived_unless_asked()
    {
        var (userId, activityId) = await SetupAsync();
        var kept = await CreateFloatingAsync(userId, activityId);
        var parked = await CreateFloatingAsync(userId, activityId);
        await _ctx.OccurrenceService.PatchAsync(parked.Id, userId, new PatchOccurrenceRequest(IsArchived: new(true, true)));

        var plain = await _ctx.OccurrenceService.ListAsync(userId, floatingOnly: true);
        var all = await _ctx.OccurrenceService.ListAsync(userId, floatingOnly: true, includeArchived: true);

        Assert.Equal(kept.Id, Assert.Single(plain).Id);
        Assert.Equal(2, all.Count);
    }
}
