using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Erp.Core;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Markup;
using Microsoft.UI.Xaml.XamlTypeInfo;

namespace Erp.App;

static partial class Program
{
    public const string Name = "ERP X";
    static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "com.erp.native");

    [STAThread]
    static void Main()
    {
        using var single = new Mutex(true, "com.erp.native", out var first);
        if (!first)
        {
            SetForegroundWindow(FindWindow(null, Name));
            return;
        }
        Directory.CreateDirectory(Folder);
        WinRT.ComWrappersSupport.InitializeComWrappers();
        Application.Start(start =>
        {
            SynchronizationContext.SetSynchronizationContext(new DispatcherQueueSynchronizationContext(DispatcherQueue.GetForCurrentThread()));
            _ = new ErpApp();
        });
    }

    public static ErpSession OpenSession() =>
        new(new Store(Path.Combine(Folder, "erp.db")), new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(10) }, Protect, Unprotect);

    public static void Log(Exception error) => File.AppendAllText(Path.Combine(Folder, "errors.log"), $"{DateTime.Now:s} {error}\n");

    // Only this Windows user can read the token back
    static string Protect(string token) => Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(token), null, DataProtectionScope.CurrentUser));

    static string? Unprotect(string saved)
    {
        try { return Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(saved), null, DataProtectionScope.CurrentUser)); }
        catch (CryptographicException) { return null; }
    }

    [LibraryImport("user32.dll", EntryPoint = "FindWindowW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial nint FindWindow(string? className, string title);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetForegroundWindow(nint window);
}

/// <summary>Without XAML files nothing generates the control type information, so it is passed on here.</summary>
sealed partial class ErpApp : Application, IXamlMetadataProvider
{
    readonly XamlControlsXamlMetaDataProvider controls = new();
    MainWindow? window;

    public ErpApp() => UnhandledException += (_, e) => Program.Log(e.Exception);

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        XamlControlsXamlMetaDataProvider.Initialize();
        Resources.MergedDictionaries.Add(new XamlControlsResources());
        window = new MainWindow(Program.OpenSession());
        window.Activate();
    }

    public IXamlType GetXamlType(Type type) => controls.GetXamlType(type);

    public IXamlType GetXamlType(string fullName) => controls.GetXamlType(fullName);

    public XmlnsDefinition[] GetXmlnsDefinitions() => controls.GetXmlnsDefinitions();
}
