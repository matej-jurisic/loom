using Microsoft.EntityFrameworkCore;
using Loom.Core.Common;
using Loom.Core.Data;
using Loom.Core.Dtos;
using Loom.Core.Entities;

namespace Loom.Core.Services;

public class OccurrenceListService(LoomDbContext db)
{
    // Mirror the client's StatusFilter / OccurrenceGroupBy / OccurrenceSort and NONE_FILTER (lib/occurrenceView.ts).
    private static readonly string[] Statuses = ["open", "done", "skipped", "all"];
    private static readonly string[] GroupBys = ["when", "category", "tag", "goal", "activity", "source", "none"];
    private static readonly string[] Sorts = ["manual", "date", "latest", "title", "created", "oldest", "deadline"];
    private const int MaxSortLevels = 3;
    private const string NoneFilter = "none";
    private const int MaxSearchLength = 255;

    public async Task<List<OccurrenceListDto>> ListAsync(Guid userId)
    {
        var lists = await db.OccurrenceLists.AsNoTracking().Where(l => l.UserId == userId).ToListAsync();
        return lists
            .OrderBy(l => l.SortOrder)
            .ThenBy(l => l.Name, StringComparer.OrdinalIgnoreCase)
            .Select(OccurrenceListDto.FromEntity).ToList();
    }

    public async Task<Result<OccurrenceListDto>> CreateAsync(Guid userId, SaveOccurrenceListRequest req)
    {
        var list = new OccurrenceList { UserId = userId, Name = "" };
        var err = await ApplyAsync(list, userId, req);
        if (err is not null) return Result<OccurrenceListDto>.Fail(err);

        list.SortOrder = (await db.OccurrenceLists.Where(l => l.UserId == userId).MaxAsync(l => (int?)l.SortOrder) ?? -1) + 1;
        db.OccurrenceLists.Add(list);
        await db.SaveChangesAsync();
        return Result<OccurrenceListDto>.Success(OccurrenceListDto.FromEntity(list));
    }

    public async Task<Result<OccurrenceListDto>> UpdateAsync(Guid id, Guid userId, SaveOccurrenceListRequest req)
    {
        var list = await db.OccurrenceLists.FirstOrDefaultAsync(l => l.Id == id && l.UserId == userId);
        if (list is null) return Result<OccurrenceListDto>.Fail(new Error(ErrorType.NotFound, "List not found."));

        var err = await ApplyAsync(list, userId, req);
        if (err is not null) return Result<OccurrenceListDto>.Fail(err);

        await db.SaveChangesAsync();
        return Result<OccurrenceListDto>.Success(OccurrenceListDto.FromEntity(list));
    }

    public async Task<Result> SetPinnedAsync(Guid id, Guid userId, PinOccurrenceListRequest req)
    {
        var list = await db.OccurrenceLists.FirstOrDefaultAsync(l => l.Id == id && l.UserId == userId);
        if (list is null) return Result.Fail(new Error(ErrorType.NotFound, "List not found."));
        list.IsPinned = req.Pinned;
        await db.SaveChangesAsync();
        return Result.Success();
    }

    public async Task<Result> DeleteAsync(Guid id, Guid userId)
    {
        var list = await db.OccurrenceLists.FirstOrDefaultAsync(l => l.Id == id && l.UserId == userId);
        if (list is null) return Result.Fail(new Error(ErrorType.NotFound, "List not found."));
        db.OccurrenceLists.Remove(list);
        await db.SaveChangesAsync();
        return Result.Success();
    }

    public async Task<Result> ReorderAsync(Guid userId, ReorderOccurrenceListsRequest req)
    {
        var ids = req.ListIds ?? [];
        if (ids.Distinct().Count() != ids.Count)
            return Result.Fail(new Error(ErrorType.Validation, "A list can only appear once."));

        var lists = await db.OccurrenceLists.Where(l => l.UserId == userId).ToDictionaryAsync(l => l.Id);
        if (ids.Count != lists.Count || ids.Any(id => !lists.ContainsKey(id)))
            return Result.Fail(new Error(ErrorType.Validation, "The order must name every list exactly once."));

        for (var i = 0; i < ids.Count; i++) lists[ids[i]].SortOrder = i;
        await db.SaveChangesAsync();
        return Result.Success();
    }

