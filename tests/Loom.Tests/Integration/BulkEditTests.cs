using System.Net;
using System.Net.Http.Json;

namespace Loom.Tests.Integration;

public class BulkEditTests : IDisposable
{
    private readonly LoomApiFactory _factory = new();
    private readonly HttpClient _client;

    public BulkEditTests() => _client = _factory.CreateClient();

    public void Dispose()
    {
        _client.Dispose();
        _factory.Dispose();
    }

    private sealed record Ref(Guid Id);
    private sealed record OccurrenceRef(Guid Id, Guid ActivityId, List<Ref> Goals);

    private async Task<Guid> PostAsync(string url, object body)
    {
        var res = await _client.PostAsJsonAsync(url, body);
        res.EnsureSuccessStatusCode();
        return (await res.ReadAsync<Ref>()).Id;
    }

    [Fact]
    public async Task Patch_moves_occurrences_and_edits_goals_by_mode_name()
    {
        _client.UseBearer(await _client.SetupUserAsync());
        var algebra = await PostAsync("/api/goals", new { title = "Algebra" });
        var physics = await PostAsync("/api/goals", new { title = "Physics" });
        var old = await PostAsync("/api/activities", new { title = "Algebra lab", goalIds = new[] { algebra } });
        var lab = await PostAsync("/api/activities", new { title = "Lab" });
        var occurrence = await PostAsync("/api/occurrences", new { activityId = old });

        var res = await _client.PatchAsJsonAsync("/api/occurrences", new
        {
            occurrenceIds = new[] { occurrence },
            activityId = lab,
            goals = new { mode = "add", ids = new[] { physics } },
        });

        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
        var after = await (await _client.GetAsync($"/api/occurrences/{occurrence}")).ReadAsync<OccurrenceRef>();
        Assert.Equal(lab, after.ActivityId);
        Assert.Equal(new[] { algebra, physics }.Order(), after.Goals.Select(g => g.Id).Order());
    }
}
