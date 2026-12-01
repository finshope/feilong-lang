// 使用真实整机入口测量两版的逐帧 CPU 耗时。独立装载上下文允许同名程序集同时驻留。
using System.Diagnostics;
using System.Linq.Expressions;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Loader;
using System.Security.Cryptography;

bool verifyOnly = args.FirstOrDefault() == "--verify-scheduling";
bool historyOnly = args.FirstOrDefault() == "--verify-history";
string[] paths = verifyOnly || historyOnly ? args[1..] : args;
if (paths.Length is < 1 or > 2)
    throw new ArgumentException("FrameBench [--verify-scheduling|--verify-history] <基准 DLL> [候选 DLL]");

const int samples = 120;
BenchMachine[] machines = paths.Select(path => new BenchMachine(path)).ToArray();
string[] labels = ["基准", "候选"];
Console.WriteLine($"{RuntimeInformation.FrameworkDescription} / {RuntimeInformation.ProcessArchitecture}, 每场景 {samples} 样本，时钟频率 {Stopwatch.Frequency} Hz");
for (int i = 0; i < machines.Length; i++)
    Console.WriteLine($"{labels[i]} {Path.GetFullPath(paths[i])} SHA256={machines[i].DllHash}");
if (historyOnly)
{
    var trails = machines.Select(m => m.CheckHistory()).ToArray();
    if (trails.Distinct().Count() != 1) throw new InvalidOperationException("逐帧倒带的机器、波形或回调不同");
    Console.WriteLine("连续倒带、监听开关、回调、分支和重置逐帧一致 " + trails[0]);
    return;
}
var schedule = machines.Select(m => m.CheckScheduling()).ToArray();
if (schedule.Distinct().Count() != 1) throw new InvalidOperationException("帧调度复核两版结果不同");
Console.WriteLine("取指前断点、旧帧恢复后运行、音频回调嵌套整帧通过 " + schedule[0]);
if (verifyOnly) return;

// 先让卡带走过开机段，再预热快照槽、恢复、调试解码和 JIT。这些操作不计入样本。
foreach (var machine in machines)
{
    for (int i = 0; i < 180; i++) machine.Forward();
    machine.ResetHistory();
    for (int i = 0; i < 48; i++) machine.ForwardRecorded();
    for (int i = 0; i < 32; i++) machine.Rewind();
    for (int i = 0; i < 32; i++) { machine.Pattern(); machine.Names(); }
}

// 同一进程与线程每轮交换两个版本的测量先后；进程启动、反射绑定、散列和输出均在计时外。
Run("普通整帧", m => m.Forward);
foreach (var machine in machines) machine.ResetHistory();
long historyStart = machines[0].Frame();
Run("整帧含 History.Record", m => m.ForwardRecorded);
Run("连续 History.Back", m => m.Rewind);
foreach (var machine in machines)
    if (machine.Frame() != historyStart) throw new InvalidOperationException("连续倒带帧号不符");
Run("DebugPattern 256×128", m => m.Pattern);
Run("DebugNames 512×480", m => m.Names);

// 活跃的整机仅在指定操作中前进；游标、整机序列化和调试像素使用真实接口复核。
void Run(string name, Func<BenchMachine, Action> choose)
{
    var actions = machines.Select(choose).ToArray();
    long[][] elapsed = machines.Select(_ => new long[samples]).ToArray();
    long[] allocations = new long[machines.Length];
    for (int sample = 0; sample < samples; sample++)
    for (int pos = 0; pos < machines.Length; pos++)
    {
        int i = (pos + sample) % machines.Length;
        long before = GC.GetAllocatedBytesForCurrentThread();
        long start = Stopwatch.GetTimestamp();
        actions[i]();
        elapsed[i][sample] = Stopwatch.GetTimestamp() - start;
        allocations[i] += GC.GetAllocatedBytesForCurrentThread() - before;
    }

    string expected = machines[0].Checksum();
    Console.WriteLine($"{name} frame={machines[0].Frame()} SHA256={expected}");
    for (int i = 0; i < machines.Length; i++)
    {
        if (machines[i].Checksum() != expected) throw new InvalidOperationException(name + " 两版结果不同");
        var ticks = elapsed[i];
        Array.Sort(ticks);
        double ms = 1000.0 / Stopwatch.Frequency;
        double mean = ticks.Average() * ms;
        double Percentile(double p) => ticks[(int)Math.Ceiling(samples * p) - 1] * ms;
        Console.WriteLine($"  {labels[i]} mean={mean:F3} p50={Percentile(.5):F3} p95={Percentile(.95):F3} " +
            $"p99={Percentile(.99):F3} ms, {1000 / mean:F2} 次/s, {allocations[i] / (double)samples:F2} B/次");
    }
}

