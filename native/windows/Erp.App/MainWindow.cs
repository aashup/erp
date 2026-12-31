using Erp.Core;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.System;
using static Erp.Core.Texts;

namespace Erp.App;

/// <summary>The one window: the sign-in page, or the sidebar with the open screen.</summary>
sealed partial class MainWindow : Window
{
    readonly ErpSession erp;
    readonly Grid root = new();
    readonly Microsoft.UI.Dispatching.DispatcherQueueTimer tick;
    string? shown;
    string screen = "pos";
    Action refresh = () => { };
    bool refreshing;

    public MainWindow(ErpSession erp)
    {
        this.erp = erp;
        Title = Program.Name;
        SystemBackdrop = new MicaBackdrop();
        Content = root;
        Ui.Root = root;
        AppWindow.SetIcon(Path.Combine(AppContext.BaseDirectory, "icon.ico"));
        if (AppWindow.Presenter is OverlappedPresenter presenter)
        {
            presenter.PreferredMinimumWidth = 960;
            presenter.PreferredMinimumHeight = 640;
            presenter.Maximize();
        }

        Theme.Apply(erp, root, AppWindow);
        erp.Changed += QueueRefresh;
        Refresh();

        tick = DispatcherQueue.CreateTimer();
        tick.Interval = TimeSpan.FromSeconds(15);
        tick.Tick += (_, _) => _ = erp.Tick();
        tick.Start();
        _ = erp.SyncQuietly();
    }

    /// <summary>Changes come from any thread and often several at once.</summary>
    void QueueRefresh()
    {
        if (refreshing) return;
        refreshing = true;
        DispatcherQueue.TryEnqueue(() =>
        {
            refreshing = false;
            Refresh();
        });
    }

    void Refresh()
    {
        // Another user or language needs new controls; otherwise the open ones are updated, which keeps the focus
        var wanted = $"{erp.User?.Id} {IsHindi}";
        if (shown != wanted)
        {
            shown = wanted;
            root.Children.Clear();
            if (erp.User == null)
            {
                screen = "pos";
                var page = new SignInPage(erp, ApplyTheme);
                refresh = page.Refresh;
                root.Children.Add(page.View);
            }
            else root.Children.Add(Shell());
        }
        refresh();
        Ui.RefreshDialog?.Invoke();
    }

    void ApplyTheme() => Theme.Apply(erp, root, AppWindow);

