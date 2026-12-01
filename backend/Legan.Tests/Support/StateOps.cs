using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;

namespace Legan.Tests.Support;

public static class StateOps
{
    public static async Task<JsonObject> GetState(this HttpClient admin) =>
        (await (await admin.GetAsync("/api/admin/state")).ReadJson()).AsObject();

    public static Task<HttpResponseMessage> PutState(this HttpClient admin, JsonNode state) =>
        admin.PutAsync("/api/admin/state", new StringContent(state.ToJsonString(), Encoding.UTF8, "application/json"));

    // GET the state, let the caller change it, PUT it back; fails the test on a non-success status.
    public static async Task<JsonObject> EditState(this HttpClient admin, Action<JsonObject> change)
    {
        var s = await admin.GetState();
        change(s);
        var r = await admin.PutState(s);
        if (!r.IsSuccessStatusCode) throw new InvalidOperationException($"PUT state {(int)r.StatusCode}: {await r.Content.ReadAsStringAsync()}");
        return s;
    }

    public static Task<HttpResponseMessage> PostJson(this HttpClient c, string url, JsonNode body) =>
        c.PostAsync(url, new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"));

    public static Task<HttpResponseMessage> Post(this HttpClient c, string url, object body) => c.PostAsJsonAsync(url, body);
}
