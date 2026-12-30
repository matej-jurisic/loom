using Loom.Core.Dtos;
using Loom.Core.Enums;
using Loom.Core.Services;
using System.Security.Claims;

namespace Loom.Api.Endpoints;

public static class OccurrenceEndpoints
{
    public static void MapOccurrenceEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/occurrences").RequireAuthorization();

        group.MapGet("/", async (
            ClaimsPrincipal principal, OccurrenceService svc,
            string? status, DateTimeOffset? startFrom, DateTimeOffset? endBefore, bool floating = false, Guid? goalId = null, Guid? activityId = null, Guid? sourceId = null, bool undated = false, bool includeArchived = false) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            EventStatus? filter = null;
            if (status is not null && Enum.TryParse<EventStatus>(status, ignoreCase: true, out var parsed))
                filter = parsed;

            return Results.Ok(await svc.ListAsync(userId.Value, filter, startFrom, endBefore, floating, goalId, activityId, sourceId, undated, includeArchived));
        });

        group.MapDelete("/", async (ClaimsPrincipal principal, OccurrenceService svc, bool pastOnly = false) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            await svc.ClearAllAsync(userId.Value, pastOnly);
            return Results.NoContent();
        });

        group.MapGet("/{id:guid}", async (Guid id, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.GetAsync(id, userId.Value);
            return result.IsSuccess ? Results.Ok(result.Value) : result.Error!.ToProblem();
        });

        group.MapPost("/", async (CreateOccurrenceRequest req, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.CreateAsync(userId.Value, req);
            return result.IsSuccess
                ? Results.Created($"/api/occurrences/{result.Value!.Id}", result.Value)
                : result.Error!.ToProblem();
        });

        group.MapPatch("/{id:guid}", async (Guid id, PatchOccurrenceRequest req, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.PatchAsync(id, userId.Value, req);
            return result.IsSuccess ? Results.Ok(result.Value) : result.Error!.ToProblem();
        });

        group.MapPatch("/", async (BulkEditOccurrencesRequest req, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.BulkEditAsync(userId.Value, req);
            return result.IsSuccess ? Results.NoContent() : result.Error!.ToProblem();
        });

        group.MapDelete("/{id:guid}", async (Guid id, ClaimsPrincipal principal, OccurrenceService svc, bool again = false) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.DeleteAsync(id, userId.Value, again);
            if (!result.IsSuccess) return result.Error!.ToProblem();
            return result.Value is { } copy ? Results.Ok(copy) : Results.NoContent();
        });

        group.MapPost("/{id:guid}/status", async (Guid id, SetOccurrenceStatusRequest req, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.SetStatusAsync(id, userId.Value, req.Status);
            return result.IsSuccess ? Results.Ok(result.Value) : result.Error!.ToProblem();
        });

        group.MapPost("/{id:guid}/repeat", async (Guid id, RepeatOccurrenceRequest req, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.RepeatAsync(id, userId.Value, req);
            return result.IsSuccess
                ? Results.Created($"/api/occurrences/{result.Value!.Id}", result.Value)
                : result.Error!.ToProblem();
        });

        group.MapPut("/order", async (ReorderOccurrencesRequest req, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.ReorderAsync(userId.Value, req);
            return result.IsSuccess ? Results.NoContent() : result.Error!.ToProblem();
        });

        group.MapPost("/{id:guid}/subtasks", async (Guid id, CreateOccurrenceSubtaskRequest req, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.CreateSubtaskAsync(id, userId.Value, req);
            return result.IsSuccess ? Results.Ok(result.Value) : result.Error!.ToProblem();
        });

        group.MapPut("/{id:guid}/subtasks/{subtaskId:guid}", async (Guid id, Guid subtaskId, UpdateOccurrenceSubtaskRequest req, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.UpdateSubtaskAsync(id, subtaskId, userId.Value, req);
            return result.IsSuccess ? Results.Ok(result.Value) : result.Error!.ToProblem();
        });

        group.MapDelete("/{id:guid}/subtasks/{subtaskId:guid}", async (Guid id, Guid subtaskId, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.DeleteSubtaskAsync(id, subtaskId, userId.Value);
            return result.IsSuccess ? Results.Ok(result.Value) : result.Error!.ToProblem();
        });

        group.MapPost("/{id:guid}/subtasks/{subtaskId:guid}/toggle", async (Guid id, Guid subtaskId, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.ToggleSubtaskAsync(id, subtaskId, userId.Value);
            return result.IsSuccess ? Results.Ok(result.Value) : result.Error!.ToProblem();
        });

        group.MapPost("/event", async (CreateEventRequest req, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.CreateEventAsync(userId.Value, req);
            return result.IsSuccess
                ? Results.Created($"/api/occurrences/{result.Value!.Id}", result.Value)
                : result.Error!.ToProblem();
        });

        group.MapPut("/{id:guid}/event", async (Guid id, UpdateEventRequest req, ClaimsPrincipal principal, OccurrenceService svc) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var result = await svc.UpdateEventAsync(id, userId.Value, req);
            return result.IsSuccess ? Results.Ok(result.Value) : result.Error!.ToProblem();
        });
    }
}
