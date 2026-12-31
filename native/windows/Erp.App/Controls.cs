using Erp.Core;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Markup;
using Microsoft.UI.Xaml.Media;
using Windows.System;
using static Erp.Core.Texts;

namespace Erp.App;

/// <param name="Width">"auto" does not work here: every row is measured on its own.</param>
/// <param name="Indent">Moves the text to the right, all its lines alike.</param>
record Column<T>(string Name, string Width, Func<T, string> Text, bool Right = false, Func<T, Brush?>? Colour = null, Func<T, double>? Indent = null);

/// <summary>A list with columns. Only the visible rows exist as controls. Scrolls sideways when the window is too small for it;
/// the buttons of the rows then stay at the edge.</summary>
sealed class Table<T> where T : notnull
{
    readonly Column<T>[] columns;
    readonly ItemsRepeater rows;
    readonly TextBlock empty;
    readonly Func<T, bool>? isBold;
    /// <summary>The heading and every row made so far, also those that wait to be used again.</summary>
    readonly List<Grid> lines = [];
    readonly List<StackPanel> buttons = [];
    double[]? widths;
    /// <summary>How far the buttons are moved to stay in sight, 0 or less.</summary>
    double shift;

    public FrameworkElement View { get; }

    /// <param name="open">What a click on a row does.</param>
    /// <param name="actions">Buttons at the end of a row, together at most as wide as <paramref name="actionsWidth"/>.</param>
    /// <param name="isBold">Rows that stand out, such as groups.</param>
    public Table(Column<T>[] columns, string emptyText, Action<T>? open = null, Func<T, UIElement[]>? actions = null, double actionsWidth = 0, Func<T, bool>? isBold = null)
    {
        this.columns = columns;
        this.isBold = isBold;
        empty = Ui.Text(emptyText, faint: true);
        empty.Visibility = Visibility.Collapsed;
        rows = new ItemsRepeater { Layout = new StackLayout(), ItemTemplate = new RowFactory(() => NewRow(open, actionsWidth), (row, data) => Fill(row, (T)data, actions)) };
        var head = Ui.Columns($"* {actionsWidth}", Cells(true));
        head.Padding = new(8, 0, 8, 0);
        var all = Ui.Rows("auto auto *", head, empty, new ScrollViewer { Content = rows });
        var sideways = new ScrollViewer
        {
            Content = all,
            HorizontalScrollMode = ScrollMode.Auto,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
            VerticalScrollMode = ScrollMode.Disabled,
            VerticalScrollBarVisibility = ScrollBarVisibility.Disabled,
        };
        // Padding of a row, the gaps between its cells, and its buttons
        var rest = 16 + 8 * columns.Length + actionsWidth;
        sideways.SizeChanged += (_, e) =>
        {
            widths = ColumnFit.Widths([.. columns.Select(c => c.Width)], e.NewSize.Width - rest);
            all.Width = Math.Max(e.NewSize.Width, widths.Sum() + rest);
            lines.ForEach(Fit);
            Shift();
        };
        sideways.ViewChanged += (_, _) => Shift();
        void Shift()
        {
            shift = Math.Min(0, sideways.HorizontalOffset + sideways.ActualWidth - all.Width);
            foreach (var panel in buttons) ((TranslateTransform)panel.RenderTransform).X = shift;
        }
        View = sideways;
    }

    void Fit(Grid line)
    {
        if (widths == null) return;
        for (var i = 0; i < widths.Length; i++) line.ColumnDefinitions[i].Width = new(widths[i]);
    }

    public void Show(IEnumerable<T> data)
    {
        var list = data.Cast<object>().ToList();
        rows.ItemsSource = list;
        empty.Visibility = list.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
    }

    /// <summary>For when nothing is known, which is not the same as having no rows.</summary>
    public void Clear()
    {
        rows.ItemsSource = null;
        empty.Visibility = Visibility.Collapsed;
    }

    Grid Cells(bool head)
    {
        var line = Ui.Columns(string.Join(" ", columns.Select(c => c.Width)), [.. columns.Select(c =>
        {
            var cell = Ui.Text(head ? c.Name : "", head ? "Caption" : "Body", head);
            cell.TextAlignment = c.Right ? TextAlignment.Right : TextAlignment.Left;
            cell.TextTrimming = TextTrimming.CharacterEllipsis;
            cell.MaxLines = 2;
            return cell;
        })]);
        lines.Add(line);
        Fit(line);
        return line;
    }

