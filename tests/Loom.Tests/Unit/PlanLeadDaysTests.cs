using Loom.Core.Common;
using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Enums;

namespace Loom.Tests.Unit;

public class PlanLeadDaysTests : IDisposable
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

    [Theory]
    [InlineData(-1)]
    [InlineData(366)]
    public async Task ActivityCreateAsync_rejects_a_lead_time_out_of_range(int days)
    {
        var userId = await CreateUserAsync();

        var result = await _ctx.ActivityService.CreateAsync(userId,
            new CreateActivityRequest("Thesis", null, PlanLeadDays: days));

        Assert.False(result.IsSuccess);
        Assert.Equal(ErrorType.Validation, result.Error!.Type);
    }

    [Fact]
    public async Task ActivityUpdateAsync_sets_and_clears_the_lead_time()
    {
        var userId = await CreateUserAsync();
        var activity = (await _ctx.ActivityService.CreateAsync(userId,
            new CreateActivityRequest("Thesis", null, PlanLeadDays: 30))).Value!;
        Assert.Equal(30, activity.PlanLeadDays);

        var cleared = (await _ctx.ActivityService.UpdateAsync(activity.Id, userId,
            new UpdateActivityRequest("Thesis", null))).Value!;

        Assert.Null(cleared.PlanLeadDays);
    }

    [Fact]
    public async Task Occurrence_lead_time_is_kept_by_a_patch_that_omits_it_and_cleared_by_null()
    {
        var userId = await CreateUserAsync();
        var activity = (await _ctx.ActivityService.CreateAsync(userId,
            new CreateActivityRequest("Thesis", null, PlanLeadDays: 30))).Value!;
        var due = DateTimeOffset.UtcNow.AddDays(40);
        var occ = (await _ctx.OccurrenceService.CreateAsync(userId,
            new CreateOccurrenceRequest(activity.Id, null, due, null, false, false, null, null, null, PlanLeadDays: 60))).Value!;
        Assert.Equal(60, occ.PlanLeadDays);
        Assert.Equal(30, occ.Activity.PlanLeadDays);

        var kept = (await _ctx.OccurrenceService.PatchAsync(occ.Id, userId,
            new PatchOccurrenceRequest(Title: new Optional<string?>(true, "Chapter 2")))).Value!;
        Assert.Equal(60, kept.PlanLeadDays);

        var cleared = (await _ctx.OccurrenceService.PatchAsync(occ.Id, userId,
            new PatchOccurrenceRequest(PlanLeadDays: new Optional<int?>(true, null)))).Value!;
        Assert.Null(cleared.PlanLeadDays);
    }

    [Fact]
    public async Task UpdateEventAsync_replaces_the_lead_time()
    {
        var userId = await CreateUserAsync();
        var due = DateTimeOffset.UtcNow.AddDays(10);
        var ev = (await _ctx.OccurrenceService.CreateEventAsync(userId,
            new CreateEventRequest("Visa appointment", null, null, due, null, false, false, PlanLeadDays: 14))).Value!;
        Assert.Equal(14, ev.PlanLeadDays);

        var updated = (await _ctx.OccurrenceService.UpdateEventAsync(ev.Id, userId,
            new UpdateEventRequest("Visa appointment", null, null, due, null, false, false))).Value!;

        Assert.Null(updated.PlanLeadDays);
    }

    [Fact]
    public async Task RepeatAsync_copies_the_lead_time()
    {
        var userId = await CreateUserAsync();
        var activity = (await _ctx.ActivityService.CreateAsync(userId,
            new CreateActivityRequest("Rent", null, RepeatEvery: 1, RepeatUnit: RepeatUnit.month))).Value!;
        var source = (await _ctx.OccurrenceService.CreateAsync(userId,
            new CreateOccurrenceRequest(activity.Id, null, DateTimeOffset.UtcNow.AddDays(-1), null, false, false, null, null, null, PlanLeadDays: 5))).Value!;
        await _ctx.OccurrenceService.SetStatusAsync(source.Id, userId, EventStatus.done);

        var copy = (await _ctx.OccurrenceService.RepeatAsync(source.Id, userId, new RepeatOccurrenceRequest())).Value!;

        Assert.Equal(5, copy.PlanLeadDays);
    }
}
