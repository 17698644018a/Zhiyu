using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

internal static class DesktopPolicy {
    internal const string Host = "muse-glass.example";
    internal const string Origin = "https://" + Host;
    internal const string Page = Origin + "/Muse-Glass.html";
    internal const int BackupMax = 20000000;
    internal static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);

    internal static bool IsAppDocument(string url) {
        return String.Equals(url, Page, StringComparison.Ordinal);
    }

    internal static bool IsAppResource(string url) {
        return IsAppDocument(url) || String.Equals(url, Origin + "/favicon.ico", StringComparison.Ordinal);
    }

    internal static bool IsMuseLink(string url) {
        Uri u;
        return url != null && url.Length <= 250 && url.IndexOfAny(new[] {'"', '\\'}) < 0 &&
            Uri.TryCreate(url, UriKind.Absolute, out u) && u.Scheme == "https" &&
            u.IdnHost == "muse.ai" && u.IsDefaultPort && u.UserInfo == "" && u.Query == "" && u.Fragment == "";
    }

    internal static bool IsRequestId(string id) {
        return id != null && Regex.IsMatch(id, @"\A[a-f0-9]{32}\z", RegexOptions.CultureInvariant);
    }

    internal static byte[] BackupBytes(string payload) {
        if (String.IsNullOrEmpty(payload) || payload.Length > BackupMax ||
            !payload.StartsWith("{\"schema\":\"MuseTasks3\",\"jobs\":[", StringComparison.Ordinal) ||
            !payload.EndsWith("]}", StringComparison.Ordinal))
            throw new InvalidDataException("无效任务备份。");
        var bytes = Utf8.GetBytes(payload);
        if (bytes.Length > BackupMax) throw new IOException("任务备份不能超过 20 MB。");
        return bytes;
    }

    internal static void WriteBackup(string target, byte[] data) {
        if (!String.Equals(Path.GetExtension(target), ".json", StringComparison.OrdinalIgnoreCase))
            throw new IOException("备份文件必须以 .json 结尾。");
        string absolute = Path.GetFullPath(target);
        string tmp = Path.Combine(Path.GetDirectoryName(absolute), ".muse-" + Guid.NewGuid().ToString("N") + ".tmp");
        try {
            using (var f = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                f.Write(data, 0, data.Length);
                f.Flush(true);
            }
            if (File.Exists(absolute)) File.Replace(tmp, absolute, null);
            else File.Move(tmp, absolute);
        } finally {
            try { File.Delete(tmp); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }
}
