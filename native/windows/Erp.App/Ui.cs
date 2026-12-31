using Erp.Core;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Windows.System;
using Windows.UI;
using static Erp.Core.Texts;

namespace Erp.App;

/// <summary>A screen that shows data which can change while it is open.</summary>
interface IScreen
{
    FrameworkElement View { get; }
    void Refresh();
}

/// <summary>Short ways to build controls, and dialogs.</summary>
static class Ui
{
    public static readonly Brush Good = new SolidColorBrush(Color.FromArgb(255, 22, 163, 74));
    public static readonly Brush Warning = new SolidColorBrush(Color.FromArgb(255, 217, 119, 6));
    public static readonly Brush Bad = new SolidColorBrush(Color.FromArgb(255, 220, 60, 60));

    public static TextBlock Text(string text, string style = "Body", bool faint = false) => new()
    {
        Text = text,
        Style = (Style)Application.Current.Resources[style + "TextBlockStyle"],
        Opacity = faint ? 0.65 : 1,
        TextWrapping = TextWrapping.Wrap,
    };

    /// <summary>Stands next to buttons that are off while there is no connection.</summary>
    public static TextBlock Offline()
    {
        var text = Text(Tr("Needs a connection."));
        text.Foreground = Warning;
        return text;
    }

    public static TextBlock Bold(string text) => new() { Text = text, FontWeight = FontWeights.SemiBold, TextTrimming = TextTrimming.CharacterEllipsis };

    public static StackPanel Column(double spacing, params UIElement[] children) => Panel(Orientation.Vertical, spacing, children);

    public static StackPanel Row(double spacing, params UIElement[] children) => Panel(Orientation.Horizontal, spacing, children);

    static StackPanel Panel(Orientation orientation, double spacing, UIElement[] children)
    {
        var panel = new StackPanel { Orientation = orientation, Spacing = spacing };
        foreach (var child in children)
        {
            // In line with the buttons beside it
            if (orientation == Orientation.Horizontal && child is TextBlock text) text.VerticalAlignment = VerticalAlignment.Center;
            panel.Children.Add(child);
        }
        return panel;
    }

    /// <summary>A grid with one row. Widths are "auto", "*" or pixels.</summary>
    public static Grid Columns(string widths, params FrameworkElement[] children) => Lines(widths, true, children);

    public static Grid Rows(string heights, params FrameworkElement[] children) => Lines(heights, false, children);

    static Grid Lines(string sizes, bool columns, FrameworkElement[] children)
    {
        var grid = new Grid { ColumnSpacing = columns ? 8 : 0, RowSpacing = columns ? 0 : 8 };
        foreach (var size in sizes.Split(' '))
        {
            var length = size switch { "auto" => GridLength.Auto, "*" => new GridLength(1, GridUnitType.Star), "2*" => new GridLength(2, GridUnitType.Star), "3*" => new GridLength(3, GridUnitType.Star), _ => new GridLength(double.Parse(size)) };
            if (columns) grid.ColumnDefinitions.Add(new() { Width = length });
            else grid.RowDefinitions.Add(new() { Height = length });
        }
        for (var i = 0; i < children.Length; i++)
        {
            if (columns)
            {
                Grid.SetColumn(children[i], i);
                children[i].VerticalAlignment = VerticalAlignment.Center;
            }
            else Grid.SetRow(children[i], i);
            grid.Children.Add(children[i]);
        }
        return grid;
    }

    public static Button Button(string text, Action click, bool accent = false)
    {
        var button = new Button { Content = text, HorizontalAlignment = HorizontalAlignment.Stretch };
        if (accent) button.Style = (Style)Application.Current.Resources["AccentButtonStyle"];
        button.Click += (_, _) => click();
        return button;
    }

    public static Button Button(string text, Func<Task> click, bool accent = false) => Button(text, () => Run(click), accent);

    public static Button IconButton(Symbol symbol, string name, Action click)
    {
        var button = Button("", click);
        button.Content = new SymbolIcon(symbol);
        ToolTipService.SetToolTip(button, name);
        Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(button, name);
        return button;
    }

    /// <summary>Runs the work once, a moment after the last call: for searches that ask the server.</summary>
    public static Action Later(Action run)
    {
        var timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(400) };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            run();
        };
        return () =>
        {
            timer.Stop();
            timer.Start();
        };
    }

    /// <summary>A button with several things to start.</summary>
    public static Button Menu(string text, params (string Text, Func<Task> Work)[] choices)
    {
        var menu = new MenuFlyout();
        foreach (var (name, work) in choices)
        {
            var item = new MenuFlyoutItem { Text = name };
            item.Click += (_, _) => Run(work);
            menu.Items.Add(item);
        }
        return new DropDownButton { Content = text, Flyout = menu };
    }

    public static void Shortcut(UIElement owner, VirtualKey key, VirtualKeyModifiers modifiers, Action run)
    {
        var shortcut = new KeyboardAccelerator { Key = key, Modifiers = modifiers };
        shortcut.Invoked += (_, e) =>
        {
            e.Handled = true;
            if (!IsDialogOpen) run();
        };
        owner.KeyboardAcceleratorPlacementMode = KeyboardAcceleratorPlacementMode.Hidden;
        owner.KeyboardAccelerators.Add(shortcut);
    }

    /// <summary>What to show for an error; an unexpected one is logged.</summary>
    public static string Reason(Exception e)
    {
        if (e is UnreachableException or RefusedException or FormException) return e.Message;
        Program.Log(e);
        return Tr("Something went wrong. Please try again.");
    }

    /// <summary>Runs work started by the user and shows why it failed.</summary>
    public static async void Run(Func<Task> work)
    {
        try { await work(); }
        catch (Exception e) { await Say(Reason(e)); }
    }

    public static bool IsControlDown => Microsoft.UI.Input.InputKeyboardSource.GetKeyStateForCurrentThread(VirtualKey.Control).HasFlag(Windows.UI.Core.CoreVirtualKeyStates.Down);

    public static bool IsDialogOpen { get; private set; }

    /// <summary>Updates the open dialog when the connection changes.</summary>
    public static Action? RefreshDialog { get; set; }

    /// <summary>Where dialogs appear; follows its theme.</summary>
    public static FrameworkElement Root { get; set; } = null!;

    static ContentDialog? shown;
    static Action? next;

    /// <summary>For a dialog that leads to another one: closes it first.</summary>
    public static void Leave(Action then)
    {
        next = then;
        shown?.Hide();
    }

    /// <summary>Windows allows one dialog at a time; a second one is not shown.</summary>
    public static async Task<ContentDialogResult> Show(ContentDialog dialog)
    {
        if (IsDialogOpen) return ContentDialogResult.None;
        IsDialogOpen = true;
        try
        {
            dialog.XamlRoot = Root.XamlRoot;
            dialog.RequestedTheme = Root.RequestedTheme;
            shown = dialog;
            return await dialog.ShowAsync();
        }
        finally
        {
            IsDialogOpen = false;
            RefreshDialog = null;
            var then = next;
            (shown, next) = (null, null);
            then?.Invoke();
        }
    }

    public static Task Say(string message) => Show(new ContentDialog { Content = Text(message), CloseButtonText = Tr("OK") });

    public static async Task<bool> Confirm(string title, string message, string yes, string? no = null) => await Show(new ContentDialog
    {
        Title = title,
        Content = message == "" ? null : Text(message),
        PrimaryButtonText = yes,
        CloseButtonText = no ?? Tr("Cancel"),
        DefaultButton = ContentDialogButton.Close,
    }) == ContentDialogResult.Primary;
}
