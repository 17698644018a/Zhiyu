using System;
using System.IO;
using System.Linq;
class Test {
    static void Assert(bool b, string message) { if (!b) throw new Exception(message); }
    static void Throws(Action a) { try { a(); } catch (Exception e) when (e is IOException || e is InvalidDataException) { return; } throw new Exception("Expected failure"); }
    static void Main(string[] args) {
        Assert(DesktopPolicy.IsAppDocument(DesktopPolicy.Page), "app entry rejected");
        Assert(!DesktopPolicy.IsAppDocument(DesktopPolicy.Page + "?x=1"), "unexpected navigation allowed");
        Assert(!DesktopPolicy.IsAppResource("https://muse-glass.example/not-app"), "unknown asset allowed");
        Assert(DesktopPolicy.IsMuseLink("https://muse.ai/space/1"), "Muse link rejected");
        foreach (string url in new[]{ "https://muse.ai.evil.example", "https://muse.ai/a?x=1", "https://muse.ai/a#x", "file:///tmp/", "https://user@muse.ai", "http://muse.ai/a", "https://muse.ai:8080/a", "https://muse.ai\\evil.example" })
            Assert(!DesktopPolicy.IsMuseLink(url), "rejected link passed: " + url);
        Assert(DesktopPolicy.IsRequestId(new string('a',32)), "request ID rejected");
        Assert(!DesktopPolicy.IsRequestId(new string('a',32) + "\n"), "bad request ID accepted");
        var root = args[0];
        Directory.CreateDirectory(root);
        string path = Path.Combine(root, "备份.json");
        byte[] original = DesktopPolicy.BackupBytes("{\"schema\":\"MuseTasks3\",\"jobs\":[]}");
        byte[] revised = DesktopPolicy.BackupBytes("{\"schema\":\"MuseTasks3\",\"jobs\":[{\"title\":\"中文项目\"}]}");
        DesktopPolicy.WriteBackup(path, original);
        Assert(File.ReadAllBytes(path).SequenceEqual(original), "wrong backup");
        DesktopPolicy.WriteBackup(path, revised);
        Assert(File.ReadAllBytes(path).SequenceEqual(revised), "wrong replacement");
        Throws(() => DesktopPolicy.WriteBackup(Path.Combine(root,"app.exe"), original));
        Throws(() => DesktopPolicy.BackupBytes("{\"schema\":\"MuseTasks1\",\"jobs\":[]}"));
        Throws(() => DesktopPolicy.BackupBytes("{\"schema\":\"MuseTasks3\",\"jobs\":[\"" + new string('字', 6700000) + "\"]}"));
        string fail = Path.Combine(root, "不可写.json");
        Directory.CreateDirectory(fail);
        Throws(() => DesktopPolicy.WriteBackup(fail, original));
        Assert(!Directory.GetFiles(root,".muse-*.tmp").Any(), "temporary files left");
        Assert(File.ReadAllBytes(path).SequenceEqual(revised), "existing backup damaged");
        Console.WriteLine("PASS desktop origin and URL policy, UTF-8 limit, atomic export, cancel-safe original.");
    }
}