/// <summary>用内置演示 ROM 在内存中建立整机和历史环；每个版本的运行时状态相互隔离。</summary>
sealed class BenchMachine
{
    readonly Func<int, bool> run;
    readonly Action record;
    readonly Func<bool> back;
    readonly Action<BinaryWriter> save;
    readonly Action<BinaryReader> load;
    readonly Func<ushort> pc;
    readonly Action<Action<float>?> setSamples;
    readonly Action<int,bool> mute;
    readonly WaveReader readWave;
    readonly Action<byte,byte> setPads;
    delegate void WaveReader(int channel,Span<float> samples);
    readonly Action<int[]> drawPattern, drawNames;
    readonly int[] pattern = new int[256 * 128], names = new int[512 * 480];
    public Func<long> Frame { get; }
    public Action ResetHistory { get; }
    public string DllHash { get; }

    public BenchMachine(string path)
    {
        string file = Path.GetFullPath(path);
        DllHash = Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(file)));
        var context = new AssemblyLoadContext(file);
        var nes = context.LoadFromAssemblyPath(file);
        var type = nes.GetType("NesLab.Core.Machine",true)!;
        var demo = nes.GetType("NesLab.Core.DemoRom",true)!.GetMethod("Build")!.Invoke(null,null);
        var machine = Activator.CreateInstance(type,[demo,null])!;
        var ppu = type.GetProperty("Ppu")!.GetValue(machine)!;
        var history = Activator.CreateInstance(nes.GetType("NesLab.Core.History",true)!,machine)!;
        run = type.GetMethod("RunFrame")!.CreateDelegate<Func<int,bool>>(machine);
        save = type.GetMethod("Save")!.CreateDelegate<Action<BinaryWriter>>(machine);
        load = type.GetMethod("Load")!.CreateDelegate<Action<BinaryReader>>(machine);
        var cpu = type.GetProperty("Cpu")!.GetValue(machine)!;
        pc = cpu.GetType().GetProperty("PC")!.GetMethod!.CreateDelegate<Func<ushort>>(cpu);
        var apu = type.GetProperty("Apu")!.GetValue(machine)!;
        setSamples = apu.GetType().GetProperty("SampleReady")!.SetMethod!.CreateDelegate<Action<Action<float>?>>(apu);
        mute = apu.GetType().GetMethod("SetMuted")!.CreateDelegate<Action<int,bool>>(apu);
        readWave = apu.GetType().GetMethod("CopyWaveform")!.CreateDelegate<WaveReader>(apu);
        var pad1 = type.GetField("Pad1")!;
        var pad2 = type.GetField("Pad2")!;
        setPads = (a,b) => { pad1.SetValue(machine,a); pad2.SetValue(machine,b); };
        record = HistoryCall<Action>(history,machine,"Record");
        back = HistoryCall<Func<bool>>(history,machine,"Back");
        ResetHistory = HistoryCall<Action>(history,machine,"Reset");
        Frame = ppu.GetType().GetProperty("Frame")!.GetMethod!.CreateDelegate<Func<long>>(ppu);
        drawPattern = ppu.GetType().GetMethod("DebugPattern")!.CreateDelegate<Action<int[]>>(ppu);
        drawNames = ppu.GetType().GetMethod("DebugNames")!.CreateDelegate<Action<int[]>>(ppu);
    }

    // 将来自另一个程序集的 Machine 类型绑定成无参委托，计时内无反射调用或参数装箱。
    static T HistoryCall<T>(object history, object machine, string method) where T : Delegate
    {
        var call = Expression.Call(Expression.Constant(history),method,null,Expression.Constant(machine));
        return Expression.Lambda<T>(call).Compile();
    }

    public void Forward() { if (!run(-1)) throw new InvalidOperationException("整帧提前停止"); }
    public void ForwardRecorded() { Forward(); record(); }
    public void Rewind() { if (!back()) throw new InvalidOperationException("倒带提前停止"); }
    public void Pattern() => drawPattern(pattern);
    public void Names() => drawNames(names);

    /// <summary>逐步采集完整机器、像素、六通道最近波形、回调次数及每个样本的位模式。</summary>
    public string CheckHistory()
    {
        using var evidence = new MemoryStream();
        using var trace = new BinaryWriter(evidence);
        float[] wave = new float[1024];
        int samples = 0;
        void Listen(float value) { trace.Write(value); samples++; }
        void CaptureBack()
        {
            Rewind();
            trace.Write(samples);
            trace.Write(Checksum());
            for (int channel = 0; channel < 6; channel++)
            {
                readWave(channel,wave);
                trace.Write(MemoryMarshal.AsBytes(wave.AsSpan()));
            }
        }

        ResetHistory();
        for (int i = 0; i < 16; i++)
        {
            setPads((byte)(7*i),(byte)(241-i));
            ForwardRecorded();
        }
        for (int i = 0; i < 5; i++) CaptureBack(); // 覆盖两个缓存命中、关键帧和新的一组。
        setSamples(Listen);
        CaptureBack();
        CaptureBack();
        if (samples == 0) throw new InvalidOperationException("回放没有投递采样");
        setSamples(null);
        CaptureBack();
        CaptureBack();
        mute(0,true);
        CaptureBack();
        mute(0,false);
        setPads(0xaa,0x55);
        ForwardRecorded(); // 改写旧时间线。
        CaptureBack();
        ResetHistory();
        if (back()) throw new InvalidOperationException("重建时间线后仍可倒退");
        for (int i = 0; i < 8; i++) { setPads((byte)(22+i),(byte)i); ForwardRecorded(); }
        for (int i = 0; i < 8; i++) CaptureBack();
        if (back()) throw new InvalidOperationException("倒带越过记录起点");
        return Convert.ToHexString(SHA256.HashData(evidence.GetBuffer().AsSpan(0,(int)evidence.Length)));
    }

    /// <summary>从同一快照两次运行整帧，再通过真实采样回调嵌套 RunFrame，最后恢复现场。</summary>
    public string CheckScheduling()
    {
        using var snap = new MemoryStream();
        using var writer = new BinaryWriter(snap);
        using var reader = new BinaryReader(snap);
        save(writer);
        long start = Frame();
        string initial = Checksum();
        if (run(pc()) || Checksum() != initial) throw new InvalidOperationException("断点执行了取指");
        Forward();
        if (Frame() != start + 1) throw new InvalidOperationException("整帧越过首个边界");
        string advanced = Checksum();
        snap.Position = 0;
        load(reader);
        if (!run(65536) || Frame() != start + 1 || Checksum() != advanced)
            throw new InvalidOperationException("从旧帧恢复后，指令调度与前一次不同");

        bool invoked = false;
        setSamples(_ => {
            if (invoked) return;
            invoked = true;
            Forward();
        });
        try { Forward(); }
        finally { setSamples(null); }
        if (!invoked || Frame() != start + 2) throw new InvalidOperationException("嵌套的整帧请求未在同一边界返回");
        string result = Checksum();
        snap.Position = 0;
        load(reader);
        if (Checksum() != initial) throw new InvalidOperationException("调度复核没有恢复初始现场");
        return advanced + "/" + result;
    }

    /// <summary>同一阶段的存档和两份图像一起签名，验证计时过程实际产生一致结果。</summary>
    public string Checksum()
    {
        using var bytes = new MemoryStream();
        using var output = new BinaryWriter(bytes);
        save(output);
        output.Write(MemoryMarshal.AsBytes(pattern.AsSpan()));
        output.Write(MemoryMarshal.AsBytes(names.AsSpan()));
        return Convert.ToHexString(SHA256.HashData(bytes.GetBuffer().AsSpan(0,(int)bytes.Length)));
    }
}
