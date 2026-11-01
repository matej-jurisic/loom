using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Loom.Core.Migrations
{
    /// <inheritdoc />
    public partial class AddActivityRepeatUnit : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "RepeatAfterDays",
                table: "Activities",
                newName: "RepeatEvery");

            migrationBuilder.AddColumn<string>(
                name: "RepeatUnit",
                table: "Activities",
                type: "TEXT",
                nullable: false,
                defaultValue: "day");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "RepeatUnit",
                table: "Activities");

            migrationBuilder.RenameColumn(
                name: "RepeatEvery",
                table: "Activities",
                newName: "RepeatAfterDays");
        }
    }
}
