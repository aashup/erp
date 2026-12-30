using System.Globalization;
using static Erp.Core.Texts;

namespace Erp.Core;

public sealed class VoucherLineForm
{
    public Ledger? Ledger { get; set; }
    /// <summary>For a payment or receipt, where the voucher decides the side.</summary>
    public string Amount { get; set; } = "";
    public string Debit { get; set; } = "";
    public string Credit { get; set; } = "";
    public string Narration { get; set; } = "";
}

/// <summary>A new payment, receipt, contra or journal voucher.</summary>
public sealed class VoucherForm(string type)
{
    public string Type => type;
    /// <summary>One cash or bank ledger against others, instead of free debits and credits.</summary>
    public bool HasOneSide => type is "payment" or "receipt";
    public DateOnly? Date { get; set; } = Format.Today;
    public string Narration { get; set; } = "";
    /// <summary>The cash or bank ledger of a payment or receipt.</summary>
    public Ledger? CashOrBank { get; set; }
    public List<VoucherLineForm> Lines { get; } = type is "payment" or "receipt" ? [new()] : [new(), new()];

    /// <summary>For showing while typing: what is not a number counts as 0.</summary>
    public (double Debit, double Credit) Sums
    {
        get
        {
            static double Try(string text)
            {
                try { return Read.Amount("", text); }
                catch (FormException) { return 0; }
            }
            var total = Money.Sum(Lines.Select(l => Try(l.Amount)));
            return HasOneSide ? (total, total) : (Money.Sum(Lines.Select(l => Try(l.Debit))), Money.Sum(Lines.Select(l => Try(l.Credit))));
        }
    }

    record Line(string LedgerId, double Debit, double Credit, string? Narration);

    public string Body(Accounts accounts)
    {
        if (Date is not { } date) throw new FormException(Tr("{field} is required.", ("field", Tr("Date"))));
        var year = accounts.YearOf(date) ?? throw new FormException(Tr("No financial year covers this date."));
        if (HasOneSide && (CashOrBank == null || !accounts.IsCashOrBank(CashOrBank))) throw new FormException(Tr("Choose a cash or bank ledger."));
        if (HasOneSide && Lines.Count == 0) throw new FormException(Tr("Add at least one line."));
        if (!HasOneSide && Lines.Count < 2) throw new FormException(Tr("Add at least two lines."));

        var used = new HashSet<string>();
        var lines = new List<Line>();
        for (var i = 0; i < Lines.Count; i++)
        {
            try
            {
                var line = Check(Lines[i], accounts);
                if (!used.Add(line.LedgerId)) throw new FormException(Tr("A ledger can be used only once."));
                lines.Add(line);
            }
            catch (FormException e) { throw PurchaseForm.AtLine(i, e.Message); }
        }
        var (debit, credit) = (Money.Sum(lines.Select(l => l.Debit)), Money.Sum(lines.Select(l => l.Credit)));
        if (HasOneSide) lines.Insert(0, new(CashOrBank!.Id, credit, debit, null));
        else if (Money.Paise(debit) != Money.Paise(credit)) throw new FormException(Tr("Total debit and total credit must be equal."));

        return Json.Write(new { FinancialYearId = year.Id, VoucherDate = Format.Midnight(date), VoucherType = type, Narration = Read.Text(Narration), Lines = lines });
    }

    Line Check(VoucherLineForm line, Accounts accounts)
    {
        var ledger = line.Ledger ?? throw new FormException(Tr("Choose a ledger"));
        if (type == "contra" && !accounts.IsCashOrBank(ledger)) throw new FormException(Tr("Choose a cash or bank ledger."));
        // The form does not offer cash and bank here
        if (HasOneSide && accounts.IsCashOrBank(ledger)) throw new FormException(Tr("Choose a ledger"));
        var narration = Read.Text(line.Narration);
        if (HasOneSide)
        {
            Read.Above0(Tr("Amount"), line.Amount, 0.01);
            var amount = Read.Amount(Tr("Amount"), line.Amount);
            return type == "payment" ? new(ledger.Id, amount, 0, narration) : new(ledger.Id, 0, amount, narration);
        }
        var (debit, credit) = (Read.Amount(Tr("Debit"), line.Debit), Read.Amount(Tr("Credit"), line.Credit));
        return debit > 0 != credit > 0 ? new(ledger.Id, debit, credit, narration) : throw new FormException(Tr("Enter a debit or a credit, not both."));
    }
}

/// <summary>Money paid to or received from a party.</summary>
public sealed class PaymentForm(string type)
{
    string type = type;
    Party? party;

    /// <summary>Stays the same until it is saved, so that a repeated save cannot make a second one.</summary>
    public string Id { get; } = Guid.NewGuid().ToString();

