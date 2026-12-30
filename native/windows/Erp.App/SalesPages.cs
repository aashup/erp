using Erp.Core;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

static class SalesPages
{
    /// <summary>The status of a document that may still wait.</summary>
    public static Column<T> Status<T>(Func<T, WaitingDocument?> waiting, Func<T, string> sent) => new(Tr("Status"), "150",
        d => waiting(d) is not { } w ? sent(d) : w.Error == null ? Tr("Waiting to be sent") : Tr("Refused by the server"), false,
        d => waiting(d) is not { } w ? null : w.Error == null ? Ui.Warning : Ui.Bad);

    public static IScreen Bills(ErpSession erp)
    {
        var waiting = new Dictionary<string, WaitingDocument>();
        static string Customer(Invoice bill) => bill.Customer?.Name ?? Tr("Walk-in Customer");
        var search = new TextBox { PlaceholderText = Tr("Search bill or customer") };
        var table = new Table<Invoice>(
        [
            new(Tr("Bill"), "170", b => b.InvoiceNumber),
            new(Tr("Customer"), "*", Customer),
            new(Tr("Date"), "100", b => Format.Date(b.InvoiceDate)),
            Status<Invoice>(b => waiting.GetValueOrDefault(b.Id), _ => Tr("Sent")),
            new(Tr("Amount"), "120", b => Format.Money(b.GrandTotal), true),
        ], Tr("No bills found"), null, bill =>
        [
            .. PaymentDialogs.Button(erp, () => erp.PaymentFor(bill)),
            Ui.IconButton(Symbol.Print, Tr("Print"), () => Ui.Run(() => ReceiptDialog.Show(erp, bill))),
            Ui.IconButton(Symbol.Share, Tr("WhatsApp"), () => Ui.Run(() => Launcher.Open(erp.WhatsApp(bill)))),
        ], 150);
        return new ListPage(Tr("Bills"), null, [search], table.View, () =>
        {
            waiting = erp.Waiting().ToDictionary(w => w.Id);
            var text = search.Text.Trim();
            table.Show(erp.Bills().Where(b => (b.InvoiceNumber + "\n" + Customer(b)).Contains(text, StringComparison.OrdinalIgnoreCase)));
        });
    }

    record Row(WaitingDocument Document, string Kind, string Number, string Name, double? Amount);

    public static IScreen Waiting(ErpSession erp)
    {
        Row Read(WaitingDocument document)
        {
            switch (document.Kind)
            {
                case "party":
                    var party = Json.Read<Party>(document.Local);
                    return new(document, party.Type == "vendor" ? Tr("Vendor") : Tr("Customer"), "", party.Name, null);
                case "batch":
                    var batch = Json.Read<Batch>(document.Local);
                    return new(document, Tr("Batch"), batch.BatchNumber, erp.Catalogue?.Item(batch.ItemId)?.Name ?? "", null);
                case "purchase":
                    var invoice = Json.Read<PurchaseInvoice>(document.Local);
                    return new(document, Tr("Purchase Invoice"), invoice.InvoiceNumber, erp.Catalogue?.Party(invoice.PartyId)?.Name ?? "", invoice.GrandTotal);
                case "ledger":
                    return new(document, Tr("Ledger"), "", Json.Read<Ledger>(document.Local).Name, null);
                case "payment":
                    var payment = Json.Read<PaymentReceipt>(document.Local);
                    return new(document, Format.VoucherType(payment.Type), payment.ReceiptNumber, payment.Party?.Name ?? "", payment.Amount);
                default:
                    var bill = Json.Read<Invoice>(document.Local);
                    return new(document, Tr("Bill"), bill.InvoiceNumber, bill.Customer?.Name ?? Tr("Walk-in Customer"), bill.GrandTotal);
            }
        }

        async Task Discard(Row row)
        {
            var question = Tr("Discard {name}? It exists only on this computer and cannot be brought back.", ("name", row.Number == "" ? row.Name : row.Number));
            if (await Ui.Confirm(Tr("Discard"), question, Tr("Discard"))) erp.Discard(row.Document);
        }

        var table = new Table<Row>(
        [
            new(Tr("Type"), "130", r => r.Kind),
            new(Tr("Number"), "180", r => r.Number),
            new(Tr("Name"), "*", r => r.Name),
            new(Tr("Amount"), "110", r => r.Amount is { } amount ? Format.Money(amount) : "", true),
            new(Tr("Status"), "2*", r => r.Document.Error ?? Tr("Waiting to be sent"), false, r => r.Document.Error == null ? Ui.Warning : Ui.Bad),
        ], Tr("Everything is sent."), null, row =>
        {
            // During a sync the document may be on its way
            var retry = Ui.Button(Tr("Retry"), () => erp.Retry(row.Document));
            retry.IsEnabled = row.Document.Error != null && !erp.IsSyncing;
            var discard = Ui.Button(Tr("Discard"), () => Discard(row));
            discard.IsEnabled = !erp.IsSyncing;
            return [retry, discard];
        }, 220);
        var about = Ui.Text(Tr("Documents, customers, vendors, batches and ledgers saved offline are sent when the server can be reached."), faint: true);
        return new ListPage(Tr("Waiting"), null, [about], table.View, () => table.Show(erp.Waiting().Select(Read)));
    }
}
