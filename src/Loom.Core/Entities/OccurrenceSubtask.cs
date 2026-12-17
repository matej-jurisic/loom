namespace Loom.Core.Entities;

public class OccurrenceSubtask
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OccurrenceId { get; set; }
    public required string Title { get; set; }
    public bool IsDone { get; set; } = false;
    // A stage: the date this step should be done by. Missing it unticked marks the occurrence behind.
    public DateOnly? DueDate { get; set; }
    // How many days before DueDate this stage pulls its deadline onto the Plan; null uses the deadline's own lead time.
    public int? PlanLeadDays { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public Occurrence Occurrence { get; set; } = null!;
}
