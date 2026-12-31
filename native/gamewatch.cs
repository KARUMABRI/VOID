// Prints the game being played, one line per change: "name<TAB>start (unix ms)".
// An empty name means no game. Only reads process paths and window titles, the
// same things Task Manager reads. Exits when stdin closes.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;

static class GameWatch
{
    delegate bool EnumProc(IntPtr hwnd, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr h, uint flags, StringBuilder s, ref uint n);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h, out long created, out long exited, out long kernel, out long user);
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int L, T, R, B; }

    class Win { public uint Pid; public string Title; public string Path; public long Start; }

    static readonly RegexOptions Ci = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
    static readonly Regex Steam = new Regex(@"^(.*\\steamapps)\\common\\([^\\]+)\\", Ci);
    static readonly Regex Stores = new Regex(@"\\(?:Riot Games|XboxGames|Epic Games|GOG Games|GOG Galaxy\\Games|EA Games|Origin Games|Ubisoft Game Launcher\\games|Rockstar Games)\\([^\\]+)\\", Ci);
    static readonly Regex NotGames = new Regex(@"^(Riot Client|Launcher|Epic Online Services|DirectXRedist|Social Club|wallpaper_engine|Steamworks Shared|SteamVR|Soundpad|obs-studio|Blender|GameSave)$", Ci);
    static readonly Regex Helpers = new Regex(@"(launcher|crash|setup|install|unins|redist|easyanticheat|battleye|javaw?$)", Ci);
    static readonly Regex Generic = new Regex(@"^(BootstrapPackagedGame|Unreal ?Engine|UE\d.*|Unity.*|Electron|nw\.?js|Godot.*|Game)$", Ci);
    static readonly Dictionary<string, string> Known = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
        { "Minecraft.Windows", "Minecraft" }, { "RobloxPlayerBeta", "Roblox" }, { "VALORANT-Win64-Shipping", "VALORANT" },
        { "League of Legends", "League of Legends" }, { "FortniteClient-Win64-Shipping", "Fortnite" }, { "Overwatch", "Overwatch 2" },
        { "Wow", "World of Warcraft" }, { "Diablo IV", "Diablo IV" }, { "osu!", "osu!" }, { "GenshinImpact", "Genshin Impact" },
    };
    static readonly Dictionary<string, string> nameCache = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

    static List<Win> Windows()
    {
        var list = new List<Win>();
        var paths = new Dictionary<uint, Win>();
        EnumWindows((h, p) =>
        {
            Rect r;
            if (!IsWindowVisible(h) || !GetWindowRect(h, out r)) return true;
            if (!IsIconic(h) && (r.R - r.L < 300 || r.B - r.T < 200)) return true;
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            var title = new StringBuilder(256);
            GetWindowTextW(h, title, 256);
            Win known;
            if (!paths.TryGetValue(pid, out known))
            {
                known = new Win { Pid = pid };
                IntPtr proc = OpenProcess(0x1000, false, pid); // QUERY_LIMITED_INFORMATION
                if (proc != IntPtr.Zero)
                {
                    var sb = new StringBuilder(1024);
                    uint n = 1024;
                    long c, a, b, d;
                    if (QueryFullProcessImageNameW(proc, 0, sb, ref n)) known.Path = sb.ToString();
                    if (GetProcessTimes(proc, out c, out a, out b, out d)) known.Start = c / 10000 - 11644473600000L;
                    CloseHandle(proc);
                }
                paths[pid] = known;
            }
            if (known.Path != null) list.Add(new Win { Pid = pid, Title = title.ToString(), Path = known.Path, Start = known.Start });
            return true;
        }, IntPtr.Zero);
        return list;
    }

    static string SteamName(string steamapps, string dir)
    {
        string key = steamapps + "|" + dir, name;
        if (nameCache.TryGetValue(key, out name)) return name;
        name = dir;
        try
        {
            foreach (string f in Directory.GetFiles(steamapps, "appmanifest_*.acf"))
            {
                string text = File.ReadAllText(f, Encoding.UTF8);
                Match d = Regex.Match(text, "\"installdir\"\\s+\"([^\"]*)\""), n = Regex.Match(text, "\"name\"\\s+\"([^\"]*)\"");
                if (d.Success && n.Success && string.Equals(d.Groups[1].Value, dir, StringComparison.OrdinalIgnoreCase)) { name = n.Groups[1].Value; break; }
            }
        }
        catch { }
        return nameCache[key] = name;
    }

    // Epic games can be installed anywhere; the launcher records where.
    static string EpicName(string path)
    {
        try
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Epic\EpicGamesLauncher\Data\Manifests");
            if (!Directory.Exists(dir)) return null;
            foreach (string f in Directory.GetFiles(dir, "*.item"))
            {
                string text = File.ReadAllText(f, Encoding.UTF8);
                Match n = Regex.Match(text, "\"DisplayName\"\\s*:\\s*\"([^\"]*)\""), d = Regex.Match(text, "\"InstallLocation\"\\s*:\\s*\"([^\"]*)\"");
                if (!n.Success || !d.Success) continue;
                string root = d.Groups[1].Value.Replace("\\\\", "\\").Replace('/', '\\').TrimEnd('\\') + "\\";
                if (root.Length > 3 && path.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return n.Groups[1].Value;
            }
        }
        catch { }
        return null;
    }

    static HashSet<string> GameBarList()
    {
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            using (var root = Registry.CurrentUser.OpenSubKey(@"System\GameConfigStore\Children"))
                if (root != null)
                    foreach (string k in root.GetSubKeyNames())
                        using (var c = root.OpenSubKey(k))
                        {
                            var p = c == null ? null : c.GetValue("MatchedExeFullPath") as string;
                            if (p != null) set.Add(p);
                        }
        }
        catch { }
        return set;
    }

    static string Name(Win w, HashSet<string> gameBar)
    {
        string exe = Path.GetFileNameWithoutExtension(w.Path), known;
        if (exe.StartsWith("java", StringComparison.OrdinalIgnoreCase))
            return w.Title.StartsWith("Minecraft", StringComparison.OrdinalIgnoreCase) && w.Title.IndexOf("Launcher", StringComparison.OrdinalIgnoreCase) < 0 ? "Minecraft" : null;
        if (Known.TryGetValue(exe, out known)) return known;
        if (exe.StartsWith("FiveM", StringComparison.OrdinalIgnoreCase)) return "FiveM";
        if (Helpers.IsMatch(exe)) return null;
        Match m = Steam.Match(w.Path);
        if (m.Success) return NotGames.IsMatch(m.Groups[2].Value) ? null : SteamName(m.Groups[1].Value, m.Groups[2].Value);
        string epic = EpicName(w.Path);
        if (epic != null) return epic;
        m = Stores.Match(w.Path);
        if (m.Success) return NotGames.IsMatch(m.Groups[1].Value) ? null : m.Groups[1].Value;
        if (!gameBar.Contains(w.Path)) return null;
        string product = null;
        try { product = FileVersionInfo.GetVersionInfo(w.Path).ProductName; } catch { }
        if (!string.IsNullOrWhiteSpace(product) && !Generic.IsMatch(product.Trim())) return product.Trim();
        return string.IsNullOrWhiteSpace(w.Title) ? exe : w.Title.Trim();
    }

    static void Main()
    {
        var watch = new Thread(() =>
        {
            var stdin = Console.OpenStandardInput();
            var b = new byte[16];
            try { while (stdin.Read(b, 0, b.Length) > 0) { } } catch { }
            Environment.Exit(0);
        });
        watch.IsBackground = true;
        watch.Start();

        var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        output.AutoFlush = true;
        string last = null;
        uint current = 0;
        while (true)
        {
            string line = "\t0";
            try
            {
                uint front;
                GetWindowThreadProcessId(GetForegroundWindow(), out front);
                var gameBar = GameBarList();
                Win best = null;
                string bestName = null;
                int bestRank = -1;
                foreach (var w in Windows())
                {
                    string name = Name(w, gameBar);
                    if (name == null) continue;
                    // The game in front wins, then the one already shown, then the newest.
                    int rank = w.Pid == front ? 2 : w.Pid == current ? 1 : 0;
                    if (rank > bestRank || (rank == bestRank && w.Start > best.Start)) { best = w; bestName = name; bestRank = rank; }
                }
                current = best == null ? 0 : best.Pid;
                if (best != null) line = Regex.Replace(bestName, @"[\t\r\n]+", " ") + "\t" + best.Start;
            }
            catch (Exception e) { Console.Error.WriteLine(e.Message); }
            if (line != last)
            {
                try { output.WriteLine(line); } catch (IOException) { return; }
                last = line;
            }
            Thread.Sleep(5000);
        }
    }
}
