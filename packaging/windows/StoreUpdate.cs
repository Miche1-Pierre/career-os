// Career OS launcher: updates from the Microsoft Store, asked from inside the app (src/server/services/app-update.ts).
//
//   --check-update   one JSON line: {"ok":true,"updates":1,"mandatory":false,"silent":true} (nothing is installed)
//   --update         a small window downloads and installs the update with the Store's own API (Windows.Services.Store:
//                    nothing comes from anywhere else). The app has already stopped (its database closed cleanly).
//                    Windows closes this window to install, then starts Career OS again (RegisterApplicationRestart).
//                    Nothing to install, or a failure: this window starts Career OS again itself.
//
// Kept apart from CareerOS.cs: the Windows Runtime types are only loaded in these modes.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Windows.Foundation;
using Windows.Services.Store;

static class StoreUpdate
{
    [ComImport, Guid("3E68D4BD-7135-4D10-8018-9FB6D9F33FA1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IInitializeWithWindow
    {
        void Initialize(IntPtr hwnd);
    }

    /// <summary>Waits for a Windows Runtime operation from a background thread.</summary>
    static T Wait<T>(IAsyncOperation<T> operation)
    {
        using (ManualResetEvent done = new ManualResetEvent(false))
        {
            operation.Completed = (o, s) => done.Set();
            if (operation.Status == AsyncStatus.Started) done.WaitOne();
            if (operation.Status == AsyncStatus.Completed) return operation.GetResults();
            if (operation.Status == AsyncStatus.Error) Marshal.ThrowExceptionForHR(operation.ErrorCode.HResult);
            throw new OperationCanceledException();
        }
    }

    internal static string Json(string value)
    {
        StringBuilder b = new StringBuilder("\"");
        foreach (char c in value ?? "")
        {
            if (c == '"' || c == '\\') b.Append('\\').Append(c);
            else if (c < ' ') b.Append(' ');
            else b.Append(c);
        }
        return b.Append('"').ToString();
    }

    internal static string Describe(Exception e)
    {
        return e.Message.Trim() + " (0x" + Marshal.GetHRForException(e).ToString("X8") + ")";
    }

    /// <summary>--check-update: asks the Store, prints one JSON line.</summary>
    public static int Check()
    {
        string json = null;
        // The Store's operations run in the multithreaded apartment; the launcher's main thread is a UI thread.
        Thread worker = new Thread(() =>
        {
            try
            {
                StoreContext context = StoreContext.GetDefault();
                IReadOnlyList<StorePackageUpdate> updates = Wait(context.GetAppAndOptionalStorePackageUpdatesAsync());
                bool mandatory = false;
                foreach (StorePackageUpdate u in updates) mandatory |= u.Mandatory;
                json = "{\"ok\":true,\"updates\":" + updates.Count + ",\"mandatory\":" + (mandatory ? "true" : "false") +
                       ",\"silent\":" + (context.CanSilentlyDownloadStorePackageUpdates ? "true" : "false") + "}";
            }
            catch (Exception e)
            {
                json = "{\"ok\":false,\"error\":" + Json(Describe(e)) + "}";
            }
        });
        worker.SetApartmentState(ApartmentState.MTA);
        worker.Start();
        worker.Join();
        Console.Out.WriteLine(json);
        Console.Out.Flush();
        return 0;
    }

    /// <summary>--update: the update window.</summary>
    public static int Run(string lang)
    {
        // Windows closes this window to install the update, then starts it again with this command line.
        try { Launcher.RegisterApplicationRestart("--after-update", Launcher.RestartAfterUpdateOnlyFlags); } catch (Exception) { }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new UpdateWindow(lang == "en"));
        return 0;
    }
}

sealed class UpdateWindow : Form
{
    readonly bool en;
    readonly Label status;
    readonly ProgressBar bar;
    readonly Button reopen;
    readonly DateTime started = DateTime.UtcNow;
    readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    StoreContext context;
    IReadOnlyList<StorePackageUpdate> updates;
    bool silent;
    bool finished;

    string T(string fr, string english) { return en ? english : fr; }

    public UpdateWindow(bool english)
    {
        en = english;
        Text = "Career OS";
        FormBorderStyle = FormBorderStyle.FixedSingle;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(460, 200);
        MaximizeBox = false;
        MinimizeBox = true;
        ControlBox = true;
        ShowInTaskbar = true;
        BackColor = Color.White;
        Font = new Font("Segoe UI", 10f);
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }

