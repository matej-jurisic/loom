using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Loom.Core.Migrations
{
    /// <inheritdoc />
    public partial class OccurrenceGoals : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "OccurrenceGoals",
                columns: table => new
                {
                    GoalId = table.Column<Guid>(type: "TEXT", nullable: false),
                    OccurrenceId = table.Column<Guid>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OccurrenceGoals", x => new { x.GoalId, x.OccurrenceId });
                    table.ForeignKey(
                        name: "FK_OccurrenceGoals_Goals_GoalId",
                        column: x => x.GoalId,
                        principalTable: "Goals",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_OccurrenceGoals_Occurrences_OccurrenceId",
                        column: x => x.OccurrenceId,
                        principalTable: "Occurrences",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_OccurrenceGoals_OccurrenceId",
                table: "OccurrenceGoals",
                column: "OccurrenceId");

            // Every occurrence starts with the goals it counted toward through its activity.
            migrationBuilder.Sql("""
                INSERT INTO OccurrenceGoals (OccurrenceId, GoalId)
                SELECT o.Id, ag.GoalId FROM Occurrences o JOIN ActivityGoals ag ON ag.ActivityId = o.ActivityId;
                """);
            // An event's goals live on its occurrence alone.
            migrationBuilder.Sql("DELETE FROM ActivityGoals WHERE ActivityId IN (SELECT Id FROM Activities WHERE Kind = 'event');");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                INSERT OR IGNORE INTO ActivityGoals (ActivityId, GoalId)
                SELECT o.ActivityId, og.GoalId FROM OccurrenceGoals og
                JOIN Occurrences o ON o.Id = og.OccurrenceId
                JOIN Activities a ON a.Id = o.ActivityId
                WHERE a.Kind = 'event';
                """);

            migrationBuilder.DropTable(
                name: "OccurrenceGoals");
        }
    }
}
