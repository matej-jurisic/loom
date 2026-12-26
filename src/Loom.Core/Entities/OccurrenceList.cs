namespace Loom.Core.Entities;

/// <summary>
/// A saved filter preset of the Occurrences page. Holds no occurrences: the client applies the
/// filters to the full list. Category / tag / goal / deadline are stored as the page's filter value (an
/// id or "none"), not as foreign keys, so a deleted target makes the list match nothing instead of
/// silently widening it to "any". Category and tag may hold several such values, comma-separated.
/// </summary>
public class OccurrenceList
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Name { get; set; }
    public string Status { get; set; } = "open";
    public string? Category { get; set; }
    public string? Tag { get; set; }
    public string? Goal { get; set; }
    // A deadline occurrence's id: the list holds it and the sessions working toward it.
    public string? Deadline { get; set; }
    public string? Search { get; set; }
    public string? GroupBy { get; set; }
    // Row order inside each section: up to three comma-separated sort keys, first wins. Null is the manual order.
    public string? Sort { get; set; }
    // Manual position, set by dragging. OccurrenceListService.ReorderAsync rewrites it; new lists go last.
    public int SortOrder { get; set; }
    // Shown as a filter button on the calendar's month view.
    public bool IsPinned { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public User User { get; set; } = null!;
}
