// 在真实 PixelView.Present 的 Invalidate 通知上读取同一 UI 线程的 PPU 帧号和 Stopwatch。
using System.Diagnostics;
using System.Reflection;

internal sealed class PresentedFrames : IDisposable
{
    private const int WarmupFrames = 180;
    // 30 秒覆盖约 1,800 帧及多次 WinMM 队列回收，短暂消息调度在总平均中的权重较低。
    private readonly int sampleSeconds;
    private const double NtscHz = 60.0988;
    private readonly Form window;
    private readonly string hash;
    private readonly object machine, history;
    private readonly Func<long> readFrame;
    private readonly Control screen;
    private readonly PaintMessages paint = new();
    private readonly FieldInfo readHistory;
    private readonly ToolStripItem exit;
    private readonly List<double> intervals = [];
    private readonly List<double> tenSecondRates = [];
    private readonly List<object> thirtySecondWindows = [];
    private long sectionTime, sectionFrame;
    private long halfTime, halfFrame, halfPaints;
    private int halfStart;
    private long startTime, lastTime, firstFrame, firstHistory, previousFrame = -1;
    private long initialPaints, initialPaintTicks;
    private TimeSpan initialCpu;
    private int focusFrames;
    public object? Result { get; private set; }
    public bool Passed { get; private set; }

    // 反射仅用于绑定已有设备与观察已有状态；渲染、输入、音频、History 均走 MainWindow 原入口。
    public PresentedFrames(Form window, string hash, int sampleSeconds)
    {
        this.window = window;
        this.hash = hash;
        this.sampleSeconds = sampleSeconds;
        var game = Field(window, "game")!;
        machine = Property(game, "Machine")!;
        history = Property(game, "History")!;
        var ppu = Property(machine, "Ppu")!;
        readFrame = ppu.GetType().GetProperty("Frame")!.GetMethod!.CreateDelegate<Func<long>>(ppu);
        readHistory = history.GetType().GetField("time", BindingFlags.Instance | BindingFlags.NonPublic)!;
        var fileMenu = (ToolStripMenuItem)window.MainMenuStrip!.Items[0];
        exit = fileMenu.DropDownItems.Cast<ToolStripItem>().Single(item => item.Text == "退出");
        screen = (Control)Field(window, "screen")!;
        paint.AssignHandle(screen.Handle);
        screen.Invalidated += Observe;
    }

    // 过滤布局引发的同帧重复通知；测量区间以首末实际呈现时刻为边界。
    private void Observe(object? sender, InvalidateEventArgs args)
    {
        if (Result != null) return;
        long frame = readFrame();
        if (frame == previousFrame || !window.Visible) return;
        previousFrame = frame;
        // 私有桌面没有物理输出，主动派发已失效区域的 WM_PAINT，让真实 GDI 工作计入每帧。
        screen.Update();
        if (frame < WarmupFrames) return;
        long now = Stopwatch.GetTimestamp();
        if (startTime == 0)
        {
            startTime = lastTime = now;
            firstFrame = frame;
            sectionTime = now;
            sectionFrame = frame;
            halfTime = now;
            halfFrame = frame;
            halfPaints = paint.Count;
            firstHistory = (long)readHistory.GetValue(history)!;
            initialPaints = paint.Count;
            initialPaintTicks = paint.Ticks;
            initialCpu = CpuElapsed();
            return;
        }
        intervals.Add(Stopwatch.GetElapsedTime(lastTime, now).TotalMilliseconds);
        lastTime = now;
        if (window.ContainsFocus) focusFrames++;
        double seconds = Stopwatch.GetElapsedTime(startTime, now).TotalSeconds;
        // 使用连续的十秒区间，分别记录启动追拍与后续稳定播放的速度。
        int nextSection = tenSecondRates.Count + 1;
        if (seconds >= 10 * nextSection)
        {
            tenSecondRates.Add((frame - sectionFrame) / Stopwatch.GetElapsedTime(sectionTime, now).TotalSeconds);
            sectionTime = now;
            sectionFrame = frame;
        }
        if (seconds >= 30 * (thirtySecondWindows.Count + 1)) EndWindow(frame, now);
        if (seconds < sampleSeconds) return;
        Finish(frame, seconds);
        window.BeginInvoke((Action)exit.PerformClick);
    }

    // 使用单一窗口内连续的实际呈现事件，分别核对每个半分钟的帧数、绘图和间隔。
    private void EndWindow(long frame, long now)
    {
        double elapsed = Stopwatch.GetElapsedTime(halfTime, now).TotalSeconds;
        var durations = intervals.GetRange(halfStart, intervals.Count - halfStart);
        durations.Sort();
        thirtySecondWindows.Add(new {
            frame0 = halfFrame, frame1 = frame, frames = frame - halfFrame, seconds = elapsed,
            fps = (frame - halfFrame) / elapsed, presents = durations.Count, painted = paint.Count - halfPaints,
            p95ms = durations[(int)(durations.Count * .95)]
        });
        halfFrame = frame;
        halfTime = now;
        halfPaints = paint.Count;
        halfStart = intervals.Count;
    }

    // 普通速度下每帧应正常产生一个呈现和倒带样本；记录真实 WinMM 回调及帧间隔分布。
    private void Finish(long frame, double seconds)
    {
        long frames = frame - firstFrame;
        long historyFrames = (long)readHistory.GetValue(history)! - firstHistory;
        var audio = Field(window, "audio");
        var route = (Delegate?)Property(Property(machine, "Apu")!, "SampleReady");
        bool attached = audio != null && ReferenceEquals(audio, route?.Target);
        bool normal = !(bool)Field(window, "turbo")! && !(bool)Field(window, "paused")! && !(bool)Field(window, "rewinding")!;
        double fps = frames / seconds;
        long painted = paint.Count - initialPaints;
        double paintMs = (paint.Ticks - initialPaintTicks) * 1000.0 / Stopwatch.Frequency;
        double processCpuMs = (CpuElapsed() - initialCpu).TotalMilliseconds;
        Passed = fps >= 60 && normal && attached && focusFrames == frames && intervals.Count == frames && historyFrames == frames && painted >= frames;
        intervals.Sort();
        Result = new {
            sha256 = hash, frame0 = firstFrame, frame1 = frame, frames, seconds, fps, expected = NtscHz,
            historyFrames, presents = intervals.Count, painted, gdiMsPerFrame = paintMs / frames,
            processCpuMsPerFrame = processCpuMs / frames, focusFrames, ntscSpeed = fps / NtscHz, tenSecondRates, thirtySecondWindows,
            p50ms = intervals[(int)(intervals.Count * .50)], p95ms = intervals[(int)(intervals.Count * .95)],
            p99ms = intervals[(int)(intervals.Count * .99)], maxMs = intervals[^1], normal,
            audioDevice = audio?.GetType().FullName, audioRoute = route?.Method.Name, audioAttached = attached,
            privateDesktop = true, synchronousGdi = true, passed = Passed
        };
    }

    private static object? Field(object obj, string name) =>
        obj.GetType().GetField(name, BindingFlags.Instance | BindingFlags.NonPublic)!.GetValue(obj);
    private static object? Property(object obj, string name) => obj.GetType().GetProperty(name)!.GetValue(obj);
    private static TimeSpan CpuElapsed()
    {
        using var process = Process.GetCurrentProcess();
        return process.TotalProcessorTime;
    }

    // 资源随主窗结束释放，避免测试采集器延长 HWND 的生命周期。
    public void Dispose()
    {
        screen.Invalidated -= Observe;
        if (paint.Handle != IntPtr.Zero) paint.ReleaseHandle();
    }
}
