using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SimulationWindow());
    }
}

internal sealed class SimulationWindow : Form
{
    private readonly WebView2 view;
    private readonly int availableWorkers = Environment.ProcessorCount;
    private Process activeBenchmark;
    private bool benchmarkCancelled;

    public SimulationWindow()
    {
        Text = "K-D stablo — performanse i 3D demonstracija";
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        MinimumSize = new Size(420, 550);
        var screen = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1370, screen.Width), Math.Min(940, screen.Height));
        BackColor = Color.FromArgb(10, 20, 26);
        view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
        Controls.Add(view);
        Shown += LoadSimulation;
    }

    private async void LoadSimulation(object sender, EventArgs args)
    {
        try
        {
            var userDataFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "NASP", "NajbliziAerodrom");
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: userDataFolder);
            if (IsDisposed) return;

            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;

            view.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            view.CoreWebView2.Settings.AreBrowserAcceleratorKeysEnabled = false;
            view.CoreWebView2.NewWindowRequested += (source, request) => request.Handled = true;
            view.CoreWebView2.WebMessageReceived += HandleBenchmarkMessage;
            view.NavigateToString(ReadResource("Simulation.html"));
        }
        catch (WebView2RuntimeNotFoundException)
        {
            if (IsDisposed) return;
            MessageBox.Show(this, "Za pokretanje simulacije potreban je Microsoft Edge WebView2 Runtime.",
                Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
        catch (Exception error)
        {
            if (IsDisposed) return;
            MessageBox.Show(this, "Simulacija se nije mogla učitati.\r\n\r\n" + error.Message,
                Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private static string ReadResource(string name)
    {
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        {
            if (stream == null) return string.Empty;
            using (var reader = new StreamReader(stream)) return reader.ReadToEnd();
        }
    }

    private void SendBenchmarkMessage(string type, string payload)
    {
        if (!IsDisposed && !Disposing)
            view.CoreWebView2.PostWebMessageAsString(type + "\n" + payload);
    }

    private async Task<string> ReadBenchmarkDiagnostics(Process process)
    {
        var errors = new StringBuilder();
        string line;
        while ((line = await process.StandardError.ReadLineAsync()) != null)
        {
            if (line.StartsWith("build ", StringComparison.Ordinal) || line.StartsWith("queries ", StringComparison.Ordinal))
            {
                if (!benchmarkCancelled) SendBenchmarkMessage("benchmark-progress", line);
            }
            else errors.AppendLine(line);
        }
        return errors.ToString().Trim();
    }

    private static bool IsPositiveCount(string text)
    {
        long value;
        return long.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out value)
            && value > 0 && value <= 9007199254740991L;
    }

    private bool IsWorkerSelection(string text, bool pipeline)
    {
        var values = text.Split(',');
        if (pipeline ? values.Length != 1 : (values.Length > 3 || values[0] != "1")) return false;
        var previous = 0;
        foreach (var value in values)
        {
            int workers;
            if (!int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out workers)
                || workers <= previous || workers > availableWorkers) return false;
            previous = workers;
        }
        return true;
    }

    private async void HandleBenchmarkMessage(object sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (args.Source != "about:blank" && !args.Source.StartsWith("data:text/html", StringComparison.Ordinal)) return;
        var command = args.TryGetWebMessageAsString();
        if (command == "read-benchmark")
        {
            SendBenchmarkMessage("benchmark-capabilities", availableWorkers.ToString(CultureInfo.InvariantCulture));
            SendBenchmarkMessage("benchmark-saved-lv3", ReadResource("Queries.csv"));
            SendBenchmarkMessage("benchmark-saved-lv4", ReadResource("Build.csv"));
            SendBenchmarkMessage("benchmark-saved-lv4", ReadResource("LargeBuild.csv"));
            SendBenchmarkMessage("benchmark-saved-lv34", ReadResource("Pipeline.csv"));
            return;
        }
        if (command == "cancel-benchmark")
        {
            if (activeBenchmark != null && !activeBenchmark.HasExited)
            {
                benchmarkCancelled = true;
                try { activeBenchmark.Kill(); }
                catch (InvalidOperationException) { }
                catch (System.ComponentModel.Win32Exception error)
                {
                    if (!activeBenchmark.HasExited)
                    {
                        benchmarkCancelled = false;
                        SendBenchmarkMessage("benchmark-progress", "cancel-error " + error.Message);
                    }
                }
            }
            return;
        }
        var request = command.Split('|');
        if (request.Length != 6 || request[0] != "run-benchmark" || activeBenchmark != null) return;
        var phase = request[1];
        var distribution = request[2];
        var stations = request[3];
        var queries = request[4];
        var workers = request[5];
        var buildOnly = phase == "lv4";
        if ((distribution != "uniform" && distribution != "clustered")
            || !IsPositiveCount(stations) || (buildOnly ? queries != "0" : !IsPositiveCount(queries))
            || !IsWorkerSelection(workers, phase == "lv34"))
        {
            SendBenchmarkMessage("benchmark-error", "Unesi ispravan broj aerodroma, upita i niti.");
            return;
        }
        string name;
        switch (phase)
        {
            case "lv3":
                name = "kd_parallel.exe";
                break;
            case "lv4":
                name = "kd_build.exe";
                break;
            case "lv34":
                name = "kd_pipeline.exe";
                break;
            default:
                SendBenchmarkMessage("benchmark-error", "Odabrani scenario mjerenja nije podržan.");
                return;
        }
        try
        {
            var directory = AppDomain.CurrentDomain.BaseDirectory;
            var executable = Path.Combine(directory, name);
            if (!File.Exists(executable))
                throw new FileNotFoundException("U folderu aplikacije nedostaje " + name + ".");

            var arguments = "--csv " + distribution + " " + stations + " " + (buildOnly ? "" : queries + " ") + workers;
            var startInfo = new ProcessStartInfo(executable, arguments)
            {
                WorkingDirectory = directory,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            using (var process = Process.Start(startInfo))
            {
                benchmarkCancelled = false;
                activeBenchmark = process;
                var stdout = process.StandardOutput.ReadToEndAsync();
                var stderr = ReadBenchmarkDiagnostics(process);
                await Task.Run(() => process.WaitForExit());
                var csv = await stdout;
                var diagnostics = await stderr;
                if (benchmarkCancelled)
                {
                    SendBenchmarkMessage("benchmark-cancelled", "");
                    return;
                }
                if (process.ExitCode != 0) throw new InvalidOperationException(diagnostics);
                SendBenchmarkMessage("benchmark-result-" + phase, csv);
            }
        }
        catch (Exception error)
        {
            SendBenchmarkMessage("benchmark-error", "Mjerenje nije uspjelo. " + error.Message);
        }
        finally
        {
            activeBenchmark = null;
        }
    }

    protected override void OnFormClosed(FormClosedEventArgs args)
    {
        try
        {
            if (activeBenchmark != null && !activeBenchmark.HasExited)
                activeBenchmark.Kill();
        }
        catch (InvalidOperationException) { }
        catch (System.ComponentModel.Win32Exception) { }
        base.OnFormClosed(args);
    }
}
