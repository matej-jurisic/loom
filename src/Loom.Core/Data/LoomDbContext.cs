using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Loom.Core.Entities;
using Loom.Core.Enums;

namespace Loom.Core.Data;

public class LoomDbContext(DbContextOptions<LoomDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<Occurrence> Occurrences => Set<Occurrence>();
    public DbSet<Activity> Activities => Set<Activity>();
    public DbSet<Goal> Goals => Set<Goal>();
    public DbSet<Checkpoint> Checkpoints => Set<Checkpoint>();
    public DbSet<UserSettings> UserSettings => Set<UserSettings>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Tag> Tags => Set<Tag>();
    public DbSet<OccurrenceList> OccurrenceLists => Set<OccurrenceList>();
    public DbSet<ActivitySubtask> ActivitySubtasks => Set<ActivitySubtask>();
    public DbSet<OccurrenceSubtask> OccurrenceSubtasks => Set<OccurrenceSubtask>();
    public DbSet<ActivityWorkType> ActivityWorkTypes => Set<ActivityWorkType>();
    public DbSet<OccurrenceTimeSplit> OccurrenceTimeSplits => Set<OccurrenceTimeSplit>();
    public DbSet<PushDevice> PushDevices => Set<PushDevice>();
    public DbSet<ReminderDelivery> ReminderDeliveries => Set<ReminderDelivery>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<RefreshToken>()
            .Ignore(rt => rt.IsActive);

        modelBuilder.Entity<Occurrence>()
            .Property(o => o.Status)
            .HasConversion<string>();

        modelBuilder.Entity<Occurrence>()
            .HasOne(o => o.Activity)
            .WithMany()
            .HasForeignKey(o => o.ActivityId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<Occurrence>()
            .HasOne(o => o.DeadlineOccurrence)
            .WithMany()
            .HasForeignKey(o => o.DeadlineOccurrenceId)
            .OnDelete(DeleteBehavior.SetNull);

        modelBuilder.Entity<Occurrence>()
            .HasOne(o => o.SourceOccurrence)
            .WithMany()
            .HasForeignKey(o => o.SourceOccurrenceId)
            .OnDelete(DeleteBehavior.SetNull);

        // Every occurrence read filters by UserId (often together with Status); UserId is a bare
        // Guid with no relationship, so EF would not index it otherwise. Occurrences are the
        // highest-volume table, so this is the index that matters most.
        modelBuilder.Entity<Occurrence>()
            .HasIndex(o => new { o.UserId, o.Status });

        modelBuilder.Entity<Activity>()
            .Property(a => a.Kind)
            .HasConversion<string>();

        modelBuilder.Entity<Activity>()
            .Property(a => a.RepeatUnit)
            .HasConversion<string>()
            .HasDefaultValue(RepeatUnit.day);

        modelBuilder.Entity<Activity>()
            .HasOne(a => a.Category)
            .WithMany()
            .HasForeignKey(a => a.CategoryId)
            .OnDelete(DeleteBehavior.SetNull);

        modelBuilder.Entity<Activity>()
            .HasMany(a => a.Goals)
            .WithMany()
            .UsingEntity<Dictionary<string, object>>(
                "ActivityGoals",
                r => r.HasOne<Goal>().WithMany().HasForeignKey("GoalId").OnDelete(DeleteBehavior.Cascade),
                l => l.HasOne<Activity>().WithMany().HasForeignKey("ActivityId").OnDelete(DeleteBehavior.Cascade));

        modelBuilder.Entity<Activity>()
            .HasMany(a => a.Tags)
            .WithMany()
            .UsingEntity<Dictionary<string, object>>(
                "ActivityTags",
                r => r.HasOne<Tag>().WithMany().HasForeignKey("TagId").OnDelete(DeleteBehavior.Cascade),
                l => l.HasOne<Activity>().WithMany().HasForeignKey("ActivityId").OnDelete(DeleteBehavior.Cascade));

        modelBuilder.Entity<Occurrence>()
            .HasMany(o => o.Tags)
            .WithMany()
            .UsingEntity<Dictionary<string, object>>(
                "OccurrenceTags",
                r => r.HasOne<Tag>().WithMany().HasForeignKey("TagId").OnDelete(DeleteBehavior.Cascade),
                l => l.HasOne<Occurrence>().WithMany().HasForeignKey("OccurrenceId").OnDelete(DeleteBehavior.Cascade));

        modelBuilder.Entity<Tag>()
            .HasIndex(t => t.UserId);

        modelBuilder.Entity<OccurrenceList>()
            .HasIndex(l => l.UserId);

        modelBuilder.Entity<Goal>()
            .HasIndex(g => g.UserId);

        modelBuilder.Entity<Goal>()
            .Property(g => g.Status)
            .HasConversion<string>();

        modelBuilder.Entity<Goal>()
            .Property(g => g.Kind)
            .HasConversion<string>();

        modelBuilder.Entity<UserSettings>()
            .Property(us => us.CalendarColorBy)
            .HasConversion<string>();

        modelBuilder.Entity<Checkpoint>()
            .Property(c => c.Status)
            .HasConversion<string>();

        modelBuilder.Entity<Checkpoint>()
            .Property(c => c.Size)
            .HasConversion<string>();

        modelBuilder.Entity<UserSettings>()
            .HasKey(us => us.UserId);

        modelBuilder.Entity<UserSettings>()
            .HasOne(us => us.User)
            .WithOne()
            .HasForeignKey<UserSettings>(us => us.UserId);

        modelBuilder.Entity<UserSettings>()
            .Property(us => us.DayBoundaryTime)
            .HasConversion(
                v => v.ToString("HH:mm:ss"),
                v => TimeOnly.ParseExact(v, "HH:mm:ss"));


        modelBuilder.Entity<Checkpoint>()
            .HasOne(c => c.Goal)
            .WithMany(g => g.Checkpoints)
            .HasForeignKey(c => c.GoalId);

        modelBuilder.Entity<ActivitySubtask>()
            .HasOne(s => s.Activity)
            .WithMany(a => a.Subtasks)
            .HasForeignKey(s => s.ActivityId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<OccurrenceSubtask>()
            .HasOne(s => s.Occurrence)
            .WithMany(o => o.Subtasks)
            .HasForeignKey(s => s.OccurrenceId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<ActivityWorkType>()
            .HasOne(w => w.Activity)
            .WithMany(a => a.WorkTypes)
            .HasForeignKey(w => w.ActivityId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<OccurrenceTimeSplit>()
            .HasOne(t => t.Occurrence)
            .WithMany(o => o.TimeSplits)
            .HasForeignKey(t => t.OccurrenceId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<OccurrenceTimeSplit>()
            .HasOne(t => t.WorkType)
            .WithMany()
            .HasForeignKey(t => t.WorkTypeId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<OccurrenceTimeSplit>()
            .HasIndex(t => new { t.OccurrenceId, t.WorkTypeId })
            .IsUnique();

        modelBuilder.Entity<PushDevice>()
            .HasOne(d => d.User)
            .WithMany()
            .HasForeignKey(d => d.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<PushDevice>()
            .HasIndex(d => d.Token)
            .IsUnique();

        modelBuilder.Entity<ReminderDelivery>()
            .HasOne<Occurrence>()
            .WithMany()
            .HasForeignKey(d => d.OccurrenceId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<ReminderDelivery>()
            .HasIndex(d => d.OccurrenceId);
    }
}

public class LoomDbContextFactory : IDesignTimeDbContextFactory<LoomDbContext>
{
    public LoomDbContext CreateDbContext(string[] args)
    {
        var options = new DbContextOptionsBuilder<LoomDbContext>()
            .UseSqlite("Data Source=loom-design.db")
            .Options;
        return new LoomDbContext(options);
    }
}
