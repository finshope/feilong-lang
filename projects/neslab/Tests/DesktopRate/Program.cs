// NesLab 真实桌面 1× 验收。临时目录独占主窗的数据、日志、报告和运行文件。
using System.Reflection;
using System.Runtime.Loader;
using System.Security.Cryptography;
using System.Text.Json;

internal static class Program
{
    internal const string ReportFile = "frames.json";

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length is < 1 or > 2) throw new ArgumentException("DesktopRate <NesLab.dll> [30|60]");
        int seconds = args.Length == 1 ? 30 : args[1] switch
        {
            "30" => 30,
            "60" => 60,
            _ => throw new ArgumentException("支持 30 或 60 秒的实际呈现窗口")
        };
        if (args[0] == "--measure") return Measure(seconds);

        string candidate = Path.GetFullPath(args[0]);
        var stage = Directory.CreateTempSubdirectory("neslab-desktop-rate-");
        try
        {
            foreach (var name in new[] {"DesktopRate.dll", "DesktopRate.exe", "DesktopRate.deps.json", "DesktopRate.runtimeconfig.json"})
                File.Copy(Path.Combine(AppContext.BaseDirectory, name), Path.Combine(stage.FullName, name));
            File.Copy(candidate, Path.Combine(stage.FullName, "NesLab.dll"));
            File.Copy(Path.ChangeExtension(candidate, ".exe"), Path.Combine(stage.FullName, "NesLab.exe"));

            int code = PrivateDesktop.Run(stage.FullName, seconds);
            string report = Path.Combine(stage.FullName, ReportFile);
            if (File.Exists(report)) Console.WriteLine(File.ReadAllText(report));
            string error = Path.Combine(stage.FullName, "Data", "errors.log");
            if (File.Exists(error)) Console.Error.WriteLine(File.ReadAllText(error));
            return code;
        }
        finally { stage.Delete(recursive:true); }
    }

    // 子进程的工作目录、BaseDirectory、Windows 桌面都在父进程新建的隔离环境中。
    private static int Measure(int seconds)
    {
        ApplicationConfiguration.Initialize();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        string dll = Path.Combine(AppContext.BaseDirectory, "NesLab.dll");
        var nes = AssemblyLoadContext.Default.LoadFromAssemblyPath(dll);
        using var window = (Form)Activator.CreateInstance(nes.GetType("NesLab.Desktop.MainWindow", true)!, [null])!;
        window.StartPosition = FormStartPosition.Manual;
        var desktop = Screen.PrimaryScreen!.WorkingArea;
        window.Location = new Point(desktop.Left + 8, desktop.Top + 8);
        window.ShowInTaskbar = false;
        using var collector = new PresentedFrames(window, Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(dll))), seconds);
        window.Shown += (_, _) => window.BeginInvoke((Action)(() => { window.Activate(); window.Focus(); }));
        Application.Run(window);
        string json = JsonSerializer.Serialize(collector.Result ?? throw new InvalidOperationException("主窗在采样结束前退出"));
        File.WriteAllText(Path.Combine(AppContext.BaseDirectory, ReportFile), json);
        return collector.Passed ? 0 : 1;
    }
}