        PictureBox logo = new PictureBox { Location = new Point(24, 24), Size = new Size(56, 56), SizeMode = PictureBoxSizeMode.Zoom };
        try { logo.Image = Image.FromFile(Path.Combine(root, "Assets", "Square44x44Logo.png")); } catch (Exception) { }
        Label title = new Label
        {
            Text = T("Mise à jour de Career OS", "Updating Career OS"),
            Font = new Font("Segoe UI Semibold", 14f),
            ForeColor = Color.FromArgb(28, 25, 23),
            AutoSize = false,
            Location = new Point(96, 22),
            Size = new Size(340, 30),
        };
        status = new Label
        {
            Text = T("Recherche de la nouvelle version…", "Looking for the new version…"),
            ForeColor = Color.FromArgb(87, 83, 78),
            AutoSize = false,
            Location = new Point(97, 54),
            Size = new Size(340, 66),
        };
        bar = new ProgressBar { Location = new Point(97, 132), Size = new Size(339, 8), Style = ProgressBarStyle.Marquee, MarqueeAnimationSpeed = 30, Maximum = 1000 };
        reopen = new Button
        {
            Text = T("Rouvrir Career OS", "Reopen Career OS"),
            Location = new Point(286, 150),
            Size = new Size(150, 32),
            Visible = false,
        };
        reopen.Click += (s, e) => { Relaunch(); Close(); };
        Controls.Add(logo);
        Controls.Add(title);
        Controls.Add(status);
        Controls.Add(bar);
        Controls.Add(reopen);
    }

    void Ui(Action action)
    {
        try { if (IsHandleCreated && !IsDisposed) BeginInvoke(action); } catch (Exception) { }
    }

    void Say(string text, double progress)
    {
        status.Text = text;
        if (progress < 0)
        {
            bar.Style = ProgressBarStyle.Marquee;
        }
        else
        {
            bar.Style = ProgressBarStyle.Continuous;
            bar.Value = Math.Max(0, Math.Min(1000, (int)(progress * 1000)));
        }
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        Log("--- " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " mise à jour demandée");
        try
        {
            context = StoreContext.GetDefault();
            // The Store's own dialogs (if any) belong to this window.
            ((StoreUpdate.IInitializeWithWindow)(object)context).Initialize(Handle);
            IAsyncOperation<IReadOnlyList<StorePackageUpdate>> find = context.GetAppAndOptionalStorePackageUpdatesAsync();
            find.Completed = (o, s) => Ui(() => Found(o, s));
        }
        catch (Exception ex)
        {
            Fail(StoreUpdate.Describe(ex));
        }
    }

    void Found(IAsyncOperation<IReadOnlyList<StorePackageUpdate>> operation, AsyncStatus state)
    {
        if (state != AsyncStatus.Completed)
        {
            Fail(state == AsyncStatus.Error ? "0x" + operation.ErrorCode.HResult.ToString("X8") : state.ToString());
            return;
        }
        updates = operation.GetResults();
        Log(updates.Count + " mise(s) à jour");
        if (updates.Count == 0)
        {
            Say(T("Career OS est déjà à jour. Il se rouvre…", "Career OS is already up to date. Reopening…"), 1);
            finished = true;
            After(1500, () => { Relaunch(); Close(); });
            return;
        }
        silent = context.CanSilentlyDownloadStorePackageUpdates;
        Say(T("Career OS se ferme proprement…", "Career OS is closing properly…"), -1);
        // The app stopped itself when it opened this window: wait until its processes are gone (database closed).
        Thread waiter = new Thread(() => { WaitForAppToStop(30); Ui(Download); }) { IsBackground = true };
        waiter.Start();
    }

    void Download()
    {
        Say(T("Téléchargement de la nouvelle version…", "Downloading the new version…"), 0);
        try
        {
            IAsyncOperationWithProgress<StorePackageUpdateResult, StorePackageUpdateStatus> download = silent
                ? context.TrySilentDownloadStorePackageUpdatesAsync(updates)
                : context.RequestDownloadStorePackageUpdatesAsync(updates);
            download.Progress = (o, p) => Ui(() => Say(T("Téléchargement de la nouvelle version… ", "Downloading the new version… ") + Percent(p.TotalDownloadProgress), p.TotalDownloadProgress));
            download.Completed = (o, s) => Ui(() => Downloaded(o, s));
        }
        catch (Exception ex)
        {
            Fail(StoreUpdate.Describe(ex));
        }
    }

    void Downloaded(IAsyncOperationWithProgress<StorePackageUpdateResult, StorePackageUpdateStatus> operation, AsyncStatus state)
    {
        StorePackageUpdateState result = state == AsyncStatus.Completed ? operation.GetResults().OverallState : StorePackageUpdateState.OtherError;
        Log("téléchargement : " + state + " / " + result);
        if (result == StorePackageUpdateState.Canceled || state == AsyncStatus.Canceled)
        {
            Say(T("Mise à jour annulée. Career OS se rouvre…", "Update cancelled. Reopening Career OS…"), -1);
            finished = true;
            After(1500, () => { Relaunch(); Close(); });
            return;
        }
        if (result != StorePackageUpdateState.Completed)
        {
            Fail(Reason(result));
            return;
        }
        Say(T("Installation… Career OS va redémarrer tout seul.", "Installing… Career OS will restart by itself."), 0.8);
        // Windows restarts an app only if it ran for a minute: install once this window has been open that long.
        int wait = 60000 - (int)(DateTime.UtcNow - started).TotalMilliseconds;
        After(Math.Max(0, wait), Install);
    }