    Grid NewRow(Action<T>? open, double actionsWidth)
    {
        var button = new Button
        {
            Content = Cells(false),
            HorizontalAlignment = HorizontalAlignment.Stretch,
            HorizontalContentAlignment = HorizontalAlignment.Stretch,
            Background = new SolidColorBrush(Microsoft.UI.Colors.Transparent),
            BorderThickness = new(0),
            Padding = new(8, 6, 8, 6),
            IsHitTestVisible = open != null,
            IsTabStop = open != null,
        };
        button.Click += (_, _) => open?.Invoke((T)button.Tag);
        if (actionsWidth == 0) return Ui.Columns("* 0", button);
        // As opaque as the page, because the columns scroll under it; read as XAML so that the colour follows the theme
        var panel = (StackPanel)XamlReader.Load("""<StackPanel xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Orientation="Horizontal" Spacing="4" Background="{ThemeResource SolidBackgroundFillColorTertiaryBrush}" />""");
        panel.RenderTransform = new TranslateTransform { X = shift };
        buttons.Add(panel);
        var row = Ui.Columns($"* {actionsWidth}", button, panel);
        panel.VerticalAlignment = VerticalAlignment.Stretch;
        return row;
    }

    void Fill(Grid row, T data, Func<T, UIElement[]>? actions)
    {
        var button = (Button)row.Children[0];
        button.Tag = data;
        var cells = ((Grid)button.Content).Children;
        for (var i = 0; i < columns.Length; i++)
        {
            var cell = (TextBlock)cells[i];
            cell.Text = columns[i].Text(data);
            if (columns[i].Indent is { } indent) cell.Margin = new(indent(data), 0, 0, 0);
            if (columns[i].Colour?.Invoke(data) is { } colour) cell.Foreground = colour;
            else cell.ClearValue(TextBlock.ForegroundProperty);
            if (isBold != null) cell.FontWeight = isBold(data) ? FontWeights.SemiBold : FontWeights.Normal;
        }
        AutomationProperties.SetName(button, columns[0].Text(data));
        if (actions == null || row.Children.Count < 2) return;
        var panel = (StackPanel)row.Children[1];
        panel.Children.Clear();
        foreach (var action in actions(data)) panel.Children.Add(action);
    }
}

/// <summary>Makes rows, and uses those that scrolled away again.</summary>
sealed partial class RowFactory(Func<Grid> create, Action<Grid, object> fill) : IElementFactory
{
    readonly Stack<Grid> free = [];

    public UIElement GetElement(ElementFactoryGetArgs args)
    {
        var row = free.Count > 0 ? free.Pop() : create();
        fill(row, args.Data);
        return row;
    }

    public void RecycleElement(ElementFactoryRecycleArgs args) => free.Push((Grid)args.Element);
}

/// <summary>A button that opens a searchable list.</summary>
sealed class Picker<T> where T : class
{
    readonly Button button = new() { HorizontalAlignment = HorizontalAlignment.Stretch, HorizontalContentAlignment = HorizontalAlignment.Left };
    readonly Flyout flyout = new();
    readonly Func<T, (string Name, string Details)> text;
    readonly string none;

    public FrameworkElement View => button;

