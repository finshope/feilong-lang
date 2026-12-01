// Win32 在创建 GUI 主线程之前指定桌面。测试窗口可真实获得焦点，玩家的可见桌面保持原焦点。
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

internal static class PrivateDesktop
{
    // 包括枚举、创建窗口和设置焦点所需的标准桌面访问权。
    private const uint DesktopAccess = 0x01ff;
    private const uint NoConsoleWindow = 0x08000000;
    private const int WarmupAndExitAllowanceMs = 60_000;

    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    private struct StartupInfo
    {
        public int size;
        public string? reserved, desktop, title;
        public int x, y, width, height, charsX, charsY, attribute, flags;
        public short show, reservedBytes;
        public IntPtr reservedPointer, input, output, error;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInfo { public IntPtr process, thread; public int pid, tid; }

    [DllImport("user32", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
    [DllImport("user32", SetLastError=true)] private static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool CreateProcess(string app, StringBuilder args, IntPtr procSecurity, IntPtr threadSecurity,
        bool inherit, uint flags, IntPtr env, string cwd, ref StartupInfo startup, out ProcessInfo child);
    [DllImport("kernel32")] private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32", SetLastError=true)] private static extern bool GetExitCodeProcess(IntPtr handle, out int exitCode);

    // 新进程直接使用专属桌面；退出使用主窗菜单，超时只终止此次夹具拥有的子进程。
    public static int Run(string directory, int seconds)
    {
        string name = "NesLab-Fps-" + Guid.NewGuid().ToString("N");
        IntPtr desktop = CreateDesktop(name, 0, 0, 0, DesktopAccess, 0);
        if (desktop == 0) throw new Win32Exception();
        try
        {
            string app = Path.Combine(directory, "DesktopRate.exe");
            var startup = new StartupInfo { size = Marshal.SizeOf<StartupInfo>(), desktop = name };
            var command = new StringBuilder($"\"{app}\" --measure {seconds}");
            if (!CreateProcess(app, command, 0, 0, false, NoConsoleWindow, 0, directory, ref startup, out var child))
                throw new Win32Exception();
            try
            {
                using var process = Process.GetProcessById(child.pid);
                if (!process.WaitForExit(seconds * 1000 + WarmupAndExitAllowanceMs))
                {
                    process.Kill();
                    process.WaitForExit();
                    throw new TimeoutException("隔离主窗未在采样与预热的时限内完成实时验收");
                }
                if (!GetExitCodeProcess(child.process, out int code)) throw new Win32Exception();
                return code;
            }
            finally { CloseHandle(child.thread); CloseHandle(child.process); }
        }
        finally { if (!CloseDesktop(desktop)) Console.Error.WriteLine($"关闭隔离桌面失败：{Marshal.GetLastWin32Error()}"); }
    }
}
