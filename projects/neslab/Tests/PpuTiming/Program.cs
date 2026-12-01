// NesLab 肥龙语 PPU 差分。原版每次走一个点，候选版走 CPU 尾部的两个连续点。
using System.Reflection;
using System.Runtime.Loader;

if (args.Length != 2) throw new ArgumentException("PpuTiming <原版 DLL> <肥龙语版 DLL>");
var reference = Load(args[0]);
var candidate = Load(args[1]);
int[] mappers = [0, 4, 9, 10, 19, 48, 64, 118, 119, 163];
foreach (int mapper in mappers) Compare(reference, candidate, mapper);
Console.WriteLine($"{mappers.Length} 种板卡各 190,000 点一致，包括点位、PPUSTATUS/OAMDATA、NMI/IRQ、中途改写与快照恢复。");
foreach (var assembly in new[] {reference, candidate})
    foreach (int mapper in new[] {0, 2, 94, 180}) CheckSharedWindow(assembly, mapper);
Console.WriteLine("四种固定板的双 PPU、直接 Cart.Load 镜像切换、CHR ROM 与 CHR RAM 读写通过。");

// 独立上下文加载两个同名程序集，测试只创建内存中的卡带和 PPU。
static Assembly Load(string path) => new AssemblyLoadContext(path).LoadFromAssemblyPath(Path.GetFullPath(path));

// 两台 PPU 用相同输入推进；奇数长度扫描线覆盖奇、偶两种成对起点。
static void Compare(Assembly reference, Assembly candidate, int mapper)
{
    var rom = new byte[16 + 32768 + 8192];
    "NES\x1a"u8.CopyTo(rom);
    rom[4] = 2;
    rom[5] = 1;
    rom[6] = (byte)((mapper & 15) << 4);
    rom[7] = (byte)(mapper & 0xf0);
    new Random(mapper + 123).NextBytes(rom.AsSpan(16));
    var old = new Beam(reference, rom, paired:false);
    var next = new Beam(candidate, rom, paired:true);
    var inputs = new Random(12356);
    using var a = new MemoryStream();
    using var b = new MemoryStream();
    using var left = new BinaryWriter(a);
    using var right = new BinaryWriter(b);
    using var restore = new BinaryReader(a);
    for (int step = 0; step < 95_000; step++)
    {
        if (step % 53 == 0)
        {
            int address = inputs.Next(8);
            byte value = (byte)inputs.Next(256);
            old.Write(address, value);
            next.Write(address, value);
        }
        if (step % 79 == 0)
        {
            int address = inputs.Next(8);
            if (old.Read(address) != next.Read(address)) throw Error(mapper, step, "寄存器读取");
        }
        old.Step();
        next.Step();
        if (old.Dot() != next.Dot() || old.Nmi() != next.Nmi() || old.Irq() != next.Irq())
            throw Error(mapper, step, "点位或中断线");
        if (step % 503 != 0) continue;
        a.SetLength(0);
        b.SetLength(0);
        old.Save(left);
        next.Save(right);
        if (!a.GetBuffer().AsSpan(0,(int)a.Length).SequenceEqual(b.GetBuffer().AsSpan(0,(int)b.Length)))
            throw Error(mapper, step, "PPU/卡带快照");
        a.Position = 0;
        next.Restore(restore);
    }
}

// 错误包含首个偏离的卡带和绝对点号，可直接用同一输入重放。
static Exception Error(int mapper, int step, string operation) =>
    new InvalidOperationException($"Mapper {mapper}，点 {step * 2}，{operation} 有差异。");