    /// <summary>"receipt" or "payment".</summary>
    public string Type
    {
        get => type;
        set => (type, Invoice) = (value, null);
    }

    public Party? Party
    {
        get => party;
        set => (party, Invoice) = (value, null);
    }

    public UnpaidInvoice? Invoice { get; private set; }
    public DateOnly? Date { get; set; } = Format.Today;
    public string Amount { get; set; } = "";
    public string Mode { get; set; } = "cash";
    public string Reference { get; set; } = "";
    public string BankName { get; set; } = "";
    public string Notes { get; set; } = "";

    public void Choose(UnpaidInvoice? invoice)
    {
        Invoice = invoice;
        if (invoice != null) Amount = Format.Input(invoice.Due);
    }

    internal PaymentReceipt Record()
    {
        if (Party == null) throw new FormException(Tr("Choose a party"));
        if (Date is not { } date) throw new FormException(Tr("{field} is required.", ("field", Tr("Date"))));
        Read.Above0(Tr("Amount"), Amount, 0.01);
        var amount = Read.Amount(Tr("Amount"), Amount);
        if (Invoice != null && Money.Paise(amount) > Money.Paise(Invoice.Due)) throw new FormException(Tr("Not more than {amount} is due.", ("amount", Format.Money(Invoice.Due))));
        var number = $"{(type == "receipt" ? "REC" : "PAY")}-{date.ToString("yyyyMMdd", CultureInfo.InvariantCulture)}-{Id[..6].ToUpperInvariant()}";
        return new(Id, Party.Id, new(Party.Id, Party.Name), type, number, Format.Moment(Format.Midnight(date)), amount, Mode, Read.Text(Reference),
            Mode == "cash" ? null : Read.Text(BankName), Read.Text(Notes), type == "receipt" ? Invoice?.Id : null, type == "payment" ? Invoice?.Id : null);
    }

    internal static string Body(PaymentReceipt p) => Json.Write(new
    {
        p.Id, p.PartyId, p.Type, p.ReceiptNumber, ReceiptDate = Format.Midnight(Format.Day(p.ReceiptDate)), p.Amount, p.PaymentMode,
        p.ReferenceNumber, p.BankName, p.Notes, p.SalesInvoiceId, p.PurchaseInvoiceId,
    });
}

public sealed class LedgerForm(Ledger? editing)
{
    readonly string id = editing?.Id ?? Guid.NewGuid().ToString();

    public Ledger? Editing => editing;
    public string Name { get; set; } = editing?.Name ?? "";
    public string Alias { get; set; } = editing?.Alias ?? "";
    public string? GroupId { get; set; } = editing?.GroupId;
    public string OpeningBalance { get; set; } = editing is { OpeningBalance: not 0 } ? Format.Input(editing.OpeningBalance) : "";
    public string OpeningType { get; set; } = editing?.OpeningType ?? "dr";
    public DateOnly? OpeningDate { get; set; } = Format.Day(editing?.OpeningDate);

    internal Ledger Record()
    {
        // Name and group of a fixed ledger are the server's
        var name = editing is { IsFixed: true } ? editing.Name : Read.Required(Tr("Name"), Name);
        var group = editing is { IsFixed: true } ? editing.GroupId : GroupId ?? throw new FormException(Tr("Choose a group"));
        return new(id, name, Read.Text(Alias), group, Read.Amount(Tr("Opening balance"), OpeningBalance), OpeningType, Format.Plain(OpeningDate),
            editing?.IsSystem ?? false, editing?.SystemKey, editing?.LedgerableId);
    }
}

public sealed class AccountGroupForm(AccountGroup? editing)
{
    public AccountGroup? Editing => editing;
    public string Name { get; set; } = editing?.Name ?? "";
    public string Code { get; set; } = editing?.Code ?? "";
    public string Type { get; set; } = editing?.Type ?? "asset";
    /// <summary>With a parent, its type counts.</summary>
    public AccountGroup? Parent { get; set; }
    public string BalanceType { get; set; } = editing?.BalanceType ?? "dr";
    public bool IsActive { get; set; } = editing?.IsActive ?? true;

    public string Body()
    {
        if (editing is { IsSystem: true }) return Json.Write(new { editing.Name, editing.BalanceType, IsActive });
        var name = Read.Required(Tr("Name"), Name);
        if (editing != null) return Json.Write(new { Name = name, BalanceType, IsActive });
        var code = Read.Required(Tr("Code"), Code);
        if (code.Length > 20) throw new FormException(Tr("{field} can have at most {count} characters.", ("field", Tr("Code")), ("count", 20)));
        return Json.Write(new { Name = name, Code = code, Type = Parent?.Type ?? Type, ParentId = Parent?.Id, BalanceType });
    }
}
