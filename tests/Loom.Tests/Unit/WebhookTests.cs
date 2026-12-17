using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Loom.Core.Dtos;
using Loom.Core.Entities;
using Loom.Core.Enums;
using Loom.Core.Services;
using Loom.Core.Webhooks;

namespace Loom.Tests.Unit;

public class WebhookTests : IDisposable
{
    private readonly TestContext _ctx = new();
    private readonly FakePoster _poster = new();
    private readonly WebhookService _svc;

    public WebhookTests() => _svc = new WebhookService(_ctx.Db, _poster);

    public void Dispose() => _ctx.Dispose();

    private static readonly DateTimeOffset Start = new(2026, 7, 7, 14, 0, 0, TimeSpan.Zero);

    private sealed class FakePoster : IWebhookPoster
    {
        public List<(string Url, string Body)> Calls { get; } = [];
        public WebhookPostResult Next { get; set; } = WebhookPostResult.Success;

        public Task<WebhookPostResult> PostAsync(string url, string body, string secret, CancellationToken ct = default)
        {
            Calls.Add((url, body));
            return Task.FromResult(Next);
        }
    }

    private async Task<(Guid UserId, Guid FitnessId, Guid WorkId)> SetupAsync()
    {
        var user = new User { Username = "u" + Guid.NewGuid().ToString("N")[..8], PasswordHash = "x", Timezone = "UTC" };
        _ctx.Db.Users.Add(user);
        var fitness = new Category { UserId = user.Id, Name = "Fitness", Color = "#000" };
        _ctx.Db.Categories.Add(fitness);
        await _ctx.Db.SaveChangesAsync();
        var run = (await _ctx.ActivityService.CreateAsync(user.Id, new CreateActivityRequest("Run", fitness.Id))).Value!.Id;
        var work = (await _ctx.ActivityService.CreateAsync(user.Id, new CreateActivityRequest("Work", null))).Value!.Id;
        var sub = await _svc.CreateAsync(user.Id,
            new SaveWebhookSubscriptionRequest("Workouts", "https://operum.test/hook", "s3cret", [fitness.Id], null, null, null));
        Assert.True(sub.IsSuccess);
        return (user.Id, run, work);
    }

    private async Task<Guid> CreateAsync(Guid userId, Guid activityId) =>
        (await _ctx.OccurrenceService.CreateAsync(userId,
            new CreateOccurrenceRequest(activityId, null, Start, Start.AddMinutes(45), false, false, null, null, null))).Value!.Id;

    private Task<List<WebhookDelivery>> RowsAsync() =>
        _ctx.Db.WebhookDeliveries.AsNoTracking().ToListAsync()
            .ContinueWith(t => t.Result.OrderBy(d => d.CreatedAt).ToList());

    [Fact]
    public async Task Completing_an_in_scope_occurrence_queues_its_snapshot()
    {
        var (userId, run, _) = await SetupAsync();
        var id = await CreateAsync(userId, run);

        await _ctx.OccurrenceService.SetStatusAsync(id, userId, EventStatus.done);

        var row = Assert.Single(await RowsAsync());
        Assert.Equal(WebhookAction.upsert, row.Action);
        Assert.Equal(id, row.OccurrenceId);
        Assert.Contains("\"category\":\"Fitness\"", row.Payload);
        Assert.Contains("\"durationMinutes\":45", row.Payload);
        Assert.Contains("\"status\":\"done\"", row.Payload);
    }

    [Fact]
    public async Task Out_of_scope_and_skipped_occurrences_are_not_queued()
    {
        var (userId, run, work) = await SetupAsync();
        await _ctx.OccurrenceService.SetStatusAsync(await CreateAsync(userId, work), userId, EventStatus.done);
        await _ctx.OccurrenceService.SetStatusAsync(await CreateAsync(userId, run), userId, EventStatus.skipped);

        Assert.Empty(await RowsAsync());
    }

    [Fact]
    public async Task Uncompleting_queues_a_delete_and_completing_again_an_upsert()
    {
        var (userId, run, _) = await SetupAsync();
        var id = await CreateAsync(userId, run);

        await _ctx.OccurrenceService.SetStatusAsync(id, userId, EventStatus.done);
        await _ctx.OccurrenceService.SetStatusAsync(id, userId, EventStatus.pending);
        await _ctx.OccurrenceService.SetStatusAsync(id, userId, EventStatus.done);

        Assert.Equal([WebhookAction.upsert, WebhookAction.delete, WebhookAction.upsert],
            (await RowsAsync()).Select(r => r.Action));
    }

