using System.Text.Json.Nodes;
using Legan.Application.Abstractions;
using Legan.Application.Common;
using Legan.Application.Contracts;
using Legan.Domain.History;
using Legan.Domain.Serialization;

namespace Legan.Application.Admin;

public sealed class ListArchive(IScheduleRepository repo)
{
    public async Task<JsonObject> ExecuteAsync() =>
        new() { ["items"] = new JsonArray((await repo.GetArchiveAsync()).Items!.Select(x => (JsonNode?)Snapshotter.Summary(x)).ToArray()) };
}

public sealed class GetArchiveItem(IScheduleRepository repo)
{
    public async Task<JsonNode?> ExecuteAsync(string id) =>
        (await repo.GetArchiveAsync()).Items!.FirstOrDefault(x => (x?.Id ?? "") == id) is { } item ? LeganJson.ToNode(item) : null;
}

// Approves and archives the current schedule (a frozen copy used by the fairness before/after comparison).
public sealed class CreateArchive(IScheduleRepository repo, IWriteGate gate, IClock clock)
{
    public async Task<Result<JsonObject>> ExecuteAsync(ArchiveInput input, string actor)
    {
        var name = (input.Name ?? "").Trim(); var note = (input.Note ?? "").Trim();
        if (name.Length is 0 or > 150 || note.Length > 500) return Failure.Invalid("Invalid name");
        await gate.WaitAsync();
        try
        {
            var state = await repo.GetStateAsync();
            if (state.Assignments!.Count == 0) return new Failure(400, "empty", "Nothing to archive");
            var store = await repo.GetArchiveAsync();
            var snap = Snapshotter.Create(state, name, note, actor, clock.UtcNow);
            Snapshotter.Add(store, snap);
            repo.StageArchive(store);
            await AuditTrail.RecordAsync(repo, clock, actor, "archive", "اعتماد وأرشفة الجدول: " + name);
            await repo.SaveChangesAsync();
            return Snapshotter.Summary(snap);
        }
        finally { gate.Release(); }
    }
}

// Dean only (checked by the API).
public sealed class DeleteArchive(IScheduleRepository repo, IWriteGate gate, IClock clock)
{
    public async Task<Result<bool>> ExecuteAsync(string id, string actor)
    {
        await gate.WaitAsync();
        try
        {
            var store = await repo.GetArchiveAsync();
            var item = store.Items!.FirstOrDefault(x => (x?.Id ?? "") == id);
            if (item == null) return Failure.NotFound;
            store.Items!.Remove(item);
            repo.StageArchive(store);
            await AuditTrail.RecordAsync(repo, clock, actor, "archive", "حذف نسخة من الأرشيف: " + (item.Name ?? ""));
            await repo.SaveChangesAsync();
            return true;
        }
        finally { gate.Release(); }
    }
}

public sealed class GetAuditLog(IScheduleRepository repo)
{
    public async Task<JsonObject> ExecuteAsync(int? skip, int? take)
    {
        var items = (await repo.GetAuditAsync()).Items!;
        var s0 = Math.Max(0, skip ?? 0); var t0 = Math.Clamp(take ?? 50, 1, 200);
        return new JsonObject { ["total"] = items.Count, ["items"] = new JsonArray(items.Skip(s0).Take(t0).Select(LeganJson.ToNodeOrNull).ToArray()) };
    }
}
