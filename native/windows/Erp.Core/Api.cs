using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Erp.Core;

/// <summary>No usable answer. The server may or may not have seen the request.</summary>
public sealed class UnreachableException() : Exception(Texts.Tr("Cannot reach the server. You may be offline."));

/// <summary>The server refused the request; the message is its reason.</summary>
public sealed class RefusedException(int status, string message) : Exception(message)
{
    public int Status => status;

    /// <summary>The same request may work later, so it must not be marked as refused.</summary>
    public bool TryLater => status is 401 or 408 or 429 or >= 500;
}

public sealed class Api(HttpMessageHandler handler)
{
    readonly HttpClient http = new(handler) { Timeout = Timeout.InfiniteTimeSpan };

    public string Server { get; set; } = ServerAddress.Default;
    public string? Token { get; set; }

    public event Action<bool>? Reached;
    /// <summary>The server no longer accepts this token.</summary>
    public event Action<string>? TokenRejected;

    public async Task<bool> Answers(string server, CancellationToken cancel = default)
    {
        using var limit = Limit(10, cancel);
        try
        {
            using var answer = await http.GetAsync(server + "/up", limit.Token).ConfigureAwait(false);
            return answer.IsSuccessStatusCode;
        }
        catch (Exception e) when (!cancel.IsCancellationRequested && e is HttpRequestException or OperationCanceledException)
        {
            return false;
        }
    }

    public Task<JsonElement> Get(string path, CancellationToken cancel = default) => Send(HttpMethod.Get, path, null, 60, cancel);

    public Task<JsonElement> Post(string path, string json, CancellationToken cancel = default) => Send(HttpMethod.Post, path, json, 20, cancel);

    public Task<JsonElement> Put(string path, string json) => Send(HttpMethod.Put, path, json, 20, default);

    public Task<JsonElement> Patch(string path, string json) => Send(HttpMethod.Patch, path, json, 20, default);

    public Task<JsonElement> Delete(string path, CancellationToken cancel = default) => Send(HttpMethod.Delete, path, null, 20, cancel);

    public async Task<byte[]> Pdf(string path) => (await Exchange(HttpMethod.Get, path, null, 60, true, default).ConfigureAwait(false)).Content;

    async Task<JsonElement> Send(HttpMethod method, string path, string? json, int seconds, CancellationToken cancel) =>
        (await Exchange(method, path, json, seconds, false, cancel).ConfigureAwait(false)).Body!.Value;

    /// <summary>One request. A good answer has what was asked for: a PDF or JSON.</summary>
    async Task<(byte[] Content, JsonElement? Body)> Exchange(HttpMethod method, string path, string? json, int seconds, bool pdf, CancellationToken cancel)
    {
        var token = Token;
        using var request = new HttpRequestMessage(method, $"{Server}/api/v1/{path}");
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (token != null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (Texts.IsHindi) request.Headers.Add("X-Language", "hi");
        if (json != null) request.Content = new StringContent(json, Encoding.UTF8, "application/json");

        using var limit = Limit(seconds, cancel);
        HttpStatusCode status;
        byte[] content;
        JsonElement? body;
        try
        {
            using var answer = await http.SendAsync(request, limit.Token).ConfigureAwait(false);
            status = answer.StatusCode;
            content = await answer.Content.ReadAsByteArrayAsync(limit.Token).ConfigureAwait(false);
            var isPdf = content.AsSpan().StartsWith("%PDF-"u8);
            if (answer.IsSuccessStatusCode && pdf != isPdf) throw new HttpRequestException();
            body = isPdf ? null : Parse(await answer.Content.ReadAsStringAsync(limit.Token).ConfigureAwait(false));
        }
        catch (Exception e) when (!cancel.IsCancellationRequested && e is HttpRequestException or IOException or OperationCanceledException)
        {
            throw Unreachable();
        }

        // A 2xx page that is not JSON comes from something in between, such as a Wi-Fi login page
        var success = (int)status is >= 200 and < 300;
        if ((int)status is 502 or 503 or 504 || (success && !pdf && body == null)) throw Unreachable();
        Reached?.Invoke(true);
        if (success) return (content, body);
        if (status == HttpStatusCode.Unauthorized && token != null) TokenRejected?.Invoke(token);
        throw new RefusedException((int)status, Reason(body));
    }

    UnreachableException Unreachable()
    {
        Reached?.Invoke(false);
        return new();
    }

    static CancellationTokenSource Limit(int seconds, CancellationToken cancel)
    {
        var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        limit.CancelAfter(TimeSpan.FromSeconds(seconds));
        return limit;
    }

    static JsonElement? Parse(string text)
    {
        try { return JsonSerializer.Deserialize<JsonElement>(text); }
        catch (JsonException) { return null; }
    }

    static string Reason(JsonElement? body)
    {
        if (body is { ValueKind: JsonValueKind.Object } answer)
        {
            if (answer.TryGetProperty("errors", out var errors) && errors.ValueKind == JsonValueKind.Object)
            {
                var texts = errors.EnumerateObject()
                    .SelectMany(field => field.Value.ValueKind == JsonValueKind.Array ? field.Value.EnumerateArray().Select(t => t.ToString()) : [field.Value.ToString()]);
                var all = string.Join("\n", texts);
                if (all != "") return all;
            }
            if (answer.TryGetProperty("message", out var message) && message.ToString() is { Length: > 0 } text) return text;
        }
        return Texts.Tr("Something went wrong. Please try again.");
    }
}