    [Fact]
    public async Task Deleting_a_sent_occurrence_queues_a_delete_and_an_unsent_one_nothing()
    {
        var (userId, run, _) = await SetupAsync();
        var sent = await CreateAsync(userId, run);
        var unsent = await CreateAsync(userId, run);
        await _ctx.OccurrenceService.SetStatusAsync(sent, userId, EventStatus.done);

        await _ctx.OccurrenceService.DeleteAsync(sent, userId);
        await _ctx.OccurrenceService.DeleteAsync(unsent, userId);

        var rows = await RowsAsync();
        Assert.Equal(2, rows.Count);
        Assert.Equal(WebhookAction.delete, rows[1].Action);
        Assert.Equal(sent, rows[1].OccurrenceId);
        Assert.Contains("\"deleted\":true", rows[1].Payload);
    }

    [Fact]
    public async Task Deleting_an_activity_queues_deletes_for_its_sent_occurrences()
    {
        var (userId, run, _) = await SetupAsync();
        var id = await CreateAsync(userId, run);
        await _ctx.OccurrenceService.SetStatusAsync(id, userId, EventStatus.done);

        await _ctx.ActivityService.DeleteAsync(run, userId);

        var rows = await RowsAsync();
        Assert.Equal(WebhookAction.delete, rows[^1].Action);
        Assert.Equal(id, rows[^1].OccurrenceId);
    }

    [Fact]
    public async Task Clearing_history_queues_deletes()
    {
        var (userId, run, _) = await SetupAsync();
        var id = await CreateAsync(userId, run);
        await _ctx.OccurrenceService.SetStatusAsync(id, userId, EventStatus.done);

        await _ctx.OccurrenceService.ClearAllAsync(userId);

        Assert.Equal(WebhookAction.delete, (await RowsAsync())[^1].Action);
    }

    [Fact]
    public async Task SendDueAsync_delivers_a_batch_in_order()
    {
        var (userId, run, _) = await SetupAsync();
        var id = await CreateAsync(userId, run);
        await _ctx.OccurrenceService.SetStatusAsync(id, userId, EventStatus.done);
        await _ctx.OccurrenceService.SetStatusAsync(id, userId, EventStatus.pending);

        var sent = await _svc.SendDueAsync(DateTimeOffset.UtcNow.AddSeconds(1));

        Assert.Equal(2, sent);
        var (url, body) = Assert.Single(_poster.Calls);
        Assert.Equal("https://operum.test/hook", url);
        Assert.StartsWith("{\"occurrences\":[{", body);
        Assert.True(body.IndexOf("\"status\":\"done\"") < body.IndexOf("\"deleted\":true"));
        Assert.All(await RowsAsync(), r => Assert.NotNull(r.DeliveredAt));
    }

    [Fact]
    public async Task SendDueAsync_backs_off_after_a_failure_and_gives_up_eventually()
    {
        var (userId, run, _) = await SetupAsync();
        await _ctx.OccurrenceService.SetStatusAsync(await CreateAsync(userId, run), userId, EventStatus.done);
        _poster.Next = new WebhookPostResult("HTTP 503");
        var now = DateTimeOffset.UtcNow.AddSeconds(1);

        Assert.Equal(0, await _svc.SendDueAsync(now));
        Assert.Equal(0, await _svc.SendDueAsync(now.AddSeconds(30)));
        Assert.Single(_poster.Calls);

        var row = Assert.Single(await RowsAsync());
        Assert.Equal(1, row.Attempts);
        Assert.Equal("HTTP 503", row.LastError);

        for (var i = 0; i < WebhookService.MaxAttempts; i++)
        {
            now = now.AddHours(2);
            await _svc.SendDueAsync(now);
        }
        row = Assert.Single(await RowsAsync());
        Assert.NotNull(row.FailedAt);
        Assert.Equal(1, (await _svc.ListAsync(userId)).Single().FailedCount);

        _poster.Next = WebhookPostResult.Success;
        await _svc.RetryAsync((await _svc.ListAsync(userId)).Single().Id, userId);
        Assert.Equal(1, await _svc.SendDueAsync(now.AddHours(1)));
    }

    [Fact]
    public async Task CreateAsync_rejects_a_non_http_url()
    {
        var (userId, _, _) = await SetupAsync();
        var result = await _svc.CreateAsync(userId,
            new SaveWebhookSubscriptionRequest("x", "ftp://example.com", "s", null, null, null, null));
        Assert.False(result.IsSuccess);
    }

    [Fact]
    public void Signature_is_hmac_sha256_over_timestamp_dot_body()
    {
        var expected = Convert.ToHexString(
            HMACSHA256.HashData(Encoding.UTF8.GetBytes("key"), Encoding.UTF8.GetBytes("1700000000.{}"))).ToLowerInvariant();
        Assert.Equal($"t=1700000000,v1={expected}", WebhookSignature.Header(1700000000, "{}", "key"));
    }
}
