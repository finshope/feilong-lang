// 记录具有真实失效区域的 WM_PAINT；转交原 PixelView 的窗口过程完成双缓冲 GDI 绘制。
using System.Diagnostics;
using System.Runtime.InteropServices;

internal sealed class PaintMessages : NativeWindow
{
    private const int WmPaint = 0x000f;
    [DllImport("user32")] private static extern bool GetUpdateRect(IntPtr window, IntPtr rect, bool erase);
    public long Count { get; private set; }
    public long Ticks { get; private set; }

    protected override void WndProc(ref Message message)
    {
        if (message.Msg != WmPaint || !GetUpdateRect(Handle, IntPtr.Zero, false))
        {
            base.WndProc(ref message);
            return;
        }
        long start = Stopwatch.GetTimestamp();
        base.WndProc(ref message);
        Ticks += Stopwatch.GetTimestamp() - start;
        Count++;
    }
}
