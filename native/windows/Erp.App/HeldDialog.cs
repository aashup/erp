using Erp.Core;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

/// <summary>Held bills. Choosing one closes the dialog first, because Windows shows one dialog at a time.</summary>
sealed class HeldDialog(ErpSession erp)
{
    public async Task Show()
    {
        var bills = await erp.HeldBills();
        Func<Task>? chosen = null;
        var dialog = new ContentDialog { Title = Tr("Held Bills"), CloseButtonText = Tr("Close") };
        var list = Ui.Column(12);
        list.Width = 440;
        foreach (var held in bills)
        {
            Action Choose(Func<Task> work) => () =>
            {
                chosen = work;
                dialog.Hide();
            };
            list.Children.Add(Ui.Columns("* auto auto auto",
                Ui.Column(0, Ui.Bold(held.Bill.Customer?.Name ?? Tr("Walk-in Customer")), Ui.Text(held.Bill.InvoiceDate.ToLocalTime().ToString("g"), "Caption", faint: true)),
                Ui.Text(Format.Money(held.Bill.GrandTotal)),
                Ui.Button(Tr("Resume"), Choose(() => erp.Resume(held))),
                Ui.IconButton(Symbol.Delete, Tr("Delete"), Choose(async () =>
                {
                    if (await Ui.Confirm(Tr("Remove this held bill?"), "", Tr("Delete"))) await erp.DeleteHeld(held);
                }))));
        }
        if (bills.Count == 0) list.Children.Add(Ui.Text(Tr("No held bills"), faint: true));
        dialog.Content = new ScrollViewer { Content = list };
        await Ui.Show(dialog);
        if (chosen != null) await chosen();
    }
}
