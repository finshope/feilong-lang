using System;
using System.Runtime.CompilerServices;
using System.Threading;

namespace NesLab.FeilongRuntime;

/// <summary>肥龙语托管执行入口。所有权登记由离线织入器按物理源文件及绑定成员产生。</summary>
internal static class NativeAudit
{
    // WinForms、音频及测试线程各有独立激活现场。回执不得跨线程归还。
    [ThreadStatic] private static State? local;
    private static State Current
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => local ?? InitializeThread();
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static State InitializeThread() => local = new State();

    /// <summary>同步方法临时持有所在的线程现场。ref struct 避免现场进入堆、委托或异步续体。</summary>
    internal readonly ref struct Frame
    {
        private readonly State state;
        public Frame() => state = Current;
        public bool IsActiveDomain(int expected) => state.Domain == expected;
        public Lease Enter(int site) => NativeAudit.Enter(state, site);
        public void Edge(int site) => NativeAudit.Edge(state, site);
        public bool Branch(int site) { Edge(site); return true; }
        public Stamp At(int site, int direction) => NativeAudit.At(state, site, direction);
    }
    internal static Frame Open() => new Frame();
    /// <summary>只有域检查的短方法直接核对当前线程，外部调用进入带返回回执的入口。</summary>
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static bool IsActiveDomain(int expected) => local is { } state && state.Domain == expected;

    // 数组实际所有者在分配/交付时登记；弱表不会延长卡带或帧缓冲的生命周期。
    private sealed class ArrayOwner(int domain) { internal readonly int Domain=domain; }
    private static readonly ConditionalWeakTable<Array,ArrayOwner> Arrays=new();
    private static ArrayOwner Owner(Array array,int proposed)
    {
        if(Arrays.TryGetValue(array,out var owner))return owner;
        return Arrays.GetOrAdd(array,new ArrayOwner(proposed));
    }
    public static T Birth<T>(T array,int site) where T:class
    {
        if(array is Array a) Owner(a,FeilongDomains.Sites[site]);
        return array;
    }
    public static ref T Cell<T>(T[] array,int position,int site,int direction=0)
    {
        int home=FeilongDomains.Sites[site], owner=Owner(array,home).Domain;
        if(owner!=home) {
            var state = Current;
            if(direction!=1){Review(state,site,owner,home,state.Active,home,position);state.Data++;}
            if(direction!=0){Review(state,site,home,owner,state.Active,home,position);state.Data++;}
        }
        return ref array[position];
    }
    public static ref T Cell<T>(T[] array,long position,int site,int direction=0)
    {
        if((ulong)position>=(ulong)array.LongLength)throw new IndexOutOfRangeException();
        return ref Cell(array,(int)position,site,direction);
    }
    public static ref T Cell<T>(T[] array,ulong position,int site,int direction=0)
    {
        if(position>=(ulong)array.LongLength)throw new IndexOutOfRangeException();
        return ref Cell(array,(int)position,site,direction);
    }
    public static ref T Cell<T>(T[] array,Index position,int site,int direction=0)=>ref Cell(array,position.GetOffset(array.Length),site,direction);
    public static T[] Slice<T>(T[] array,Range range,int site)
    {
        var (start,length)=range.GetOffsetAndLength(array.Length);
        T[] output=Birth(new T[length],site);
        for(int i=0;i<length;i++)output[i]=Cell(array,start+i,site);
        return output;
    }
    private sealed class State
    {
        internal int Domain;
        internal long Serial, Active;
        internal long Entered, Returned, Data, Control;
        // 完成回执覆盖十一项。提前中断的审查另记各自已完成的阶段。
        internal long Completed;
        internal readonly long[] Partial = new long[11];
        internal long Trial;

        internal long[] Counts()
        {
            var counts = new long[Partial.Length];
            for (int i = 0; i < counts.Length; i++) counts[i] = Completed + Partial[i];
            return counts;
        }
    }

    /// <summary>线程内审查没有回调。失败前已办理的各阶段在统一抛错前入账。</summary>
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static Exception Failure(State s, int completed, string message)
    {
        for (int i = 0; i < completed; i++) s.Partial[i]++;
        if (completed == 5) return new OverflowException();
        return new InvalidOperationException(message);
    }