    /// <param name="none">Shown while nothing is chosen.</param>
    /// <param name="clearable">Offers <paramref name="none"/> as a choice.</param>
    public Picker(string placeholder, string emptyText, string none, bool clearable, Func<string, IEnumerable<T>> find, Func<T, (string, string)> text, Action<T?> chosen, FrameworkElement? extra = null)
    {
        (this.text, this.none) = (text, none);
        var search = new TextBox { PlaceholderText = placeholder };
        var results = new ListView { SelectionMode = ListViewSelectionMode.None, IsItemClickEnabled = true, Height = 260 };
        var empty = Ui.Text(emptyText, faint: true);
        void ShowResults()
        {
            results.Items.Clear();
            if (clearable && search.Text.Trim() == "") results.Items.Add(new TextBlock { Text = none });
            foreach (var found in find(search.Text).Take(60))
            {
                var (name, details) = this.text(found);
                var row = Ui.Column(0, Ui.Bold(name), Ui.Text(details, "Caption", faint: true));
                row.Tag = found;
                results.Items.Add(row);
            }
            empty.Visibility = results.Items.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
        }
        void Choose(FrameworkElement row)
        {
            flyout.Hide();
            Show((T?)row.Tag);
            chosen((T?)row.Tag);
        }
        search.TextChanged += (_, _) => ShowResults();
        search.KeyDown += (_, e) =>
        {
            if (e.Key != VirtualKey.Enter || search.Text.Trim() == "" || results.Items.Count == 0) return;
            e.Handled = true;
            Choose((FrameworkElement)results.Items[0]);
        };
        results.ItemClick += (_, e) => Choose((FrameworkElement)e.ClickedItem);

        var content = Ui.Column(8, search, empty, results);
        content.Width = 340;
        if (extra != null) content.Children.Add(extra);
        flyout.Content = content;
        flyout.Opening += (_, _) =>
        {
            search.Text = "";
            ShowResults();
        };
        button.Flyout = flyout;
        Show(null);
    }

    public void Show(T? value) => button.Content = Ui.Bold(value == null ? none : text(value).Name);

    public void Close() => flyout.Hide();
}

/// <summary>Fields of forms: each shows a value and hands back every change.</summary>
static class Field
{
    public static TextBox Text(string name, string value, Action<string> changed)
    {
        var box = new TextBox { Header = name, Text = value };
        box.TextChanged += (_, _) => changed(box.Text);
        return box;
    }

    public static ComboBox Choice<T>(string? name, IEnumerable<(T Value, string Text)> choices, T value, Action<T> changed)
    {
        var all = choices.ToList();
        var box = new ComboBox
        {
            Header = name,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            ItemsSource = all.Select(c => c.Text).ToList(),
            SelectedIndex = all.FindIndex(c => EqualityComparer<T>.Default.Equals(c.Value, value)),
        };
        box.SelectionChanged += (_, _) => { if (box.SelectedIndex >= 0) changed(all[box.SelectedIndex].Value); };
        return box;
    }

    public static CheckBox Check(string name, bool value, Action<bool> changed)
    {
        var box = new CheckBox { Content = name, IsChecked = value, MinWidth = 0 };
        box.Click += (_, _) => changed(box.IsChecked == true);
        return box;
    }

    /// <summary>A day without a time or time zone. Clicking the chosen day again empties it.</summary>
    public static CalendarDatePicker Day(string name, DateOnly? value, Action<DateOnly?> changed)
    {
        var box = new CalendarDatePicker
        {
            Header = name,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            DateFormat = "{day.integer(2)}/{month.integer(2)}/{year.full}",
            PlaceholderText = "",
            // Noon, so that a change of the clock cannot move it to another day
            Date = value is { } day ? new DateTimeOffset(day.ToDateTime(new TimeOnly(12, 0))) : null,
        };
        box.DateChanged += (_, e) => changed(e.NewDate is { } chosen ? DateOnly.FromDateTime(chosen.LocalDateTime) : null);
        return box;
    }

    public static ComboBox Godown(string name, Catalogue catalogue, Godown? value, Action<Godown> changed) =>
        Choice(name, catalogue.Godowns.Where(g => g.IsActive || g.Id == value?.Id).Select(g => (g.Id, g.Name)), value?.Id ?? "", id => changed(catalogue.FindGodown(id)!));
}

/// <summary>A form in a dialog. It stays open, with the reason, when saving fails.</summary>
sealed class FormDialog
{
    readonly ErpSession erp;
    readonly ContentDialog dialog;
    readonly InfoBar error = new() { Severity = InfoBarSeverity.Error, IsClosable = false };
    readonly TextBlock offline = Ui.Offline();
    readonly ScrollViewer body;
    readonly bool online;
    bool saving, saved;

