namespace Loom.Core.Entities;

/// <summary>An outside endpoint that receives completed occurrences in scope, and deletes for ones that stop
/// being completed. Empty scope lists all mean "every occurrence".</summary>
public class WebhookSubscription
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Name { get; set; }
    public required string Url { get; set; }
    public required string Secret { get; set; }
    public List<Guid> CategoryIds { get; set; } = [];
    public List<Guid> GoalIds { get; set; } = [];
    public List<Guid> ActivityIds { get; set; } = [];
    public List<Guid> TagIds { get; set; } = [];
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
