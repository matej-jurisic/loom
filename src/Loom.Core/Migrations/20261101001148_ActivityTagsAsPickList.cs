using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Loom.Core.Migrations
{
    /// <summary>
    /// Activity tags stop being inherited: an activity's tags become the list its occurrences pick
    /// from, and an occurrence carries only its own. Each occurrence keeps the tags it showed before
    /// (its activity's are copied onto it), and each activity's list gains any tag its occurrences
    /// carried on their own. An event's backing activity keeps no list.
    /// </summary>
    public partial class ActivityTagsAsPickList : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                INSERT OR IGNORE INTO "OccurrenceTags" ("OccurrenceId", "TagId")
                SELECT o."Id", at."TagId"
                FROM "Occurrences" o
                JOIN "ActivityTags" at ON at."ActivityId" = o."ActivityId";
                """);

            migrationBuilder.Sql("""
                INSERT OR IGNORE INTO "ActivityTags" ("ActivityId", "TagId")
                SELECT DISTINCT o."ActivityId", ot."TagId"
                FROM "OccurrenceTags" ot
                JOIN "Occurrences" o ON o."Id" = ot."OccurrenceId"
                JOIN "Activities" a ON a."Id" = o."ActivityId"
                WHERE a."Kind" <> 'event';
                """);

            migrationBuilder.Sql("""
                DELETE FROM "ActivityTags"
                WHERE "ActivityId" IN (SELECT "Id" FROM "Activities" WHERE "Kind" = 'event');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Data only, and the effective tags are unchanged by Up, so there is nothing to undo.
        }
    }
}
