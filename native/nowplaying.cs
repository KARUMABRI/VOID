// Follows what a music app is playing, through Windows' own media controls, and
// passes on play, pause, next and previous.
//
//   nowplaying Spotify
//
// Writes a line of JSON whenever something changes. "began" is when the song
// would have started to be where it is now, in milliseconds since 1970; "at" is
// where it stopped, when paused; and "length" how long it is, all in
// milliseconds, or 0 when Windows doesn't know. Reads "toggle", "next" or
// "previous", one per line, and exits when stdin closes.
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using Windows.Media.Control;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;
using Manager = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager;

static class Program
{
    static string app;
    static Manager manager;

    static T Wait<T>(Windows.Foundation.IAsyncOperation<T> operation)
    {
        var clock = Stopwatch.StartNew();
        while (operation.Status == Windows.Foundation.AsyncStatus.Started)
        {
            if (clock.ElapsedMilliseconds > 4000) throw new TimeoutException();
            Thread.Sleep(5);
        }
        return operation.GetResults();
    }

    static Session Find()
    {
        foreach (var s in manager.GetSessions())
            if (s.SourceAppUserModelId.IndexOf(app, StringComparison.OrdinalIgnoreCase) >= 0) return s;
        return null;
    }

    static string Quote(string text)
    {
        var b = new StringBuilder("\"");
        foreach (char c in text ?? "")
            if (c == '"' || c == '\\') b.Append('\\').Append(c);
            else if (c < ' ' || c > '~') b.Append("\\u").Append(((int)c).ToString("x4"));
            else b.Append(c);
        return b.Append('"').ToString();
    }

    static long lastBegan;
    static string Times(Session s, bool playing)
    {
        var t = s.GetTimelineProperties();
        if (t.EndTime <= TimeSpan.Zero || t.EndTime < t.Position) return "\"began\":0,\"at\":0,\"length\":0";
        long began = (long)(t.LastUpdatedTime.UtcDateTime - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc) - t.Position).TotalMilliseconds;
        if (Math.Abs(began - lastBegan) > 400) lastBegan = began; // it wavers a little
        return "\"began\":" + (playing ? lastBegan : 0) + ",\"at\":" + (playing ? 0 : (long)t.Position.TotalMilliseconds) + ",\"length\":" + (long)t.EndTime.TotalMilliseconds;
    }

    static string Look()
    {
        bool open = false;
        foreach (var p in Process.GetProcessesByName(app)) { open = true; p.Dispose(); }
        var s = open ? Find() : null;
        if (s == null) return "{\"open\":" + (open ? "true" : "false") + ",\"playing\":false,\"began\":0,\"at\":0,\"length\":0,\"title\":\"\",\"artist\":\"\"}";
        var what = Wait(s.TryGetMediaPropertiesAsync());
        bool playing = s.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
        return "{\"open\":true,\"playing\":" + (playing ? "true" : "false") + "," + Times(s, playing) + ",\"title\":" + Quote(what.Title) + ",\"artist\":" + Quote(what.Artist) + "}";
    }

    static void Obey()
    {
        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            try
            {
                var s = Find();
                if (s == null) continue;
                if (line == "toggle") Wait(s.TryTogglePlayPauseAsync());
                else if (line == "next") Wait(s.TrySkipNextAsync());
                else if (line == "previous") Wait(s.TrySkipPreviousAsync());
            }
            catch (Exception e) { Console.Error.WriteLine(e.Message); }
        }
        Environment.Exit(0);
    }

    static int Main(string[] args)
    {
        app = args[0];
        manager = Wait(Manager.RequestAsync());
        var orders = new Thread(Obey);
        orders.IsBackground = true;
        orders.Start();
        string last = null;
        while (true)
        {
            string now = last;
            try { now = Look(); } catch (Exception e) { Console.Error.WriteLine(e.Message); }
            if (now != last)
            {
                try { Console.Out.WriteLine(now); Console.Out.Flush(); } catch (IOException) { return 0; }
                last = now;
            }
            Thread.Sleep(700);
        }
    }
}
