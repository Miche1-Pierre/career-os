// Career OS launcher (Microsoft Store package): starts the app without a console window and opens it in the browser.
// Compiled by scripts/package-msix.mjs with the C# compiler that ships with Windows (.NET Framework 4), with the
// Windows Runtime metadata for the Store updates (StoreUpdate.cs):
//   csc /target:winexe /win32icon:career-os.ico /out:CareerOS.exe CareerOS.cs StoreUpdate.cs /reference:…winmd
//
// Modes:
//   CareerOS.exe                  starts the app (a second launch just shows it)
//   CareerOS.exe --after-update   the same, started again by Windows after an update: opens the browser only if no
//                                 Career OS page comes back by itself (the page that asked for the update reloads)
//   CareerOS.exe --check-update   asks the Microsoft Store whether a newer version is published (one JSON line)
//   CareerOS.exe --update         update window: downloads and installs the new version, then Windows restarts the app
//
// Package layout: CareerOS.exe, node\node.exe, app.zip (the prebuilt app), app.version.
// The app ships as an archive because MSIX refuses file names with brackets, which the app's pages use ([id]…).
// Each new version is unpacked once into %LOCALAPPDATA%\CareerOS-Store\<version> (the package's private storage:
// Windows removes it with the app). The user's documents, settings and backups live in %USERPROFILE%\CareerOS
// (CAREER_OS_HOME), the live database in %USERPROFILE%\.careeros: both on this computer, out of Documents, which
// OneDrive often syncs (scripts/app-home.mjs). Versions up to 0.1 kept the files in Documents\CareerOS: the launcher
// passes that folder, wherever Windows really keeps Documents (OneDrive included), as CAREER_OS_PREVIOUS_HOME, and
// start-local.mjs moves them once, every file checked. start-local.mjs also stops the app once no Career OS page has
// been open for a while (--idle-exit).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Launcher
{
    static readonly object Gate = new object();
    static readonly Queue<string> Tail = new Queue<string>();
    static StreamWriter log;

    // Restart only after an update (not after a crash, a hang or a reboot).
    internal const int RestartAfterUpdateOnlyFlags = 1 | 2 | 8; // RESTART_NO_CRASH | RESTART_NO_HANG | RESTART_NO_REBOOT

    [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    internal static extern int RegisterApplicationRestart(string commandLine, int flags);

    [STAThread]
    static int Main(string[] args)
    {
        List<string> options = new List<string>(args);
        if (options.Contains("--check-update")) return StoreUpdate.Check();
        if (options.Contains("--update")) return StoreUpdate.Run(options.Contains("--lang=en") ? "en" : "fr");
        bool afterUpdate = options.Contains("--after-update");

        string root = AppDomain.CurrentDomain.BaseDirectory;
        string node = Path.Combine(root, "node", "node.exe");
        string archive = Path.Combine(root, "app.zip");
        string home = Environment.GetEnvironmentVariable("CAREER_OS_HOME"); // tests only
        string previous = Environment.GetEnvironmentVariable("CAREER_OS_PREVIOUS_HOME"); // tests only
        if (string.IsNullOrEmpty(home))
        {
            home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "CareerOS");
            // Where versions up to 0.1 kept the files: the real Documents folder, as Windows knows it (redirected to
            // OneDrive\Documents when OneDrive backs it up).
            if (string.IsNullOrEmpty(previous))
            {
                string documents = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                if (!string.IsNullOrEmpty(documents)) previous = Path.Combine(documents, "CareerOS");
            }
        }
        string runtime = Environment.GetEnvironmentVariable("CAREER_OS_RUNTIME_DIR"); // tests only
        if (string.IsNullOrEmpty(runtime)) runtime = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CareerOS-Store");
        string logPath = Path.Combine(home, "data", "app", "career-os.log");
        OpenLog(logPath);

        if (!File.Exists(node) || !File.Exists(archive) || !File.Exists(Path.Combine(root, "unpack.mjs")) || !File.Exists(Path.Combine(root, "app.version")))
        {
            Fail("Des fichiers de Career OS manquent. Réinstalle l'application depuis le Microsoft Store.");
            return 1;
        }

        string version = File.ReadAllText(Path.Combine(root, "app.version")).Trim();
        string app = Path.Combine(runtime, version);
        string error = Prepare(node, root, runtime, version, app);
        if (error != null)
        {
            Fail("Career OS n'a pas pu se préparer : " + error + Environment.NewLine + Environment.NewLine + "Journal : " + logPath);
            return 1;
        }

        ProcessStartInfo start = new ProcessStartInfo(node, "\"" + Path.Combine(app, "scripts", "start-local.mjs") + "\" --open --idle-exit" + (afterUpdate ? " --after-update" : ""))
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            WorkingDirectory = app,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };
        start.EnvironmentVariables["CAREER_OS_HOME"] = home;
        if (!string.IsNullOrEmpty(previous)) start.EnvironmentVariables["CAREER_OS_PREVIOUS_HOME"] = previous;

        Process child;
        try
        {
            child = Process.Start(start);
        }
        catch (Exception e)
        {
            Fail("Career OS n'a pas pu démarrer : " + e.Message);
            return 1;
        }

        // The Store may install an update while Career OS runs (in the background, or from the app): Windows closes the
        // app, then starts it again with this command line.
        try { RegisterApplicationRestart("--after-update", RestartAfterUpdateOnlyFlags); } catch (Exception) { }

        DataReceivedEventHandler write = (sender, e) => { if (e.Data != null) Log(e.Data); };
        child.OutputDataReceived += write;
        child.ErrorDataReceived += write;
        child.BeginOutputReadLine();
        child.BeginErrorReadLine();
        child.WaitForExit();
        child.WaitForExit(); // flushes the asynchronous readers

        int code = child.ExitCode;
        if (code != 0)
        {
            string details;
            lock (Gate) details = string.Join(Environment.NewLine, Tail.ToArray());
            Fail("Career OS s'est arrêté à cause d'une erreur." + Environment.NewLine + Environment.NewLine + details +
                 Environment.NewLine + Environment.NewLine + "Journal complet : " + logPath);
        }
        if (log != null) log.Dispose();
        return code;
    }

    /// <summary>Unpacks this version of the app once (a window shows progress); unpack.mjs also removes older versions.</summary>
    static string Prepare(string node, string root, string runtime, string version, string app)
    {
        string ready = Path.Combine(app, ".ready");
        if (File.Exists(ready)) return null;

        // Two launches at once: the second one waits for the first to finish unpacking.
        using (Mutex mutex = new Mutex(false, "Local\\CareerOS-Store-unpack"))
        {
            try { mutex.WaitOne(); } catch (AbandonedMutexException) { }
            try
            {
                if (File.Exists(ready)) return null;
                string error = null;
                Form form = Splash();
                Thread worker = new Thread(() =>
                {
                    try { error = Unpack(node, root, runtime, version); }
                    catch (Exception e) { error = e.Message; }
                    try { form.BeginInvoke((MethodInvoker)form.Close); } catch (Exception) { }
                });
                form.Shown += (s, e) => worker.Start();
                Application.Run(form);
                worker.Join();
                if (error == null && !File.Exists(ready)) error = "décompression inachevée";
                return error;
            }
            finally
            {
                mutex.ReleaseMutex();
            }
        }
    }

    // Node.js unpacks (unpack.mjs): it handles the paths longer than 260 characters that the app has once unpacked.
    static string Unpack(string node, string root, string runtime, string version)
    {
        Log("préparation de la version " + version);
        ProcessStartInfo info = new ProcessStartInfo(node, "\"" + Path.Combine(root, "unpack.mjs") + "\" \"" + Path.Combine(root, "app.zip") + "\" \"" + runtime + "\" \"" + version + "\"")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };
        using (Process p = Process.Start(info))
        {
            string stdout = null;
            Thread reader = new Thread(() => { stdout = p.StandardOutput.ReadToEnd(); });
            reader.Start();
            string stderr = p.StandardError.ReadToEnd();
            reader.Join();
            p.WaitForExit();
            if (!string.IsNullOrEmpty(stdout)) Log(stdout.Trim());
            if (p.ExitCode != 0)
            {
                Log(stderr.Trim());
                string[] lines = stderr.Trim().Split('\n');
                return "décompression impossible (" + p.ExitCode + ")" + (lines.Length > 0 ? " : " + lines[lines.Length - 1].Trim() : "");
            }
        }
        return null;
    }

    static Form Splash()
    {
        Form form = new Form
        {
            Text = "Career OS",
            FormBorderStyle = FormBorderStyle.FixedDialog,
            StartPosition = FormStartPosition.CenterScreen,
            ClientSize = new Size(380, 110),
            MaximizeBox = false,
            MinimizeBox = false,
            ControlBox = false,
            ShowInTaskbar = true,
            Font = new Font("Segoe UI", 10f),
        };
        try { form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
        Label label = new Label
        {
            Text = "Préparation de Career OS…\nUne seule fois par version, quelques secondes.",
            AutoSize = false,
            Location = new Point(20, 16),
            Size = new Size(340, 44),
        };
        ProgressBar bar = new ProgressBar
        {
            Style = ProgressBarStyle.Marquee,
            MarqueeAnimationSpeed = 30,
            Location = new Point(20, 70),
            Size = new Size(340, 18),
        };
        form.Controls.Add(label);
        form.Controls.Add(bar);
        return form;
    }

    static void OpenLog(string logPath)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(logPath));
            FileInfo previous = new FileInfo(logPath);
            bool fresh = !previous.Exists || previous.Length > 2 * 1024 * 1024;
            // One writer at a time: a second launch (the app already runs) just shows it and writes no log.
            FileStream stream = new FileStream(logPath, fresh ? FileMode.Create : FileMode.Append, FileAccess.Write, FileShare.Read);
            log = new StreamWriter(stream, new UTF8Encoding(false)) { AutoFlush = true };
            log.WriteLine("--- " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " ---");
        }
        catch (Exception)
        {
            // Another launch is writing the log, or the folder is unavailable: run without a log.
        }
    }

    static void Log(string line)
    {
        lock (Gate)
        {
            Tail.Enqueue(line);
            while (Tail.Count > 12) Tail.Dequeue();
            if (log != null)
            {
                try { log.WriteLine(line); } catch (Exception) { }
            }
        }
    }

    static void Fail(string message)
    {
        Log(message);
        if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CAREER_OS_NO_DIALOG"))) return; // automated tests
        MessageBox.Show(message, "Career OS", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
}