    void Install()
    {
        try
        {
            IAsyncOperationWithProgress<StorePackageUpdateResult, StorePackageUpdateStatus> install = silent
                ? context.TrySilentDownloadAndInstallStorePackageUpdatesAsync(updates)
                : context.RequestDownloadAndInstallStorePackageUpdatesAsync(updates);
            install.Progress = (o, p) => Ui(() => Say(T("Installation… Career OS va redémarrer tout seul.", "Installing… Career OS will restart by itself."), Math.Max(0.8, p.TotalDownloadProgress)));
            install.Completed = (o, s) => Ui(() => Installed(o, s));
        }
        catch (Exception ex)
        {
            Fail(StoreUpdate.Describe(ex));
        }
    }

    void Installed(IAsyncOperationWithProgress<StorePackageUpdateResult, StorePackageUpdateStatus> operation, AsyncStatus state)
    {
        // Usually never reached: Windows closes this window to install, then restarts Career OS.
        StorePackageUpdateState result = state == AsyncStatus.Completed ? operation.GetResults().OverallState : StorePackageUpdateState.OtherError;
        Log("installation : " + state + " / " + result);
        if (result == StorePackageUpdateState.Completed)
        {
            Say(T("Career OS est à jour. Il se rouvre…", "Career OS is up to date. Reopening…"), 1);
            finished = true;
            After(1500, () => { RelaunchInstalled(); Close(); });
            return;
        }
        if (result == StorePackageUpdateState.Canceled)
        {
            Say(T("Mise à jour annulée. Career OS se rouvre…", "Update cancelled. Reopening Career OS…"), -1);
            finished = true;
            After(1500, () => { Relaunch(); Close(); });
            return;
        }
        Fail(Reason(result));
    }

    string Reason(StorePackageUpdateState state)
    {
        switch (state)
        {
            case StorePackageUpdateState.ErrorLowBattery: return T("batterie trop faible : branche l'ordinateur puis réessaie.", "battery too low: plug in the computer and try again.");
            case StorePackageUpdateState.ErrorWiFiRecommended:
            case StorePackageUpdateState.ErrorWiFiRequired: return T("une connexion Wi-Fi est nécessaire.", "a Wi-Fi connection is needed.");
            default: return state.ToString();
        }
    }

    void Fail(string reason)
    {
        Log("échec : " + reason);
        finished = true;
        Say(T("La mise à jour n'a pas abouti (" + reason + "). Tes données n'ont pas bougé : le Store la proposera plus tard.",
              "The update did not go through (" + reason + "). Your data is untouched: the Store will offer it again later."), -1);
        bar.Visible = false;
        reopen.Visible = true;
        reopen.Focus();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        // Closed by the user before the end: Career OS must not stay stopped.
        if (!finished && e.CloseReason == CloseReason.UserClosing)
        {
            finished = true;
            Relaunch();
        }
        base.OnFormClosing(e);
    }

    static string Percent(double value)
    {
        return ((int)Math.Round(Math.Max(0, Math.Min(1, value)) * 100)) + " %";
    }

    void After(int milliseconds, Action action)
    {
        System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = Math.Max(1, milliseconds) };
        timer.Tick += (s, e) => { timer.Stop(); timer.Dispose(); action(); };
        timer.Start();
    }

    /// <summary>Waits until the app's Node.js processes (this package's node.exe) have stopped.</summary>
    void WaitForAppToStop(int seconds)
    {
        string node = Path.Combine(root, "node", "node.exe");
        DateTime until = DateTime.UtcNow.AddSeconds(seconds);
        while (DateTime.UtcNow < until)
        {
            bool running = false;
            foreach (Process p in Process.GetProcessesByName("node"))
            {
                try { if (string.Equals(p.MainModule.FileName, node, StringComparison.OrdinalIgnoreCase)) running = true; }
                catch (Exception) { }
                finally { p.Dispose(); }
            }
            if (!running) return;
            Thread.Sleep(300);
        }
        Log("Career OS tournait encore après " + seconds + " s");
    }

    /// <summary>Starts this version of Career OS again (nothing installed, or a failure).</summary>
    void Relaunch()
    {
        try { Process.Start(new ProcessStartInfo(Application.ExecutablePath, "--after-update") { UseShellExecute = false }); }
        catch (Exception ex) { Log("relance impossible : " + ex.Message); }
    }

    /// <summary>Starts the newly installed version (through Windows, which knows where it now lives).</summary>
    void RelaunchInstalled()
    {
        try { Process.Start("explorer.exe", "shell:AppsFolder\\" + Windows.ApplicationModel.Package.Current.Id.FamilyName + "!CareerOS"); }
        catch (Exception) { Relaunch(); }
    }

    void Log(string line)
    {
        try
        {
            string home = Environment.GetEnvironmentVariable("CAREER_OS_HOME");
            if (string.IsNullOrEmpty(home)) home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "CareerOS");
            string file = Path.Combine(home, "data", "app", "update.log");
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.AppendAllText(file, line + Environment.NewLine, new UTF8Encoding(false));
        }
        catch (Exception) { }
    }
}