// 两台 PPU 连接同一张卡，独立 CIRAM；仅恢复卡带，让两台设备立即看见新的水平或垂直镜像。
static void CheckSharedWindow(Assembly assembly, int mapper)
{
    var cartType = assembly.GetType("NesLab.Core.Cartridge", true)!;
    var ppuType = assembly.GetType("NesLab.Core.Ppu", true)!;
    var fromBytes = cartType.GetMethod("FromBytes")!;
    var rom = new byte[16 + 32768 + 8192];
    "NES\x1a"u8.CopyTo(rom);
    rom[4] = 2;
    rom[5] = 1;
    rom[6] = (byte)((mapper & 15) << 4);
    rom[7] = (byte)(mapper & 0xf0);
    rom[16 + 32768 + 37] = 0xb6;
    var cart = fromBytes.Invoke(null, [rom])!;
    var first = new TestBus(ppuType, cart);
    var second = new TestBus(ppuType, cart);
    first.Store(0x2000, 0x11);
    first.Store(0x2800, 0x22);
    second.Store(0x2000, 0x33);
    second.Store(0x2800, 0x44);
    if (first.Fetch(0x2400) != 0x11 || second.Fetch(0x2400) != 0x33)
        throw new InvalidOperationException($"Mapper {mapper} 的水平镜像或 CIRAM 隔离出错");
    rom[6] |= 1;
    var vertical = fromBytes.Invoke(null, [rom])!;
    using var stream = new MemoryStream();
    using var writer = new BinaryWriter(stream);
    cartType.GetMethod("Save")!.Invoke(vertical, [writer]);
    stream.Position = 0;
    using var reader = new BinaryReader(stream);
    cartType.GetMethod("Load")!.Invoke(cart, [reader]);
    if (first.Fetch(0x2400) != 0x22 || second.Fetch(0x2400) != 0x44)
        throw new InvalidOperationException($"Mapper {mapper} 的直接卡带恢复没有更新两台 PPU 的映射");
    first.Store(37, 0x85);
    if (second.Fetch(37) != 0xb6) throw new InvalidOperationException($"Mapper {mapper} 的 CHR ROM 被改写");
    rom[5] = 0;
    var writable = fromBytes.Invoke(null, [rom[..(16 + 32768)]])!;
    new TestBus(ppuType, writable).Store(37, 0xe8);
    if (new TestBus(ppuType, writable).Fetch(37) != 0xe8)
        throw new InvalidOperationException($"Mapper {mapper} 的 CHR RAM 修改没有跨 PPU 生效");
}

// 验证真实取数入口；写入经 CPU 的 PPUADDR、PPUDATA 寄存器。
sealed class TestBus
{
    internal readonly Func<int,byte> Fetch;
    readonly Action<int,byte> write;

    internal TestBus(Type ppu, object cart)
    {
        var device = Activator.CreateInstance(ppu, [cart])!;
        Fetch = ppu.GetMethod("Fetch", BindingFlags.NonPublic | BindingFlags.Instance)!.CreateDelegate<Func<int,byte>>(device);
        write = ppu.GetMethod("CpuWrite")!.CreateDelegate<Action<int,byte>>(device);
    }

    internal void Store(int address, byte value)
    {
        write(6, (byte)(address >> 8));
        write(6, (byte)address);
        write(7, value);
    }
}

// 委托绑定到该端真实设备，不经 UI、宿主音频或玩家文件。
sealed class Beam
{
    public readonly Action Step;
    public readonly Action<int,byte> Write;
    public readonly Func<int,byte> Read;
    public readonly Func<int> Dot;
    public readonly Func<bool> Nmi, Irq;
    private readonly Action<BinaryWriter> savePpu, saveCart;
    private readonly Action<BinaryReader> loadPpu, loadCart;

    public Beam(Assembly assembly, byte[] rom, bool paired)
    {
        var cartType = assembly.GetType("NesLab.Core.Cartridge", true)!;
        var cart = cartType.GetMethod("FromBytes")!.Invoke(null,[rom])!;
        var ppuType = assembly.GetType("NesLab.Core.Ppu", true)!;
        var ppu = Activator.CreateInstance(ppuType, [cart])!;
        const BindingFlags methods = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
        var tick = ppuType.GetMethod("Tick", methods)!.CreateDelegate<Action>(ppu);
        Step = paired ? ppuType.GetMethod("TickPair", methods)!.CreateDelegate<Action>(ppu) : () => { tick(); tick(); };
        Write = ppuType.GetMethod("CpuWrite")!.CreateDelegate<Action<int,byte>>(ppu);
        Read = ppuType.GetMethod("CpuRead")!.CreateDelegate<Func<int,byte>>(ppu);
        Dot = ppuType.GetProperty("Dot")!.GetMethod!.CreateDelegate<Func<int>>(ppu);
        Nmi = ppuType.GetProperty("NmiLine")!.GetMethod!.CreateDelegate<Func<bool>>(ppu);
        Irq = cartType.GetProperty("IrqLine")!.GetMethod!.CreateDelegate<Func<bool>>(cart);
        savePpu = ppuType.GetMethod("Save")!.CreateDelegate<Action<BinaryWriter>>(ppu);
        saveCart = cartType.GetMethod("Save")!.CreateDelegate<Action<BinaryWriter>>(cart);
        loadPpu = ppuType.GetMethod("Load")!.CreateDelegate<Action<BinaryReader>>(ppu);
        loadCart = cartType.GetMethod("Load")!.CreateDelegate<Action<BinaryReader>>(cart);
    }

    // 两个设备状态顺序固定，同时核对精灵总线与卡带锁存器。
    public void Save(BinaryWriter w) { savePpu(w); saveCart(w); }
    public void Restore(BinaryReader r) { loadPpu(r); loadCart(r); }
}
