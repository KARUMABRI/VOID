// Prints how busy the graphics card is, over one second: "3d<TAB>encode<TAB>decode",
// in percent. The same numbers Task Manager shows, for the whole PC.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text.RegularExpressions;
using System.Threading;

static class GpuLoad
{
    static readonly Regex Engine = new Regex(@"(phys_\d+_eng_\d+)_engtype_(.*)$", RegexOptions.IgnoreCase);

    static InstanceDataCollection Read()
    {
        return new PerformanceCounterCategory("GPU Engine").ReadCategory()["Utilization Percentage"];
    }

    static int Main()
    {
        try
        {
            InstanceDataCollection a = Read();
            Thread.Sleep(1000);
            InstanceDataCollection b = Read();
            var engines = new Dictionary<string, float>(); // one part of the card, all programs together
            foreach (string name in b.Keys)
            {
                Match m = Engine.Match(name);
                if (!m.Success || !a.Contains(name)) continue;
                string key = m.Groups[2].Value.ToLowerInvariant().Replace(" ", "") + "|" + m.Groups[1].Value;
                float sum;
                engines.TryGetValue(key, out sum);
                engines[key] = sum + CounterSample.Calculate(a[name].Sample, b[name].Sample);
            }
            var kinds = new[] { "3d", "videoencode", "videodecode" };
            var most = new float[kinds.Length];
            foreach (var e in engines)
                for (int i = 0; i < kinds.Length; i++)
                    if (e.Key.StartsWith(kinds[i] + "|")) most[i] = Math.Max(most[i], Math.Min(100, e.Value));
            Console.WriteLine(string.Join("\t", Array.ConvertAll(most, v => Math.Round(v).ToString())));
            return 0;
        }
        catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }
}
