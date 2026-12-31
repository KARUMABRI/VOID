// gpuload [pid,pid,...]: how busy the graphics card is, over one second, for the
// whole PC, the way Task Manager counts it. Prints one "name<TAB>number" a line:
//   3d, encode, decode, copy   percent of the busiest part of that kind
//   own3d                      percent of 3d taken by the given programs
//   other3d                    percent taken by the busiest other program
//   memory                     MB of the card's own memory in use
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;

static class GpuLoad
{
    static readonly Regex Engine = new Regex(@"^pid_(\d+)_.*?(phys_\d+_eng_\d+)_engtype_(.*)$", RegexOptions.IgnoreCase);

    static InstanceDataCollection Read()
    {
        return new PerformanceCounterCategory("GPU Engine").ReadCategory()["Utilization Percentage"];
    }
    static void Add(Dictionary<string, float> to, string key, float value)
    {
        float sum;
        to.TryGetValue(key, out sum);
        to[key] = sum + value;
    }
    static void Say(string name, double value) { Console.WriteLine(name + "\t" + Math.Round(value)); }

    static int Main(string[] args)
    {
        try
        {
            var own = new HashSet<string>(args.Length > 0 ? args[0].Split(',') : new string[0]);
            InstanceDataCollection a = Read();
            Thread.Sleep(1000);
            InstanceDataCollection b = Read();
            var engines = new Dictionary<string, float>();  // one part of the card, all programs together
            var programs = new Dictionary<string, float>(); // 3D only
            foreach (string name in b.Keys)
            {
                Match m = Engine.Match(name);
                if (!m.Success || !a.Contains(name)) continue;
                string kind = m.Groups[3].Value.ToLowerInvariant().Replace(" ", "");
                float load = CounterSample.Calculate(a[name].Sample, b[name].Sample);
                Add(engines, kind + "|" + m.Groups[2].Value, load);
                if (kind == "3d") Add(programs, own.Contains(m.Groups[1].Value) ? "own" : m.Groups[1].Value, load);
            }
            foreach (var kind in new[] { "3d", "videoencode", "videodecode", "copy" })
                Say(kind.Replace("video", ""), engines.Where(e => e.Key.StartsWith(kind + "|")).Select(e => Math.Min(100, e.Value)).DefaultIfEmpty(0).Max());
            Say("own3d", programs.Where(p => p.Key == "own").Select(p => Math.Min(100, p.Value)).DefaultIfEmpty(0).Max());
            Say("other3d", programs.Where(p => p.Key != "own").Select(p => Math.Min(100, p.Value)).DefaultIfEmpty(0).Max());
            try
            {
                var memory = new PerformanceCounterCategory("GPU Adapter Memory").ReadCategory()["Dedicated Usage"];
                Say("memory", memory.Values.Cast<InstanceData>().Select(i => i.RawValue).DefaultIfEmpty(0).Max() / 1048576.0);
            }
            catch (Exception) { } // older Windows don't count it
            return 0;
        }
        catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }
}
