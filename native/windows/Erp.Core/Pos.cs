namespace Erp.Core;

public sealed class CartLine(string itemId, string name, string? unit, double rate, double gstRate)
{
    public string ItemId => itemId;
    public string Name => name;
    public string? Unit => unit;
    public double Rate => rate;
    public double GstRate => gstRate;
    public double Quantity { get; set => field = value > 0 ? value : field; } = 1;
    public double Discount { get; set => field = Math.Clamp(value, 0, 100); }

    public double Gross => Quantity * Rate;
    public double Taxable => Gross * (1 - Discount / 100);
    public double Gst => Taxable * GstRate / 100;
}

public record Totals(double Gross, double Taxable, double Cgst, double Sgst, double Igst, double Total, double RoundOff, double Net)
{
    public static Totals Of(IReadOnlyCollection<CartLine> lines, bool interState)
    {
        double gross = 0, taxable = 0, cgst = 0, sgst = 0, igst = 0;
        foreach (var line in lines)
        {
            gross += line.Gross;
            taxable += line.Taxable;
            if (interState) igst += line.Gst;
            else
            {
                cgst += line.Gst / 2;
                sgst += line.Gst / 2;
            }
        }
        var total = taxable + cgst + sgst + igst;
        var net = Round(total - Math.Floor(total)) > 0.6 ? Math.Ceiling(total) : Math.Floor(total);
        return new(gross, taxable, cgst, sgst, igst, total, Round(net - total), net);
    }

    static double Round(double value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);
}

public sealed class Cart
{
    /// <summary>
    /// Id of the bill being made. It changes only when the cart is cleared, so repeating a
    /// checkout whose answer was lost cannot make a second bill.
    /// </summary>
    public string BillId { get; private set; } = Guid.NewGuid().ToString();
    public List<CartLine> Lines { get; } = [];
    public Party? Customer { get; set; }
    public bool InterState { get; set; }
    public string Notes { get; set; } = "";

    public Totals Totals => Totals.Of(Lines, InterState);

    public CartLine? Find(Item item) => Lines.Find(l => l.ItemId == item.Id);

    public void Add(Item item)
    {
        if (Find(item) is { } line) line.Quantity++;
        else Lines.Add(new CartLine(item.Id, item.Name, item.Unit, item.SellingPrice ?? 0, item.Igst));
    }

    public void Clear()
    {
        BillId = Guid.NewGuid().ToString();
        Lines.Clear();
        Customer = null;
        InterState = false;
        Notes = "";
    }

    public void Load(Invoice held)
    {
        Clear();
        Customer = held.Customer;
        InterState = held.IsInterState;
        Notes = held.Notes ?? "";
        foreach (var l in held.Lines ?? [])
            Lines.Add(new CartLine(l.ItemId, l.Item?.Name ?? "", l.Unit, l.Rate, l.GstRate) { Quantity = l.Quantity, Discount = l.DiscountPercent });
    }

    public LineRequest[] Request() =>
        [.. Lines.Select(l => new LineRequest(l.ItemId, null, l.Quantity, l.Unit, l.Rate, l.Discount, l.GstRate))];

    /// <summary>The bill as shown and printed until the server has it.</summary>
    public Invoice Local(string godownId, string number, DateTimeOffset date, string status, double paid)
    {
        var t = Totals;
        return new(BillId, Customer?.Id, Customer, godownId, number, date, InterState, status, t.Taxable, t.Cgst, t.Sgst, t.Igst, t.RoundOff, t.Net,
            Math.Max(0, t.Net - paid), Notes, null,
            [.. Lines.Select(l => new InvoiceLine(l.ItemId, new(l.ItemId, l.Name), l.Quantity, l.Unit, l.Rate, l.Discount, l.GstRate, l.Taxable + l.Gst))]);
    }
}

/// <summary>How a bill is paid. A credit sale ("post") has no rows.</summary>
public record Payment(PaymentRow[] Rows, double Tendered, double Change, bool IsPost)
{
    public static Payment? Cash(double net, double tendered) => tendered < net ? null : new(Row("cash", net, null), tendered, tendered - net, false);

    public static Payment Direct(string mode, double net, string reference) => new(Row(mode, net, reference), net, 0, false);

    /// <summary>Null when the rows do not add up to the net amount.</summary>
    public static Payment? Split(double net, IEnumerable<PaymentRow> rows)
    {
        var used = rows.Where(r => r.Amount > 0).ToArray();
        if (used.Length == 0 || Math.Abs(used.Sum(r => r.Amount) - net) >= 0.01) return null;
        return new(used, used.Where(r => r.Mode == "cash").Sum(r => r.Amount), 0, false);
    }

    public static Payment Post { get; } = new([], 0, 0, true);

    /// <summary>What is paid now; a lent amount stays on the customer's balance.</summary>
    public double Paid => Rows.Where(r => r.Mode != "lend").Sum(r => r.Amount);

    static PaymentRow[] Row(string mode, double amount, string? reference) => [new(mode, amount, string.IsNullOrWhiteSpace(reference) ? null : reference.Trim())];
}