    NavigationView Shell()
    {
        var badge = new InfoBadge();
        var items = new Dictionary<string, NavigationViewItem>();
        var connection = Ui.Bold("");
        var synced = Ui.Text("", "Caption", faint: true);
        var sync = Ui.Button(Tr("Sync now"), erp.Sync);
        var navigation = new NavigationView
        {
            PaneDisplayMode = NavigationViewPaneDisplayMode.Left,
            IsPaneToggleButtonVisible = false,
            IsBackButtonVisible = NavigationViewBackButtonVisible.Collapsed,
            IsSettingsVisible = false,
            OpenPaneLength = 230,
            PaneTitle = erp.User?.Company?.Name ?? Program.Name,
            PaneFooter = new Border { Padding = new(16, 8, 16, 16), Child = Ui.Column(6, connection, synced, sync) },
        };
        // Symbol has no payment card, bank or page in outline; the numbers are theirs in the font of the icons
        void Head(string text) => navigation.MenuItems.Add(new NavigationViewItemHeader { Content = text });
        void Add(string id, string text, Symbol symbol) => navigation.MenuItems.Add(items[id] = Item(id, text, symbol));
        Head(Tr("Sales"));
        Add("pos", Tr("POS"), Symbol.Shop);
        Add("bills", Tr("Bills"), Symbol.Document);
        if (erp.Has("purchase.view"))
        {
            Head(Tr("Purchase"));
            Add("purchases", Tr("Purchase Invoices"), Symbol.Import);
            Add("orders", Tr("Purchase Orders"), Symbol.Paste);
        }
        if (erp.Has("inventory.view"))
        {
            Head(Tr("Inventory"));
            Add("items", Tr("Items"), Symbol.AllApps);
            Add("stock", Tr("Stock"), Symbol.Library);
            Add("batches", Tr("Batches"), Symbol.Tag);
            if (erp.Has("inventory.create")) Add("entry", Tr("Stock Entry"), Symbol.Edit);
            Add("movements", Tr("Movements"), Symbol.Switch);
            Add("godowns", Tr("Godowns"), Symbol.Home);
            Add("categories", Tr("Categories"), Symbol.Folder);
        }
        if (erp.Has("accounting.view") || erp.Has("audit.view")) Head(Tr("Accounting"));
        if (erp.Has("accounting.view"))
        {
            Add("vouchers", Tr("Vouchers"), (Symbol)0xE7C3);
            Add("payments", Tr("Payments"), Symbol.Calculator);
            Add("ledgers", Tr("Ledgers"), Symbol.Bookmarks);
            Add("chart", Tr("Chart of Accounts"), Symbol.ShowResults);
        }
        if (erp.Has("audit.view")) Add("audit", Tr("Audit Trail"), Symbol.View);
        if (erp.Has("accounting.view"))
        {
            Head(Tr("Reports"));
            Add("statement", Tr("Ledger Statement"), Symbol.List);
            Add("cashbook", Tr("Cash Book"), (Symbol)0xE8C7);
            Add("bankbook", Tr("Bank Book"), (Symbol)0xE825);
            Add("daybook", Tr("Day Book"), Symbol.CalendarDay);
            Add("trial", Tr("Trial Balance"), Symbol.AlignCenter);
            Add("profit", Tr("Profit & Loss"), Symbol.Sort);
            Add("balance", Tr("Balance Sheet"), Symbol.TwoPage);
        }
        if (erp.Has("payroll.view"))
        {
            Head(Tr("Payroll"));
            Add("employees", Tr("Employees"), Symbol.People);
            Add("payroll", Tr("Payroll Runs"), Symbol.Calendar);
            Add("departments", Tr("Departments"), Symbol.Contact2);
            Add("components", Tr("Salary Components"), Symbol.List);
        }
        items["waiting"] = Item("waiting", Tr("Waiting"), Symbol.Clock);
        items["waiting"].InfoBadge = badge;
        items["settings"] = Item("settings", Tr("Settings"), Symbol.Setting);
        navigation.FooterMenuItems.Add(items["waiting"]);
        navigation.FooterMenuItems.Add(items["settings"]);

        // After a session that ended in the middle of a form
        if (screen == "pos" && erp.Form is { } form) screen = form.IsOrder ? "orders" : "purchases";
        if (!items.ContainsKey(screen)) screen = "pos";

        IScreen open = null!;
        void Go(string id, object? about = null)
        {
            screen = id;
            open = Open(id, about, (next, chosen) =>
            {
                Go(next, chosen);
                navigation.SelectedItem = items[next];
                open.Refresh();
            });
            items[id].StartBringIntoView();
            open.View.Margin = new(16);
            navigation.Content = open.View;
        }
        Go(screen);
        navigation.SelectedItem = items[screen];
        navigation.SelectionChanged += (_, e) =>
        {
            if (e.SelectedItem is not NavigationViewItem { Tag: string id } || id == screen) return;
            Go(id);
            open.Refresh();
        };
        refresh = () =>
        {
            connection.Text = erp.IsSyncing ? Tr("Syncing…") : erp.IsOnline ? Tr("Online") : Tr("Offline");
            connection.Foreground = erp.IsOnline ? Ui.Good : Ui.Warning;
            synced.Text = erp.LastSync is { } at ? Tr("Last sync {time}", ("time", Format.Minute(at)))
                : erp.IsSyncing ? Tr("Downloading your data…") : Tr("Never synced");
            sync.IsEnabled = !erp.IsSyncing;
            var waiting = erp.Waiting().Count;
            badge.Value = waiting;
            badge.Visibility = waiting > 0 ? Visibility.Visible : Visibility.Collapsed;
            open.Refresh();
        };
        Ui.Shortcut(navigation, VirtualKey.P, VirtualKeyModifiers.Control, () =>
        {
            if (erp.LastBill is { } bill) Ui.Run(() => ReceiptDialog.Show(erp, bill));
        });
        return navigation;
    }

    static NavigationViewItem Item(string id, string text, Symbol symbol) => new() { Tag = id, Content = text, Icon = new SymbolIcon(symbol) };

    /// <param name="about">The item or ledger that the screen is opened for.</param>
    /// <param name="go">Goes to another screen, for an item or ledger.</param>
    IScreen Open(string id, object? about, Action<string, object> go) => id switch
    {
        "bills" => SalesPages.Bills(erp),
        "purchases" => new PurchasePage(erp, false),
        "orders" => new PurchasePage(erp, true),
        "items" => InventoryPages.Items(erp, item => go("movements", item)),
        "stock" => InventoryPages.Stock(erp),
        "batches" => InventoryPages.Batches(erp),
        "entry" => new StockEntryPage(erp),
        "movements" => new MovementsPage(erp, about as Item),
        "godowns" => InventoryPages.Godowns(erp),
        "categories" => InventoryPages.Categories(erp),
        "vouchers" => AccountingPages.Vouchers(erp),
        "payments" => AccountingPages.Payments(erp),
        "ledgers" => AccountingPages.Ledgers(erp, ledger => go("statement", ledger)),
        "chart" => AccountingPages.Chart(erp, ledger => go("statement", ledger)),
        "audit" => AccountingPages.Audit(erp),
        "statement" or "cashbook" or "bankbook" => ReportPages.Book(erp, id, about as Ledger),
        "daybook" => ReportPages.DayBook(erp),
        "trial" => ReportPages.TrialBalance(erp, ledger => go("statement", ledger)),
        "profit" => ReportPages.ProfitAndLoss(erp, ledger => go("statement", ledger)),
        "balance" => ReportPages.BalanceSheet(erp, ledger => go("statement", ledger)),
        "employees" => PayrollPages.Employees(erp),
        "payroll" => new PayrollRunsPage(erp),
        "departments" => PayrollPages.Departments(erp),
        "components" => PayrollPages.Components(erp),
        "waiting" => SalesPages.Waiting(erp),
        "settings" => new SettingsPage(erp, ApplyTheme),
        _ => new PosPage(erp),
    };
}
