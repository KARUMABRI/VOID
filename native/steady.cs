// steady <pid> on|off: Windows 11 gives programs nobody can see a slow clock,
// which halves the frame rate of a screen share while the app is minimized.
// "on" asks Windows to leave that program's clock alone; "off" lets it decide.
using System;
using System.Runtime.InteropServices;

static class Steady
{
    [StructLayout(LayoutKind.Sequential)] struct Throttling { public uint Version, Control, State; }
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] static extern bool SetProcessInformation(IntPtr h, int kind, ref Throttling t, int size);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    static int Main(string[] args)
    {
        uint pid;
        if (args.Length != 2 || !uint.TryParse(args[0], out pid)) return 2;
        IntPtr h = OpenProcess(0x0200, false, pid); // SET_INFORMATION
        if (h == IntPtr.Zero) return 1;
        // Control 4 = the rule about slow clocks, State 0 = doesn't apply here.
        var t = new Throttling { Version = 1, Control = args[1] == "on" ? 4u : 0u, State = 0 };
        bool ok = SetProcessInformation(h, 4, ref t, Marshal.SizeOf(t)); // ProcessPowerThrottling
        CloseHandle(h);
        return ok ? 0 : 1; // Windows 10 has no such rule, and refuses
    }
}