    /// <param name="online">True when saving needs a connection.</param>
    /// <param name="canSave">False shows the form without letting it change.</param>
    public FormDialog(ErpSession erp, string title, StackPanel fields, Func<Task> save, bool online, string? button = null, double width = 440, bool canSave = true)
    {
        (this.erp, this.online) = (erp, online && canSave);
        fields.Width = width;
        body = new ScrollViewer { Content = new ContentControl { Content = fields, IsEnabled = canSave }, Padding = new(0, 0, 16, 0) };
        dialog = new ContentDialog
        {
            Title = title,
            Content = Ui.Rows("* auto auto", body, error, offline),
            PrimaryButtonText = canSave ? button ?? Tr("Save") : "",
            CloseButtonText = canSave ? Tr("Cancel") : Tr("Close"),
            DefaultButton = canSave ? ContentDialogButton.Primary : ContentDialogButton.Close,
        };
        dialog.Resources["ContentDialogMaxWidth"] = 1100d;
        // Closing now would hide whether it was saved
        dialog.Closing += (_, e) => e.Cancel = saving;
        dialog.PrimaryButtonClick += async (_, click) =>
        {
            var wait = click.GetDeferral();
            saving = true;
            error.IsOpen = false;
            Refresh();
            try
            {
                await save();
                saved = true;
            }
            catch (Exception e)
            {
                // After a 401 the sign-in page is shown
                click.Cancel = erp.User != null;
                error.Message = Ui.Reason(e);
                error.IsOpen = true;
            }
            finally
            {
                saving = false;
                Refresh();
                wait.Complete();
            }
        };
    }

    void Refresh()
    {
        body.IsEnabled = !saving;
        dialog.IsPrimaryButtonEnabled = !saving && (!online || erp.IsOnline);
        offline.Visibility = online && !erp.IsOnline ? Visibility.Visible : Visibility.Collapsed;
    }

    /// <summary>True when it was saved.</summary>
    public async Task<bool> Show()
    {
        Refresh();
        Ui.RefreshDialog = Refresh;
        await Ui.Show(dialog);
        return saved;
    }
}

/// <summary>Shows one document. Its actions need a connection and run after the dialog is closed.</summary>
static class DetailsDialog
{
    public static async Task Show(ErpSession erp, string title, UIElement[] content, (string Text, Func<Task> Work)? first = null, (string Text, Func<Task> Work)? second = null)
    {
        var offline = Ui.Offline();
        var body = Ui.Column(12, [.. content, offline]);
        body.Width = 900;
        var dialog = new ContentDialog
        {
            Title = title,
            Content = new ScrollViewer { Content = body },
            PrimaryButtonText = first?.Text ?? "",
            SecondaryButtonText = second?.Text ?? "",
            CloseButtonText = Tr("Close"),
            DefaultButton = ContentDialogButton.Close,
        };
        dialog.Resources["ContentDialogMaxWidth"] = 1100d;
        void Refresh()
        {
            dialog.IsPrimaryButtonEnabled = dialog.IsSecondaryButtonEnabled = erp.IsOnline;
            offline.Visibility = first != null && !erp.IsOnline ? Visibility.Visible : Visibility.Collapsed;
        }
        Refresh();
        Ui.RefreshDialog = Refresh;
        var chosen = await Ui.Show(dialog) switch { ContentDialogResult.Primary => first, ContentDialogResult.Secondary => second, _ => null };
        if (chosen is { } action) await action.Work();
    }
}

/// <summary>A title, a button, filters and a list.</summary>
sealed class ListPage : IScreen
{
    readonly Action show;

    public FrameworkElement View { get; }

    /// <param name="filters">The first one is the widest; F2 goes to the search box.</param>
    /// <param name="search">What typing in the search box does, if not the same as <paramref name="show"/>.</param>
    public ListPage(string title, Button? add, FrameworkElement[] filters, FrameworkElement list, Action show, Action? search = null)
    {
        this.show = show;
        var head = Ui.Columns("* auto", Ui.Text(title, "Title"));
        if (add != null)
        {
            Grid.SetColumn(add, 1);
            head.Children.Add(add);
        }
        View = Ui.Rows("auto auto *", head, Ui.Columns(string.Join(" ", filters.Select((_, i) => i == 0 ? "*" : "auto").DefaultIfEmpty("*")), filters), list);
        if (filters.OfType<TextBox>().FirstOrDefault() is not { } box) return;
        box.TextChanged += (_, _) => (search ?? show)();
        void Focus() => box.Focus(FocusState.Programmatic);
        Ui.Shortcut(View, VirtualKey.F2, VirtualKeyModifiers.None, Focus);
        Ui.Shortcut(View, VirtualKey.F, VirtualKeyModifiers.Control, Focus);
    }

    public void Refresh() => show();
}