    // Full replace: every field of the request overwrites the list's. The pin is not part of it (SetPinnedAsync).
    private async Task<Error?> ApplyAsync(OccurrenceList list, Guid userId, SaveOccurrenceListRequest req)
    {
        var err = Validators.ValidateTitle(req.Name, "Name");
        if (err is not null) return err;

        var name = req.Name.Trim();
        var names = await db.OccurrenceLists
            .Where(l => l.UserId == userId && l.Id != list.Id)
            .Select(l => l.Name)
            .ToListAsync();
        if (names.Any(n => string.Equals(n, name, StringComparison.OrdinalIgnoreCase)))
            return new Error(ErrorType.Conflict, "A list with that name already exists.");

        var status = Blank(req.Status) ?? "open";
        if (!Statuses.Contains(status))
            return new Error(ErrorType.Validation, "Unknown status filter.");

        var groupBy = Blank(req.GroupBy);
        if (groupBy is not null && !GroupBys.Contains(groupBy))
            return new Error(ErrorType.Validation, "Unknown grouping.");

        var sort = (req.Sort ?? []).Select(s => s.Trim()).ToList();
        if (sort.Count > MaxSortLevels)
            return new Error(ErrorType.Validation, $"A list sorts by at most {MaxSortLevels} keys.");
        if (sort.Any(s => !Sorts.Contains(s)))
            return new Error(ErrorType.Validation, "Unknown sort.");
        if (sort.Distinct().Count() != sort.Count)
            return new Error(ErrorType.Validation, "A sort key can only appear once.");

        var search = Blank(req.Search);
        if (search is { Length: > MaxSearchLength })
            return new Error(ErrorType.Validation, $"Search cannot exceed {MaxSearchLength} characters.");

        var categories = Picks(req.Category);
        var tags = Picks(req.Tag);
        var goal = Blank(req.Goal);
        foreach (var pick in categories)
            if (await ParseRefAsync(pick, id => db.Categories.AnyAsync(c => c.Id == id && c.UserId == userId)) is false)
                return new Error(ErrorType.Validation, "Category not found.");
        foreach (var pick in tags)
            if (await ParseRefAsync(pick, id => db.Tags.AnyAsync(t => t.Id == id && t.UserId == userId)) is false)
                return new Error(ErrorType.Validation, "Tag not found.");
        if (await ParseRefAsync(goal, id => db.Goals.AnyAsync(g => g.Id == id && g.UserId == userId)) is false)
            return new Error(ErrorType.Validation, "Goal not found.");
        var deadline = Blank(req.Deadline);
        if (await ParseRefAsync(deadline, id => db.Occurrences.AnyAsync(o => o.Id == id && o.UserId == userId)) is false)
            return new Error(ErrorType.Validation, "Deadline not found.");

        list.Name = name;
        list.Status = status;
        list.Category = JoinPicks(categories);
        list.Tag = JoinPicks(tags);
        list.Goal = goal is null or NoneFilter ? goal : Guid.Parse(goal).ToString();
        list.Deadline = deadline is null or NoneFilter ? deadline : Guid.Parse(deadline).ToString();
        list.Search = search;
        list.GroupBy = groupBy;
        list.Sort = sort.Count > 0 ? string.Join(',', sort) : null;
        return null;
    }

    private static string? Blank(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    // Category and tag take several picks, comma-separated; any of them matches.
    private static string[] Picks(string? s) =>
        (s ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    // Sorted like the client's togglePick, so equal sets compare equal.
    private static string? JoinPicks(string[] picks) =>
        picks.Length == 0
            ? null
            : string.Join(',', picks.Select(p => p == NoneFilter ? p : Guid.Parse(p).ToString()).Distinct().Order(StringComparer.Ordinal));

    // null and "none" need no lookup; anything else must be an id the user owns.
    private static async Task<bool> ParseRefAsync(string? value, Func<Guid, Task<bool>> exists)
    {
        if (value is null or NoneFilter) return true;
        return Guid.TryParse(value, out var id) && await exists(id);
    }
}