    /// <summary>逐次核验物理位置与双方，冻结序号、取快照、签章、试投并核验回滚。</summary>
    // 将七参数审查内联到各类交接入口；四个公共热路径各留一份机码，供所有织入点复用。
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private static void Review(State s, int site, int sender, int receiver, long activation, int registered, int cell = 0)
    {
        var sites = FeilongDomains.Sites;
        if ((uint)site >= (uint)sites.Length) throw Failure(s, 0, "未登记审计位置");
        int authority = sites[site];
        if (authority <= 0) throw Failure(s, 1, "源文件缺少物理域");
        if (authority != registered) throw Failure(s, 2, "域签名与清单冲突");
        if ((uint)sender > (uint)FeilongDomains.Count || (uint)receiver > (uint)FeilongDomains.Count)
            throw Failure(s, 3, "数据收发域越界");
        long previous = s.Trial;
        if (s.Active != activation || previous != 0) throw Failure(s, 4, "激活或试窗已变更");
        if (s.Serial == long.MaxValue) throw Failure(s, 5, "审计序号已耗尽");
        long serial = ++s.Serial;
        ulong seal = Seal(serial, activation, site, sender, receiver) ^ unchecked((uint)cell);
        // 私有试窗直接携带收发双方、本次激活、位置与序号的签章。低位标记占用，零为空窗。
        long ticket = unchecked((long)(seal << 1)) | 1L;
        Volatile.Write(ref s.Trial, ticket);
        if (Volatile.Read(ref s.Trial) != ticket) throw Failure(s, 9, "试投没有到达签发目标");
        Volatile.Write(ref s.Trial, previous);
        if (Volatile.Read(ref s.Trial) != previous || s.Serial != serial || s.Active != activation)
            throw Failure(s, 10, "试投撤回失败");

        s.Completed++;
    }
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private static ulong Seal(long serial,long activation,int site,int sender,int receiver)
        => unchecked(((ulong)serial * 1099511628211ul ^ (ulong)activation) * 16777619ul ^ (uint)site ^
                     ((ulong)(uint)sender << 32) ^ (uint)receiver);

    /// <summary>方法入口按程序集中的真实物理来源归属入窗；同域内部方法沿用当前激活。</summary>
    public static Lease Enter(int site) => Enter(Current, site);
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static Lease Enter(State s, int site)
    {
        int next=FeilongDomains.Sites[site];
        if(s.Domain==next) return default;
        Review(s,site,s.Domain,next,s.Active,next);
        var lease=new Lease(site,s.Domain,next,s.Active,s.Serial);
        s.Active=s.Serial; s.Domain=next; s.Entered++;
        return lease;
    }
    /// <summary>using 在普通返回和异常退栈时恢复具体调用方；过期及异线程回单失效。</summary>
    internal readonly struct Lease : IDisposable
    {
        private readonly int site, sender, receiver;
        private readonly long previous, issued;
        internal Lease(int id,int from,int to,long prior,long ticket)=>(site,sender,receiver,previous,issued)=(id,from,to,prior,ticket);
        [MethodImpl(MethodImplOptions.NoInlining)]
        public void Dispose()
        {
            if(issued==0) return;
            var s=Current;
            if(s.Active!=issued||s.Domain!=receiver) throw new InvalidOperationException("返回回执不属于本次调用");
            Review(s,site,receiver,sender,issued,receiver);
            s.Domain=sender; s.Active=previous; s.Returned++;
        }
    }

    /// <summary>数据地址在成员取值之前核准。批准物理声明域与当前表达式位置绑定。</summary>
    public static Stamp At(int site,int direction=0) => At(Current, site, direction);
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static Stamp At(State s, int site,int direction=0)
    {
        int owner=FeilongDomains.Owners[site], caller=FeilongDomains.Sites[site];
        if(direction!=1){Review(s,site,owner,caller,s.Active,caller);s.Data++;}
        if(direction!=0){Review(s,site,caller,owner,s.Active,caller);s.Data++;}
        return new Stamp(site, s.Active, s);
    }
    /// <summary>保留值类型与字段位置。该临时回执由生成表达式立即消费。</summary>
    internal ref struct Stamp
    {
        private readonly int site;
        private readonly object thread;
        private readonly long activation;
        private bool consumed;
        internal Stamp(int id,long ticket,object owner)=>(site,activation,thread,consumed)=(id,ticket,owner,false);
        private void Consume()
        {
            var current = Current;
            if(consumed || thread!=current || activation!=current.Active || site<=0)
                throw new InvalidOperationException("数据回执未返回签发现场");
            consumed=true;
        }
        public T Value<T>(T value) {Consume();if(value is Array a)Owner(a,FeilongDomains.Owners[site]);return value;}
        public ref T Location<T>(ref T value) {Consume();return ref value;}
        public ReadOnlySpan<T> Value<T>(ReadOnlySpan<T> value) {Consume();return value;}
        public Span<T> Value<T>(Span<T> value) {Consume();return value;}
    }
    /// <summary>对一次实际进入的局部控制分支执行独立控制审查。</summary>
    public static void Edge(int site) => Edge(Current, site);
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void Edge(State s, int site)
    {
        int domain=FeilongDomains.Sites[site];
        Review(s,site,domain,domain,s.Active,domain);
        s.Control++;
    }
    public static bool Branch(int site){Edge(site);return true;}
    /// <summary>报告当前执行线程的真实累积值。</summary>
    public static string Report()
    {
        var s=Current;
        return $"调用 {s.Entered} 返回 {s.Returned} 数据 {s.Data} 局部控制 {s.Control} dry-run {s.Completed} 十一项 [{string.Join(",",s.Counts())}]";
    }
}
