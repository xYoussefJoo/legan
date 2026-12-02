using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Legan.Domain.Requests;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;

namespace Legan.Application.Public;

// What the public site and the member portal may see. Phone numbers, access codes and the schedule's excuse
// reasons never leave through these projections; a member sees only their own requests.
public static class PublicProjections
{
    public static Staff? FindStaffByCode(ScheduleState state, string? code)
    {
        if (code == null || !Regex.IsMatch(code, StateConstants.CodePattern)) return null;
        return (state.Staff ?? []).OfType<Staff>().FirstOrDefault(p => (p.Code ?? "") == code && p.Active != false);
    }

    public static JsonObject Request(AbsenceRequest r) => new()
    {
        ["id"] = r.Id ?? "", ["kind"] = r.Kind ?? "", ["dateFrom"] = r.DateFrom ?? "", ["dateTo"] = r.DateTo ?? "",
        ["start"] = r.Start ?? "", ["end"] = r.End ?? "", ["reason"] = r.Reason ?? "", ["status"] = r.Status ?? "",
        ["decisionNote"] = r.DecisionNote ?? "", ["created"] = r.Created ?? "",
        ["weekdays"] = LeganJson.ToNodeOrNull(r.Weekdays) ?? new JsonArray(), ["dates"] = LeganJson.ToNodeOrNull(r.Dates) ?? new JsonArray(),
        ["track"] = r.Track ?? "", ["decidedAt"] = r.DecidedAt ?? "",
    };

    // A raw stored value as a node (missing or null → null).
    public static JsonNode? Raw(JsonElement e) => e.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null ? null : JsonNode.Parse(e.GetRawText());
}
