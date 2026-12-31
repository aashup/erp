using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

/// <summary>Asks the server when a page opens, a filter changes, the connection returns or a sync ends. The old rows stay meanwhile.</summary>
/// <param name="ask">Null when there is nothing to ask yet.</param>
/// <param name="show">Gets null when there is nothing to show for the present filters.</param>
sealed class Loader<T>(ErpSession erp, Func<Task<Answer<T>>?> ask, Action<T?> show) where T : class
{
    readonly InfoBar error = new() { Severity = InfoBarSeverity.Error, IsClosable = false };
    readonly TextBlock saved = new() { Foreground = Ui.Warning, Visibility = Visibility.Collapsed };
    (bool, DateTimeOffset?)? seen;
    int question;
    bool changed = true;
    StackPanel? view;

    /// <summary>Tells that the answer is an old one, or why there is none.</summary>
    public FrameworkElement View => view ??= Ui.Column(4, saved, error);

    public void Refresh()
    {
        var now = (erp.IsOnline, erp.LastSync);
        if (seen == now) return;
        seen = now;
        Load();
    }

    /// <summary>For after a change of the filters.</summary>
    public void Ask()
    {
        changed = true;
        Load();
    }

    async void Load()
    {
        // Only the answer to the last question counts
        var mine = ++question;
        try
        {
            var answer = ask() is { } task ? await task : null;
            if (mine != question) return;
            changed = false;
            error.IsOpen = false;
            saved.Visibility = answer?.SavedAt == null ? Visibility.Collapsed : Visibility.Visible;
            saved.Text = answer?.SavedAt is { } at ? Tr("Offline: saved {time}", ("time", Format.Minute(at))) : "";
            show(answer?.Value);
        }
        catch (Exception e)
        {
            if (mine != question || erp.User == null) return;
            // Rows of other filters would be wrong here
            if (changed)
            {
                saved.Visibility = Visibility.Collapsed;
                show(null);
            }
            error.Message = Ui.Reason(e);
            error.IsOpen = true;
        }
    }
}

sealed class Pager
{
    readonly Button previous, next;
    readonly TextBlock position = Ui.Text("");
    int last = 1;

    public int Page { get; private set; } = 1;
    public FrameworkElement View { get; }

    public Pager(Action turned)
    {
        void Turn(int by)
        {
            Page += by;
            Show(null);
            turned();
        }
        previous = Ui.Button(Tr("Previous"), () => Turn(-1));
        next = Ui.Button(Tr("Next"), () => Turn(1));
        View = Ui.Row(12, previous, position, next);
        Show(1);
    }

    /// <summary>For after a change of the filters.</summary>
    public void Reset() => Page = 1;

    /// <param name="pages">Null when it is not known: the last number stays.</param>
    public void Show(int? pages)
    {
        last = Math.Max(pages ?? last, Page);
        previous.IsEnabled = Page > 1;
        next.IsEnabled = Page < last;
        position.Text = Tr("Page {page} of {pages}", ("page", Page), ("pages", last));
    }
}

/// <summary>The one choice of time for all accounting pages: a financial year or two days.</summary>
sealed class PeriodPicker
{
    readonly ErpSession erp;
    readonly Action changed;
    readonly StackPanel panel = Ui.Row(8);
    string shown = "";

    public FrameworkElement View => panel;

    public PeriodPicker(ErpSession erp, Action changed)
    {
        (this.erp, this.changed) = (erp, changed);
        Refresh();
    }

