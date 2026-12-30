using System.ComponentModel;
using System.Drawing.Printing;
using Erp.Core;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using static Erp.Core.Texts;

namespace Erp.App;

/// <summary>Shows the receipt and prints it on the chosen printer.</summary>
static class ReceiptDialog
{
    public static async Task Show(ErpSession erp, Invoice bill)
    {
        var rows = Receipt.Rows(erp.WithLines(bill), erp.User?.Company);
        var printers = PrinterSettings.InstalledPrinters.Cast<string>().ToList();
        var printer = new ComboBox { ItemsSource = printers, HorizontalAlignment = HorizontalAlignment.Stretch };
        var usual = erp["printer"] is { } last && printers.Contains(last) ? last : new PrinterSettings().PrinterName;
        printer.SelectedIndex = printers.IndexOf(usual);

        var dialog = new ContentDialog
        {
            Title = Tr("Print"),
            Content = Ui.Rows("auto *", printer, new ScrollViewer { Content = Preview(rows, erp.IsWidePaper) }),
            PrimaryButtonText = Tr("Print"),
            CloseButtonText = Tr("Close"),
            DefaultButton = ContentDialogButton.Primary,
            IsPrimaryButtonEnabled = printer.SelectedIndex >= 0,
        };
        printer.SelectionChanged += (_, _) => dialog.IsPrimaryButtonEnabled = printer.SelectedIndex >= 0;
        if (await Ui.Show(dialog) != ContentDialogResult.Primary) return;

        var name = printers[printer.SelectedIndex];
        erp["printer"] = name;
        try { await Task.Run(() => new ReceiptPrint(rows, erp.IsWidePaper, name).Print()); }
        catch (Exception e) when (e is InvalidPrinterException or Win32Exception) { throw new RefusedException(0, e.Message); }
    }

    static Border Preview(List<ReceiptRow> rows, bool wide)
    {
        var paper = Ui.Column(2);
        var ink = new SolidColorBrush(Microsoft.UI.Colors.Black);
        foreach (var row in rows)
        {
            if (row.Style == RowStyle.Line)
            {
                paper.Children.Add(new Border { Height = 1, Background = ink, Margin = new(0, 4, 0, 4) });
                continue;
            }
            TextBlock Text(string text) => new()
            {
                Text = text,
                Foreground = ink,
                FontSize = row.Style switch { RowStyle.Title => 16, RowStyle.Net => 15, _ => 12 },
                FontWeight = row.Style is RowStyle.Normal or RowStyle.Centre ? FontWeights.Normal : FontWeights.Bold,
                TextWrapping = TextWrapping.Wrap,
                TextAlignment = row.Style is RowStyle.Title or RowStyle.Centre ? TextAlignment.Center : TextAlignment.Left,
            };
            paper.Children.Add(Ui.Columns("* auto", Text(row.Left), Text(row.Right)));
        }
        return new Border { Background = new SolidColorBrush(Microsoft.UI.Colors.White), Padding = new(12), Width = wide ? 320 : 240, HorizontalAlignment = HorizontalAlignment.Center, Child = paper };
    }
}
