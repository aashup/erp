using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using static Erp.Core.Texts;

namespace Erp.App;

sealed class SettingsPage : IScreen
{
    readonly ErpSession erp;
    readonly TextBlock paper = Ui.Text("");

    public FrameworkElement View { get; }

    public SettingsPage(ErpSession erp, Action applyTheme)
    {
        this.erp = erp;
        var user = erp.User!;
        var signOut = Ui.Button(Tr("Sign Out"), SignOut);
        signOut.HorizontalAlignment = HorizontalAlignment.Left;
        View = new ScrollViewer
        {
            Content = Ui.Column(20,
                Ui.Text(Tr("Settings"), "Title"),
                Ui.Row(16, LanguageBox(erp), AppearanceBox(erp, applyTheme)),
                Ui.Column(8, Ui.Text(Tr("Accent colour")), Accents(applyTheme)),
                Ui.Column(8, Ui.Text(Tr("Account"), "Subtitle"),
                    Ui.Text($"{user.Name} · {user.Email}"),
                    Ui.Text($"{Tr("Role")}: {user.Role}"),
                    Ui.Text($"{Tr("Company")}: {user.Company?.Name}"),
                    Ui.Text($"{Tr("Server address")}: {erp.Server}"),
                    paper),
                signOut),
        };
    }

    public void Refresh() => paper.Text = $"{Tr("Receipt paper")}: {(erp.IsWidePaper ? Tr("3 inch (80 mm)") : Tr("2 inch (58 mm)"))}";

    public static ComboBox LanguageBox(ErpSession erp)
    {
        var box = new ComboBox { Header = Tr("Language"), HorizontalAlignment = HorizontalAlignment.Stretch, ItemsSource = new[] { "English", "हिन्दी" }, SelectedIndex = IsHindi ? 1 : 0 };
        box.SelectionChanged += (_, _) => erp.SetLanguage(box.SelectedIndex == 1);
        return box;
    }

    public static ComboBox AppearanceBox(ErpSession erp, Action applyTheme)
    {
        string[] ids = ["system", "light", "dark"];
        var box = new ComboBox
        {
            Header = Tr("Appearance"),
            HorizontalAlignment = HorizontalAlignment.Stretch,
            ItemsSource = new[] { Tr("System"), Tr("Light"), Tr("Dark") },
            SelectedIndex = Array.IndexOf(ids, Theme.Appearance(erp)),
        };
        box.SelectionChanged += (_, _) =>
        {
            erp["appearance"] = ids[box.SelectedIndex];
            applyTheme();
        };
        return box;
    }

    StackPanel Accents(Action applyTheme)
    {
        var row = Ui.Row(8);
        foreach (var (id, name, colour) in Theme.Accents)
        {
            var choice = new RadioButton
            {
                GroupName = "accent",
                MinWidth = 0,
                // Puts the middle of the colour beside the middle of the button
                Padding = new(8, 2, 0, 0),
                IsChecked = id == Theme.Accent(erp),
                Content = new Border { Width = 28, Height = 28, CornerRadius = new(14), Background = new SolidColorBrush(Theme.Rgb(colour)) },
            };
            ToolTipService.SetToolTip(choice, Tr(name));
            AutomationProperties.SetName(choice, Tr(name));
            choice.Checked += (_, _) =>
            {
                erp["accent"] = id;
                applyTheme();
            };
            row.Children.Add(choice);
        }
        return row;
    }

    async Task SignOut()
    {
        var waiting = erp.Waiting().Count;
        var message = Tr("Your downloaded data will be removed from this computer.");
        if (waiting > 0) message += "\n\n" + Tr("{count} not sent yet. They stay on this computer and are sent when someone from this company signs in here again.", ("count", waiting));
        if (await Ui.Confirm(Tr("Sign out?"), message, Tr("Sign Out"))) await erp.SignOut();
    }
}