    /// <summary>Years can arrive with a sync.</summary>
    public void Refresh()
    {
        if (erp.Accounts is not { } accounts) return;
        var choice = erp.Period;
        var year = choice.Year(accounts);
        var wanted = $"{choice.ByDates} {year?.Id} {string.Join(",", accounts.Years.Select(y => y.Id + y.Label))}";
        if (shown == wanted) return;
        shown = wanted;
        panel.Children.Clear();
        var years = Field.Choice(null, accounts.Years.Select(y => (y.Id, y.Label)).Append(("", Tr("Choose dates"))), choice.ByDates ? "" : year?.Id ?? "none", id =>
        {
            if (accounts.Years.FirstOrDefault(y => y.Id == id) is { } chosen) choice.Choose(chosen);
            else choice.ChooseDates(accounts);
            // Not while the box that is replaced still reports its change
            panel.DispatcherQueue.TryEnqueue(Refresh);
            changed();
        });
        years.MinWidth = 150;
        AddField(years);
        if (!choice.ByDates) return;
        AddField(Field.Day("", choice.From, d =>
        {
            choice.From = d;
            changed();
        }), Tr("From"));
        AddField(Field.Day("", choice.To, d =>
        {
            choice.To = d;
            changed();
        }), Tr("To"));
    }

    void AddField(Control field, string? name = null)
    {
        field.VerticalAlignment = VerticalAlignment.Center;
        if (name != null)
        {
            var label = Ui.Text(name);
            label.VerticalAlignment = VerticalAlignment.Center;
            panel.Children.Add(label);
            Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(field, name);
            ((CalendarDatePicker)field).Header = null;
        }
        panel.Children.Add(field);
    }
}

/// <summary>Accounts as a tree of rows that open and close.</summary>
sealed class TreeTable
{
    record Row(Node Node, int Depth);

    readonly Table<Row> table;
    readonly HashSet<string> open = [.. Format.AccountTypes];
    List<Node> nodes = [];
    bool allOpen;

    public FrameworkElement View { get; }

    /// <param name="columns">The ones after the name.</param>
    /// <param name="openLedger">What a click on a ledger does.</param>
    public TreeTable(Column<Node>[] columns, string emptyText, Action<Node> openLedger, Func<Node, UIElement[]>? actions = null, double actionsWidth = 0)
    {
        table = new(
        [
            new(Tr("Name"), "*", Name, Indent: Indent),
            .. columns.Select(c => new Column<Row>(c.Name, c.Width, r => c.Text(r.Node), c.Right, c.Colour == null ? null : r => c.Colour(r.Node))),
        ], emptyText, row =>
        {
            if (row.Node.Kind == NodeKind.Ledger) openLedger(row.Node);
            else if (row.Node.Children.Count > 0 && !allOpen)
            {
                if (!open.Remove(row.Node.Id)) open.Add(row.Node.Id);
                ShowRows();
            }
        }, actions == null ? null : r => actions(r.Node), actionsWidth, r => r.Node.Kind is NodeKind.Type or NodeKind.Group);

        var expand = Ui.Button(Tr("Expand all"), () =>
        {
            open.UnionWith(Tree.All(nodes).Select(n => n.Id));
            ShowRows();
        });
        var collapse = Ui.Button(Tr("Collapse all"), () =>
        {
            open.Clear();
            open.UnionWith(Format.AccountTypes);
            ShowRows();
        });
        View = Ui.Rows("auto *", Ui.Row(8, expand, collapse), table.View);
    }

    bool IsOpen(Node node) => allOpen || open.Contains(node.Id);

    /// <summary>A row without an arrow starts where the names of the others do.</summary>
    static double Indent(Row row) => row.Depth * 16 + (row.Node.Children.Count == 0 ? 16 : 0);

    string Name(Row row) => (row.Node.Children.Count == 0 ? "" : IsOpen(row.Node) ? "▾ " : "▸ ") + row.Node.Name;

    /// <param name="allOpen">For a search, whose matches must all be seen.</param>
    public void Show(List<Node> nodes, bool allOpen = false)
    {
        (this.nodes, this.allOpen) = (nodes, allOpen);
        ShowRows();
    }

    public void Clear()
    {
        nodes = [];
        table.Clear();
    }

    void ShowRows() => table.Show(Tree.Rows(nodes, IsOpen).Select(r => new Row(r.Node, r.Depth)));
}
