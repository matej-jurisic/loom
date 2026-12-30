using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Loom.Core.Data;
using Xunit;

namespace Loom.Tests.Unit;

/// <summary>
/// The deploy applies migrations unattended (<c>Database:MigrateOnStartup</c> is true in
/// docker-compose), and every other test builds its schema with <c>EnsureCreated()</c> - so without
/// this, nothing exercises the migration path at all and a broken migration would first be noticed
/// by the container failing to boot.
/// <para>
/// A file database rather than <c>:memory:</c>: SQLite's ALTER TABLE support is limited enough that
/// EF rebuilds tables, and the file path is what a real deploy runs against.
/// </para>
/// </summary>
public class MigrationTests : IDisposable
{
    private readonly string _path = Path.Combine(
        Path.GetTempPath(), $"loom-migrate-{Guid.NewGuid():N}.db");

    private LoomDbContext NewContext() =>
        new(new DbContextOptionsBuilder<LoomDbContext>()
            .UseSqlite($"Data Source={_path}")
            .Options);

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        if (File.Exists(_path)) File.Delete(_path);
    }

    [Fact]
    public void Migrate_applies_the_whole_chain_from_empty()
    {
        using var db = NewContext();

        db.Database.Migrate();

        Assert.Empty(db.Database.GetPendingMigrations());
    }

    /// <summary>
    /// Microsoft.Data.Sqlite binds a <see cref="Guid"/> parameter as UPPER-case TEXT and SQLite
    /// compares TEXT case-sensitively, so a row whose id was written as lower-case hex lists fine -
    /// <see cref="Guid.Parse(string)"/> ignores case - but matches nothing by key: every update,
    /// delete and FK lookup on it 404s. Listing rows cannot catch that; only a query can.
    /// </summary>
    [Fact]
    public void Migrated_schema_round_trips_a_row_by_id()
    {
        using var db = NewContext();
        db.Database.Migrate();

        var user = new Core.Entities.User { Username = "u", PasswordHash = "x", Timezone = "UTC" };
        db.Users.Add(user);
        db.Activities.Add(new Core.Entities.Activity { UserId = user.Id, Title = "run" });
        db.SaveChanges();

        Assert.NotNull(db.Users.AsNoTracking().FirstOrDefault(u => u.Id == user.Id));
        foreach (var id in db.Activities.AsNoTracking().Select(a => a.Id).ToList())
            Assert.NotNull(db.Activities.AsNoTracking().FirstOrDefault(a => a.Id == id));
    }

    [Fact]
    public void Migrate_carries_a_single_goal_link_into_the_join_table()
    {
        var userId = Guid.NewGuid();
        var goalId = Guid.NewGuid();
        var linkedId = Guid.NewGuid();
        var unlinkedId = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;

        using (var before = NewContext())
        {
            before.GetService<IMigrator>().Migrate("RemoveGoalKind");
            before.Database.ExecuteSqlRaw(
                "INSERT INTO Users (Id, Username, PasswordHash, Timezone, CreatedAt) VALUES ({0}, 'u', 'x', 'UTC', {1})",
                userId, now);
            before.Database.ExecuteSqlRaw(
                "INSERT INTO Goals (Id, UserId, Title, Status, CreatedAt) VALUES ({0}, {1}, 'Practice', 'active', {2})",
                goalId, userId, now);
            before.Database.ExecuteSqlRaw(
                "INSERT INTO Activities (Id, UserId, Title, Kind, GoalId, CreatedAt) VALUES ({0}, {1}, 'Scales', 'activity', {2}, {3})",
                linkedId, userId, goalId, now);
            before.Database.ExecuteSqlRaw(
                "INSERT INTO Activities (Id, UserId, Title, Kind, CreatedAt) VALUES ({0}, {1}, 'Chores', 'activity', {2})",
                unlinkedId, userId, now);
        }

        using var db = NewContext();
        db.Database.Migrate();

        var linked = db.Activities.AsNoTracking().Include(a => a.Goals).Single(a => a.Id == linkedId);
        var unlinked = db.Activities.AsNoTracking().Include(a => a.Goals).Single(a => a.Id == unlinkedId);
        Assert.Equal(goalId, Assert.Single(linked.Goals).Id);
        Assert.Empty(unlinked.Goals);
        Assert.Single(db.Activities.AsNoTracking().Where(a => a.Goals.Any(g => g.Id == goalId)));
    }

    [Fact]
    public void Migrate_copies_activity_goals_onto_their_occurrences()
    {
        Guid goalId, lectureId, meetupId, lectureOccId, meetupOccId, plainOccId;
        using (var before = NewContext())
        {
            // Only the join table is new, so the current model can seed the rows.
            before.GetService<IMigrator>().Migrate("PinnedLists");
            var user = new Core.Entities.User { Username = "u", PasswordHash = "x", Timezone = "UTC" };
            var goal = new Core.Entities.Goal { UserId = user.Id, Title = "Algebra" };
            var lecture = new Core.Entities.Activity { UserId = user.Id, Title = "Lecture", Goals = [goal] };
            var meetup = new Core.Entities.Activity { UserId = user.Id, Title = "Meetup", Kind = Core.Enums.ActivityKind.@event, Goals = [goal] };
            var chores = new Core.Entities.Activity { UserId = user.Id, Title = "Chores" };
            var lectureOcc = new Core.Entities.Occurrence { UserId = user.Id, ActivityId = lecture.Id };
            var meetupOcc = new Core.Entities.Occurrence { UserId = user.Id, ActivityId = meetup.Id };
            var plainOcc = new Core.Entities.Occurrence { UserId = user.Id, ActivityId = chores.Id };
            before.AddRange(user, goal, lecture, meetup, chores, lectureOcc, meetupOcc, plainOcc);
            before.SaveChanges();
            (goalId, lectureId, meetupId, lectureOccId, meetupOccId, plainOccId) =
                (goal.Id, lecture.Id, meetup.Id, lectureOcc.Id, meetupOcc.Id, plainOcc.Id);
        }

        using var db = NewContext();
        db.Database.Migrate();

        List<Guid> OccGoals(Guid id) => db.Occurrences.AsNoTracking().Where(o => o.Id == id)
            .SelectMany(o => o.Goals).Select(g => g.Id).ToList();
        List<Guid> ActGoals(Guid id) => db.Activities.AsNoTracking().Where(a => a.Id == id)
            .SelectMany(a => a.Goals).Select(g => g.Id).ToList();

        Assert.Equal([goalId], OccGoals(lectureOccId));
        Assert.Equal([goalId], OccGoals(meetupOccId));
        Assert.Empty(OccGoals(plainOccId));
        Assert.Equal([goalId], ActGoals(lectureId));
        Assert.Empty(ActGoals(meetupId));
    }

    [Fact]
    public void Migrate_turns_activity_tags_into_a_pick_list_without_changing_what_occurrences_show()
    {
        Guid workId, eventActivityId, plainOccId, remoteOccId, eventOccId, workTagId, remoteTagId;
        using (var before = NewContext())
        {
            // The pick-list migration changes no schema, so the current model can seed the rows.
            before.GetService<IMigrator>().Migrate("AddActivityRepeatUnit");
            // Columns added after that point are stood in for while seeding, then dropped so their migrations still run.
            before.Database.ExecuteSqlRaw("ALTER TABLE Activities ADD COLUMN IsArchived INTEGER NOT NULL DEFAULT 0");
            before.Database.ExecuteSqlRaw("ALTER TABLE Activities ADD COLUMN PlanLeadDays INTEGER NULL");
            before.Database.ExecuteSqlRaw("ALTER TABLE Occurrences ADD COLUMN PlanLeadDays INTEGER NULL");
            before.Database.ExecuteSqlRaw("ALTER TABLE Activities ADD COLUMN NoSessionsNeeded INTEGER NOT NULL DEFAULT 0");
            before.Database.ExecuteSqlRaw("ALTER TABLE Occurrences ADD COLUMN IsArchived INTEGER NOT NULL DEFAULT 0");
            var user = new Core.Entities.User { Username = "u", PasswordHash = "x", Timezone = "UTC" };
            var work = new Core.Entities.Tag { UserId = user.Id, Name = "Work" };
            var remote = new Core.Entities.Tag { UserId = user.Id, Name = "Remote" };
            var job = new Core.Entities.Activity { UserId = user.Id, Title = "Job", Tags = [work] };
            var meetup = new Core.Entities.Activity { UserId = user.Id, Title = "Meetup", Kind = Core.Enums.ActivityKind.@event, Tags = [work] };
            var plain = new Core.Entities.Occurrence { UserId = user.Id, ActivityId = job.Id };
            var tagged = new Core.Entities.Occurrence { UserId = user.Id, ActivityId = job.Id, Tags = [remote] };
            var ev = new Core.Entities.Occurrence { UserId = user.Id, ActivityId = meetup.Id };
            before.AddRange(user, work, remote, job, meetup, plain, tagged, ev);
            before.SaveChanges();
            before.Database.ExecuteSqlRaw("ALTER TABLE Activities DROP COLUMN IsArchived");
            before.Database.ExecuteSqlRaw("ALTER TABLE Activities DROP COLUMN PlanLeadDays");
            before.Database.ExecuteSqlRaw("ALTER TABLE Activities DROP COLUMN NoSessionsNeeded");
            before.Database.ExecuteSqlRaw("ALTER TABLE Occurrences DROP COLUMN PlanLeadDays");
            before.Database.ExecuteSqlRaw("ALTER TABLE Occurrences DROP COLUMN IsArchived");
            (workId, eventActivityId, plainOccId, remoteOccId, eventOccId, workTagId, remoteTagId) =
                (job.Id, meetup.Id, plain.Id, tagged.Id, ev.Id, work.Id, remote.Id);
        }

        using var db = NewContext();
        db.Database.Migrate();

        List<Guid> OccTags(Guid id) => db.Occurrences.AsNoTracking().Where(o => o.Id == id)
            .SelectMany(o => o.Tags).Select(t => t.Id).ToList();
        List<Guid> ActTags(Guid id) => db.Activities.AsNoTracking().Where(a => a.Id == id)
            .SelectMany(a => a.Tags).Select(t => t.Id).ToList();

        Assert.Equal([workTagId], OccTags(plainOccId));
        Assert.Equal(new[] { workTagId, remoteTagId }.Order(), OccTags(remoteOccId).Order());
        Assert.Equal([workTagId], OccTags(eventOccId));
        Assert.Equal(new[] { workTagId, remoteTagId }.Order(), ActTags(workId).Order());
        Assert.Empty(ActTags(eventActivityId));
    }
}
