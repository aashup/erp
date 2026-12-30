using System.Net;
using System.Net.Sockets;

namespace Erp.Core;

public static class ServerAddress
{
    public const string Default = "https://api.xtrox.com";

    /// <summary>The origin of a typed address, or null if it is not allowed.</summary>
    public static string? Normalize(string text)
    {
        text = text.Trim();
        if (!Uri.TryCreate(text.Contains("://") ? text : "https://" + text, UriKind.Absolute, out var url)) return null;
        if (url.UserInfo != "" || url.Host == "") return null;
        var allowed = url.Scheme == "https" || (url.Scheme == "http" && IsLocal(url));
        return allowed ? url.GetLeftPart(UriPartial.Authority) : null;
    }

    static bool IsLocal(Uri url)
    {
        var host = url.IdnHost.ToLowerInvariant();
        if (host == "localhost") return true;
        if (host.EndsWith(".local")) return host.Count(c => c == '.') == 1 && host.Length > ".local".Length;
        if (!IPAddress.TryParse(host, out var ip)) return false;
        if (IPAddress.IsLoopback(ip)) return true;
        if (ip.AddressFamily != AddressFamily.InterNetwork) return false;
        var b = ip.GetAddressBytes();
        return b[0] == 10 || (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168);
    }
}
