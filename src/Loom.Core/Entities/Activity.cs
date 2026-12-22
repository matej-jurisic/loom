using Loom.Core.Enums;

namespace Loom.Core.Entities;

public class Activity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Title { get; set; }
    // Shown beside an occurrence's title override, so "Lab 3" under two activities stays tellable apart.
    public string? ShortLabel { get; set; }
    public Guid? CategoryId { get; set; }
    public ActivityKind Kind { get; set; } = ActivityKind.activity;
    public int? RepeatEvery { get; set; }
    public RepeatUnit RepeatUnit { get; set; } = RepeatUnit.day;
    public bool ShowAsOverdue { get; set; } = true;
    // Minutes before an occurrence's anchor at which to push a reminder; occurrences inherit it.
    public List<int> Reminders { get; set; } = [];
    // Days before a deadline that it shows in the Plan's Deadlines; null falls back to the user setting.
    public int? PlanLeadDays { get; set; }
    public bool NoSessionsNeeded { get; set; }
    // Hidden from pickers and the Activities list; keeps its history, but takes no new occurrences.
    public bool IsArchived { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public User User { get; set; } = null!;
    public Category? Category { get; set; }
    public List<Goal> Goals { get; set; } = [];
    public List<Tag> Tags { get; set; } = [];
    public List<ActivitySubtask> Subtasks { get; set; } = [];
}
