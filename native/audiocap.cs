// Captures PC audio per process (Windows process loopback) and writes the mix to
// stdout as 48 kHz stereo float32. Requires Windows 10 2004 or later.
//
//   audiocap --exclude-names Discord,DiscordPTB --exclude-pid 1234   everything else
//   audiocap --window 65552                                          one window's app
//   audiocap --only-names Spotify                                    those programs
//
// A line "exclude Discord,Spotify" on stdin changes what is left out. Exits when stdin closes, so it never outlives the app.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

static class Native
{
    [DllImport("Mmdevapi.dll", ExactSpelling = true, PreserveSig = false)]
    public static extern void ActivateAudioInterfaceAsync(
        [MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid riid, IntPtr activationParams,
        IActivateHandler handler, out IActivateOperation op);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

    [DllImport("winmm.dll")]
    public static extern uint timeBeginPeriod(uint ms);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    public static extern bool Process32FirstW(IntPtr snap, ref ProcessEntry e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    public static extern bool Process32NextW(IntPtr snap, ref ProcessEntry e);
    [DllImport("kernel32.dll")]
    public static extern bool CloseHandle(IntPtr h);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct ProcessEntry
    {
        public uint Size, Usage, Pid;
        public IntPtr HeapId;
        public uint ModuleId, Threads, ParentPid;
        public int Priority;
        public uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Exe;
    }
}

[ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateOperation
{
    void GetActivateResult(out int hr, [MarshalAs(UnmanagedType.IUnknown)] out object unk);
}

[ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateHandler
{
    void ActivateCompleted(IActivateOperation op);
}

[ComImport, Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAgileObject { }

[ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient
{
    void Initialize(int shareMode, uint flags, long duration, long periodicity, IntPtr format, IntPtr session);
    void GetBufferSize(out uint frames);
    void GetStreamLatency(out long latency);
    void GetCurrentPadding(out uint frames);
    [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
    void GetMixFormat(out IntPtr format);
    void GetDevicePeriod(out long def, out long min);
    void Start();
    void Stop();
    void Reset();
    void SetEventHandle(IntPtr handle);
    void GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
}

[ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient
{
    [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devPos, out ulong qpc);
    void ReleaseBuffer(uint frames);
    [PreserveSig] int GetNextPacketSize(out uint frames);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumerator { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator
{
    void EnumAudioEndpoints(int flow, uint stateMask, out IMMDeviceCollection devices);
}

[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection
{
    void GetCount(out uint count);
    void Item(uint index, out IMMDevice device);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice
{
    void Activate(ref Guid iid, uint clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object obj);
}

[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2
{
    void GetAudioSessionControl(IntPtr guid, uint flags, out IntPtr control);
    void GetSimpleAudioVolume(IntPtr guid, uint flags, out IntPtr volume);
    void GetSessionEnumerator(out IAudioSessionEnumerator sessions);
}

[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator
{
    void GetCount(out int count);
    void GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
}

[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2
{
    void GetState(out int state);
    void GetDisplayName(out IntPtr name);
    void SetDisplayName(IntPtr name, IntPtr ctx);
    void GetIconPath(out IntPtr path);
    void SetIconPath(IntPtr path, IntPtr ctx);
    void GetGroupingParam(out Guid g);
    void SetGroupingParam(ref Guid g, IntPtr ctx);
    void RegisterAudioSessionNotification(IntPtr n);
    void UnregisterAudioSessionNotification(IntPtr n);
    void GetSessionIdentifier(out IntPtr id);
    void GetSessionInstanceIdentifier(out IntPtr id);
    [PreserveSig] int GetProcessId(out uint pid);
}

class ActivateHandler : IActivateHandler, IAgileObject
{
    public readonly ManualResetEvent Done = new ManualResetEvent(false);
    public void ActivateCompleted(IActivateOperation op) { Done.Set(); }
}

// One process tree being captured into a small ring buffer.
class Source
{
    const int Cap = 9600;      // 100 ms, stereo samples
    const int Prebuffer = 1920; // 20 ms, stereo samples
    readonly float[] ring = new float[Cap];
    int read, count;
    bool primed;
    volatile bool stop;
    public volatile bool Failed;
    readonly uint pid;

    public Source(uint pid)
    {
        this.pid = pid;
        var t = new Thread(Run);
        t.IsBackground = true;
        t.Priority = ThreadPriority.Highest;
        t.SetApartmentState(ApartmentState.MTA);
        t.Start();
    }

    public void Stop() { stop = true; }

    public void MixInto(float[] mix, int samples)
    {
        lock (ring)
        {
            if (!primed)
            {
                if (count < Prebuffer) return;
                primed = true;
            }
            int n = Math.Min(samples, count);
            for (int i = 0; i < n; i++)
            {
                mix[i] += ring[read];
                if (++read == Cap) read = 0;
            }
            count -= n;
            if (n < samples) primed = false;
        }
    }

    void Push(float[] data, int samples)
    {
        lock (ring)
        {
            for (int i = 0; i < samples; i++)
            {
                if (count == Cap) { read = (read + 2) % Cap; count -= 2; }
                ring[(read + count) % Cap] = data[i];
                count++;
            }
        }
    }

    static IAudioClient Activate(uint pid)
    {
        // AUDIOCLIENT_ACTIVATION_PARAMS { type = PROCESS_LOOPBACK, pid, mode = INCLUDE_TREE }
        IntPtr p = Marshal.AllocHGlobal(12), prop = Marshal.AllocHGlobal(24);
        try
        {
            Marshal.WriteInt32(p, 0, 1);
            Marshal.WriteInt32(p, 4, (int)pid);
            Marshal.WriteInt32(p, 8, 0);
            for (int i = 0; i < 24; i += 8) Marshal.WriteInt64(prop, i, 0);
            Marshal.WriteInt16(prop, 0, 65); // VT_BLOB
            Marshal.WriteInt32(prop, 8, 12);
            Marshal.WriteIntPtr(prop, 16, p);

            var handler = new ActivateHandler();
            Guid iid = typeof(IAudioClient).GUID;
            IActivateOperation op;
            Native.ActivateAudioInterfaceAsync("VAD\\Process_Loopback", ref iid, prop, handler, out op);
            if (!handler.Done.WaitOne(5000)) throw new TimeoutException("activation timed out");
            int hr; object unk;
            op.GetActivateResult(out hr, out unk);
            Marshal.ThrowExceptionForHR(hr);
            return (IAudioClient)unk;
        }
        finally { Marshal.FreeHGlobal(p); Marshal.FreeHGlobal(prop); }
    }

    void Run()
    {
        IntPtr fmt = Marshal.AllocHGlobal(18);
        try
        {
            IAudioClient client = Activate(pid);
            Marshal.WriteInt16(fmt, 0, 3);          // IEEE float
            Marshal.WriteInt16(fmt, 2, 2);          // stereo
            Marshal.WriteInt32(fmt, 4, 48000);
            Marshal.WriteInt32(fmt, 8, 48000 * 8);
            Marshal.WriteInt16(fmt, 12, 8);
            Marshal.WriteInt16(fmt, 14, 32);
            Marshal.WriteInt16(fmt, 16, 0);
            // LOOPBACK | EVENTCALLBACK | AUTOCONVERTPCM
            client.Initialize(0, 0x00020000u | 0x00040000u | 0x80000000u, 200000, 0, fmt, IntPtr.Zero);
            var ready = new AutoResetEvent(false);
            client.SetEventHandle(ready.SafeWaitHandle.DangerousGetHandle());
            Guid iid = typeof(IAudioCaptureClient).GUID;
            object svc;
            client.GetService(ref iid, out svc);
            var cap = (IAudioCaptureClient)svc;
            client.Start();
            var tmp = new float[Cap];
            while (!stop)
            {
                ready.WaitOne(200);
                uint next;
                while (true)
                {
                    Marshal.ThrowExceptionForHR(cap.GetNextPacketSize(out next));
                    if (next == 0) break;
                    IntPtr data; uint frames, flags; ulong a, b;
                    Marshal.ThrowExceptionForHR(cap.GetBuffer(out data, out frames, out flags, out a, out b));
                    int samples = (int)frames * 2;
                    if (tmp.Length < samples) tmp = new float[samples];
                    if ((flags & 2) != 0) Array.Clear(tmp, 0, samples);
                    else Marshal.Copy(data, tmp, 0, samples);
                    cap.ReleaseBuffer(frames);
                    Push(tmp, samples);
                }
            }
            client.Stop();
            GC.KeepAlive(ready);
        }
        catch (Exception e)
        {
            Failed = true;
            Console.Error.WriteLine("error pid=" + pid + " " + e.Message);
        }
        finally { Marshal.FreeHGlobal(fmt); }
    }
}

static class Program
{
    class Proc { public uint Parent; public string Name; }

    static Dictionary<uint, Proc> Processes()
    {
        var map = new Dictionary<uint, Proc>();
        IntPtr snap = Native.CreateToolhelp32Snapshot(2, 0);
        var e = new Native.ProcessEntry();
        e.Size = (uint)Marshal.SizeOf(e);
        for (bool ok = Native.Process32FirstW(snap, ref e); ok; ok = Native.Process32NextW(snap, ref e))
            map[e.Pid] = new Proc { Parent = e.ParentPid, Name = Path.GetFileNameWithoutExtension(e.Exe) };
        Native.CloseHandle(snap);
        return map;
    }

    // The process followed by its ancestors, nearest first.
    static List<uint> Chain(Dictionary<uint, Proc> procs, uint pid)
    {
        var chain = new List<uint>();
        while (pid != 0 && procs.ContainsKey(pid) && !chain.Contains(pid))
        {
            chain.Add(pid);
            pid = procs[pid].Parent;
        }
        return chain;
    }

    static HashSet<uint> SessionPids()
    {
        var pids = new HashSet<uint>();
        var en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        IMMDeviceCollection devices;
        en.EnumAudioEndpoints(0, 1, out devices);
        uint n;
        devices.GetCount(out n);
        for (uint i = 0; i < n; i++)
        {
            try
            {
                IMMDevice dev;
                devices.Item(i, out dev);
                Guid iid = typeof(IAudioSessionManager2).GUID;
                object o;
                dev.Activate(ref iid, 23, IntPtr.Zero, out o);
                IAudioSessionEnumerator sessions;
                ((IAudioSessionManager2)o).GetSessionEnumerator(out sessions);
                int count;
                sessions.GetCount(out count);
                for (int j = 0; j < count; j++)
                {
                    object s;
                    sessions.GetSession(j, out s);
                    var c = (IAudioSessionControl2)s;
                    int state; uint pid;
                    c.GetState(out state);
                    if (state != 2 && c.GetProcessId(out pid) >= 0 && pid != 0) pids.Add(pid);
                }
            }
            catch (Exception ex) { Console.Error.WriteLine("device: " + ex.Message); }
        }
        return pids;
    }

    static HashSet<uint> Targets(HashSet<string> names, HashSet<uint> excludedPids)
    {
        var procs = Processes();
        var blockedAncestors = new HashSet<uint>();
        var excluded = new HashSet<uint>();
        foreach (var kv in procs)
        {
            if (!names.Contains(kv.Value.Name) && !excludedPids.Contains(kv.Key)) continue;
            excluded.Add(kv.Key);
            // Capturing an ancestor's tree (e.g. explorer.exe) would pull this process back in.
            foreach (uint a in Chain(procs, kv.Key)) blockedAncestors.Add(a);
        }
        var candidates = new HashSet<uint>();
        foreach (uint pid in SessionPids())
            if (procs.ContainsKey(pid) && !blockedAncestors.Contains(pid)
                && !Chain(procs, pid).Exists(excluded.Contains))
                candidates.Add(pid);
        // A captured parent already carries its children; keep only the topmost.
        var result = new HashSet<uint>();
        foreach (uint pid in candidates)
            if (!Chain(procs, pid).Exists(a => a != pid && candidates.Contains(a))) result.Add(pid);
        return result;
    }

    // The topmost process of each program with one of these names.
    static HashSet<uint> Named(HashSet<string> names)
    {
        var procs = Processes();
        var result = new HashSet<uint>();
        foreach (var kv in procs)
            if (names.Contains(kv.Value.Name) && !Chain(procs, kv.Key).Exists(a => a != kv.Key && names.Contains(procs[a].Name))) result.Add(kv.Key);
        return result;
    }

    static HashSet<string> Names(string list) { return new HashSet<string>(list.Split(','), StringComparer.OrdinalIgnoreCase); }
    static volatile HashSet<string> excluded = new HashSet<string>();

    static uint WindowRoot(long hwnd)
    {
        uint pid;
        Native.GetWindowThreadProcessId(new IntPtr(hwnd), out pid);
        var procs = Processes();
        if (!procs.ContainsKey(pid)) throw new Exception("window not found");
        string name = procs[pid].Name;
        foreach (uint a in Chain(procs, pid))
        {
            if (procs[a].Name != name) break;
            pid = a;
        }
        return pid;
    }

    [MTAThread]
    static int Main(string[] args)
    {
        HashSet<string> only = null;
        var pids = new HashSet<uint>();
        long window = 0;
        for (int i = 0; i + 1 < args.Length; i += 2)
        {
            if (args[i] == "--exclude-names") excluded = Names(args[i + 1]);
            else if (args[i] == "--only-names") only = Names(args[i + 1]);
            else if (args[i] == "--exclude-pid") pids.Add(uint.Parse(args[i + 1]));
            else if (args[i] == "--window") window = long.Parse(args[i + 1]);
        }

        var sources = new Dictionary<uint, Source>();
        try
        {
            if (window != 0)
            {
                uint root = WindowRoot(window);
                sources[root] = new Source(root);
                Console.Error.WriteLine("capture pid=" + root);
            }
        }
        catch (Exception e) { Console.Error.WriteLine("fatal " + e.Message); return 1; }

        var parentWatch = new Thread(() =>
        {
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                    if (line.StartsWith("exclude ")) excluded = Names(line.Substring(8));
            }
            catch { }
            Environment.Exit(0);
        });
        parentWatch.IsBackground = true;
        parentWatch.Start();

        if (window == 0)
        {
            var scan = new Thread(() =>
            {
                while (true)
                {
                    try
                    {
                        var want = only != null ? Named(only) : Targets(excluded, pids);
                        lock (sources)
                        {
                            foreach (uint pid in new List<uint>(sources.Keys))
                                if (!want.Contains(pid) || sources[pid].Failed)
                                {
                                    sources[pid].Stop();
                                    sources.Remove(pid);
                                    Console.Error.WriteLine("release pid=" + pid);
                                }
                            foreach (uint pid in want)
                                if (!sources.ContainsKey(pid))
                                {
                                    sources[pid] = new Source(pid);
                                    Console.Error.WriteLine("capture pid=" + pid);
                                }
                        }
                    }
                    catch (Exception e) { Console.Error.WriteLine("scan: " + e.Message); }
                    Thread.Sleep(1000);
                }
            });
            scan.IsBackground = true;
            scan.SetApartmentState(ApartmentState.MTA);
            scan.Start();
        }

        Native.timeBeginPeriod(1);
        Thread.CurrentThread.Priority = ThreadPriority.Highest;
        var stdout = Console.OpenStandardOutput();
        var clock = Stopwatch.StartNew();
        long written = 0;
        const int Block = 480;
        var mix = new float[Block * 2];
        var bytes = new byte[Block * 8];
        try
        {
            while (true)
            {
                long due = clock.ElapsedMilliseconds * 48;
                if (due - written > 48000) written = due - Block; // resumed from sleep
                while (due - written >= Block)
                {
                    Array.Clear(mix, 0, mix.Length);
                    lock (sources) foreach (var s in sources.Values) s.MixInto(mix, mix.Length);
                    for (int i = 0; i < mix.Length; i++) mix[i] = Math.Max(-1f, Math.Min(1f, mix[i]));
                    Buffer.BlockCopy(mix, 0, bytes, 0, bytes.Length);
                    stdout.Write(bytes, 0, bytes.Length);
                    written += Block;
                }
                stdout.Flush();
                Thread.Sleep(4);
            }
        }
        catch (IOException) { return 0; }
    }
}
