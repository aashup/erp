using System.Globalization;
using static Erp.Core.Texts;

namespace Erp.Core;

/// <summary>Something in a form is missing or wrong, or could not be saved; the message says what.</summary>
public sealed class FormException(string message) : Exception(message);

/// <summary>Reads what was typed. A text that is not a number, or has a comma, is an error and never a guess.</summary>
static class Read
{
    public static string? Text(string? text) => text?.Trim() is { Length: > 0 } typed ? typed : null;

    public static string Required(string field, string? text) => Text(text) ?? throw Wrong("{field} is required.", field);

    static double Any(string field, string text) =>
        double.TryParse(Required(field, text), NumberStyles.AllowDecimalPoint | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var number) && double.IsFinite(number)
            ? number : throw Wrong("{field} must be a number.", field);

    /// <summary>0 or more.</summary>
    public static double Number(string field, string text) => Any(field, text) is >= 0 and var number ? number : throw Wrong("{field} cannot be below 0.", field);

    public static double? Optional(string field, string text) => Text(text) == null ? null : Number(field, text);

    public static double Above0(string field, string text, double smallest) =>
        Any(field, text) is var number && number >= smallest ? number : throw Wrong("{field} must be above 0.", field);

    public static double Percent(string field, string text) => Any(field, text) is >= 0 and <= 100 and var number
        ? number : throw new FormException(Tr("{field} must be between {low} and {high}.", ("field", field), ("low", 0), ("high", 100)));

    /// <summary>An amount with at most 2 decimals, 0 or more; 0 when empty.</summary>
    public static double Amount(string field, string text) => Optional(field, text) is not { } amount ? 0
        : Core.Money.Round(amount) == amount ? amount : throw Wrong("{field} can have at most 2 decimals.", field);

    public static int Whole(string field, string text, int low, int high)
    {
        var number = Any(field, text);
        if (number != Math.Floor(number)) throw Wrong("{field} must be a whole number.", field);
        return number >= low && number <= high ? (int)number : throw new FormException(Tr("{field} must be between {low} and {high}.", ("field", field), ("low", low), ("high", high)));
    }

    static FormException Wrong(string message, string field) => new(Tr(message, ("field", field)));
}

/// <summary>Rupees are doubles, as in the API. They are compared in paise, and sums are rounded to them.</summary>
static class Money
{
    // decimal drops the last digits of a double, so that 1.005 is a half and not a little less. It cannot hold what lies far beyond money
    public static double Round(double value) => Math.Abs(value) > 1e18 ? value : (double)Math.Round((decimal)value, 2, MidpointRounding.AwayFromZero);

    public static long Paise(double value) => (long)Math.Round(value * 100);

    public static double Sum(IEnumerable<double> amounts) => Round(amounts.Sum());
}

/// <summary>Amounts rounded to 2 decimals per line, as the server stores them.</summary>
public record PurchaseTotals(double Taxable, double Cgst, double Sgst, double Igst, double Total)
{
    public static PurchaseTotals Line(double quantity, double factor, double rate, double discount, double gstRate, bool interState)
    {
        var taxable = quantity * factor * rate * (1 - discount / 100);
        var gst = taxable * gstRate / 100;
        var half = interState ? 0 : Round(gst / 2);
        return new(Round(taxable), half, half, interState ? Round(gst) : 0, Round(taxable + gst));
    }

    public static PurchaseTotals Sum(IEnumerable<PurchaseTotals> lines) => lines.Aggregate(new PurchaseTotals(0, 0, 0, 0, 0),
        (a, b) => new(Round(a.Taxable + b.Taxable), Round(a.Cgst + b.Cgst), Round(a.Sgst + b.Sgst), Round(a.Igst + b.Igst), Round(a.Total + b.Total)));

    static double Round(double value) => Money.Round(value);
}

public sealed class PurchaseLineForm
{
    public Item? Item { get; private set; }
    public Batch? Batch { get; set; }
    public Godown? Godown { get; set; }
    /// <summary>The own unit first, then the alternate ones.</summary>
    public IReadOnlyList<(string? Unit, double Factor)> Units { get; private set; } = [];
    public (string? Unit, double Factor) Unit { get; set; } = (null, 1);
    public string Quantity { get; set; } = "1";
    public string Rate { get; set; } = "";
    public string Discount { get; set; } = "0";
    public string Gst { get; set; } = "";

    public void Choose(Item item, Catalogue catalogue, bool isOrder)
    {
        // Orders are always in the own unit
        var others = isOrder ? [] : catalogue.AlternateUnits(item).ToList();
        Item = item;
        Units = [(item.Unit, 1), .. others.Select(u => ((string?)u.Unit, u.ConversionFactor))];
        Unit = others.Find(u => u.IsDefaultPurchase) is { } usual ? (usual.Unit, usual.ConversionFactor) : Units[0];
        Rate = Format.Input(item.PurchasePrice);
        Gst = Format.Input(item.Igst);
        Godown = catalogue.Godown;
        Batch = null;
    }

    public (double Quantity, double Rate, double Discount, double Gst) Numbers() =>
        (Read.Above0(Tr("Quantity"), Quantity, 0.001), Read.Number(Tr("Rate"), Rate), Read.Percent(Tr("Discount %"), Discount), Read.Number(Tr("GST %"), Gst));

    /// <summary>Null while a number is missing or wrong.</summary>
    public PurchaseTotals? Totals(bool interState)
    {
        try
        {
            var n = Numbers();
            return PurchaseTotals.Line(n.Quantity, Unit.Factor, n.Rate, n.Discount, n.Gst, interState);
        }
        catch (FormException) { return null; }
    }
}

/// <summary>A new purchase invoice or purchase order.</summary>
public sealed class PurchaseForm(bool isOrder)
{
    /// <summary>Stays the same until the invoice is saved, so that a repeated save cannot make a second one.</summary>
    public string Id { get; } = Guid.NewGuid().ToString();
    public bool IsOrder => isOrder;
    public Party? Vendor { get; private set; }
    public DateOnly? Date { get; set; } = Format.Today;
    /// <summary>The due date of an invoice, the expected delivery of an order.</summary>
    public DateOnly? Due { get; set; }
    public string VendorNumber { get; set; } = "";
    public bool InterState { get; set; }
    public string Notes { get; set; } = "";
    public List<PurchaseLineForm> Lines { get; } = [new()];

    public bool HasInput => Vendor != null || Lines.Any(l => l.Item != null) || (VendorNumber + Notes).Trim() != "";

    public PurchaseTotals Totals => PurchaseTotals.Sum(Lines.Select(l => l.Totals(InterState)).OfType<PurchaseTotals>());

    public void Choose(Party vendor, Company? company)
    {
        Vendor = vendor;
        // The server always splits the GST of an order as CGST and SGST
        if (!isOrder) InterState = !string.IsNullOrEmpty(vendor.StateCode) && vendor.StateCode != company?.StateCode;
    }

    public string Body()
    {
        var (vendor, date) = Check();
        if (isOrder) return Json.Write(new
        {
            PartyId = vendor.Id, PoDate = Format.Midnight(date), ExpectedDeliveryDate = Format.Plain(Due), Notes = Read.Text(Notes),
            Lines = Lines.Select(l =>
            {
                var n = l.Numbers();
                return new { ItemId = l.Item!.Id, n.Quantity, n.Rate, DiscountPercent = n.Discount, GstRate = n.Gst };
            }),
        });
        return Json.Write(new
        {
            Id, PartyId = vendor.Id, InvoiceDate = Format.Midnight(date), VendorInvoiceNumber = Read.Text(VendorNumber), DueDate = Format.Plain(Due),
            IsInterState = InterState, Notes = Read.Text(Notes),
            Lines = Lines.Select(l =>
            {
                var n = l.Numbers();
                return new { ItemId = l.Item!.Id, BatchId = l.Batch?.Id, GodownId = l.Godown!.Id, n.Quantity, l.Unit.Unit, ConversionFactor = l.Unit.Factor, n.Rate, DiscountPercent = n.Discount, GstRate = n.Gst };
            }),
        });
    }

    /// <summary>The invoice as shown until the server has it.</summary>
    internal PurchaseInvoice Local(string number)
    {
        var (vendor, date) = Check();
        var t = Totals;
        return new(Id, vendor.Id, number, Read.Text(VendorNumber), DateTimeOffset.Parse(Format.Midnight(date), CultureInfo.InvariantCulture), Format.Plain(Due), InterState, "confirmed",
            t.Taxable, t.Cgst, t.Sgst, t.Igst, t.Total, t.Total, Read.Text(Notes),
            [.. Lines.Select(l =>
            {
                var n = l.Numbers();
                return new PurchaseLine(l.Item!.Id, l.Batch?.Id, l.Godown!.Id, n.Quantity, l.Unit.Unit, l.Unit.Factor, n.Rate, n.Discount, n.Gst, l.Totals(InterState)!.Total);
            })]);
    }

    (Party Vendor, DateOnly Date) Check()
    {
        if (Vendor == null) throw new FormException(Tr("Choose a vendor"));
        if (Date is not { } date) throw new FormException(Tr("{field} is required.", ("field", isOrder ? Tr("Order date") : Tr("Invoice date"))));
        if (isOrder && Due < date) throw new FormException(Tr("The expected delivery cannot be before the order date."));
        if (Lines.Count == 0) throw new FormException(Tr("Add at least one line."));
        for (var i = 0; i < Lines.Count; i++)
        {
            try
            {
                if (Lines[i].Item == null) throw new FormException(Tr("Choose an item"));
                if (!isOrder && Lines[i].Godown == null) throw new FormException(Tr("Choose a godown"));
                Lines[i].Numbers();
            }
            catch (FormException e) { throw AtLine(i, e.Message); }
        }
        return (Vendor, date);
    }

    internal static FormException AtLine(int index, string problem) => new(Tr("Line {number}: {problem}", ("number", index + 1), ("problem", problem)));
}

/// <summary>What arrived for a purchase order; filled with everything pending.</summary>
public sealed class ReceiveForm(IEnumerable<OrderLine> lines)
{
    public sealed class Row(OrderLine line)
    {
        public OrderLine Line => line;
        public string Quantity { get; set; } = Format.Input(line.Pending);
    }

    public DateOnly? Date { get; set; } = Format.Today;
    public string Notes { get; set; } = "";
    public List<Row> Rows { get; } = [.. lines.Where(l => l.Pending > 0).Select(l => new Row(l))];

    public string Body()
    {
        if (Date is not { } date) throw new FormException(Tr("{field} is required.", ("field", Tr("Receipt date"))));
        var received = new List<object>();
        for (var i = 0; i < Rows.Count; i++)
        {
            var line = Rows[i].Line;
            double quantity;
            try { quantity = Read.Optional(Tr("Quantity"), Rows[i].Quantity) ?? 0; }
            catch (FormException e) { throw PurchaseForm.AtLine(i, e.Message); }
            if (quantity > line.Pending) throw PurchaseForm.AtLine(i, Tr("Not more than {pending} is pending.", ("pending", Format.Quantity(line.Pending))));
            if (quantity > 0) received.Add(new { PoLineId = line.Id, Quantity = quantity });
        }
        if (received.Count == 0) throw new FormException(Tr("Enter at least one quantity to receive."));
        return Json.Write(new { ReceiptDate = Format.Midnight(date), Notes = Read.Text(Notes), Lines = received });
    }
}

public sealed class VendorForm
{
    // Made once, like the id of an invoice
    readonly string id = Guid.NewGuid().ToString();

    public string Name { get; set; } = "";
    public string Phone { get; set; } = "";
    public string Gstin { get; set; } = "";

    internal Party Record(string companyId)
    {
        var name = Read.Required(Tr("Name"), Name);
        var gstin = Read.Text(Gstin)?.ToUpperInvariant();
        if (gstin is { Length: not 15 }) throw new FormException(Tr("A GSTIN has 15 characters."));
        return new(id, companyId, name, Read.Text(Phone), gstin, "vendor", true, gstin?[..2]);
    }
}

public sealed class BatchForm(Batch? batch, Item? item)
{
    readonly string id = batch?.Id ?? Guid.NewGuid().ToString();

    public Item? Item { get; set; } = item;
    public string Number { get; set; } = batch?.BatchNumber ?? "";
    public DateOnly? Made { get; set; } = Format.Day(batch?.ManufacturingDate);
    public DateOnly? Expiry { get; set; } = Format.Day(batch?.ExpiryDate);
    public string PurchasePrice { get; set; } = Format.Input(batch?.PurchasePrice);
    public string SellingPrice { get; set; } = Format.Input(batch?.SellingPrice);

    internal Batch Record()
    {
        var itemId = batch?.ItemId ?? Item?.Id ?? throw new FormException(Tr("Choose an item"));
        var number = Read.Required(Tr("Batch number"), Number);
        if (Expiry < Made) throw new FormException(Tr("The expiry date cannot be before the manufacturing date."));
        return new(id, itemId, number, Format.Plain(Made), Format.Plain(Expiry),
            Read.Optional(Tr("Purchase price"), PurchasePrice), Read.Optional(Tr("Selling price"), SellingPrice));
    }
}

public sealed class ItemForm
{
    public sealed class UnitRow
    {
        public string? Unit { get; set; }
        public string Factor { get; set; } = "";
        public string SellingPrice { get; set; } = "";
        public bool ForPurchase { get; set; }
        public bool ForSale { get; set; }
    }

    public Item? Editing { get; }
    public string Name { get; set; } = "";
    public string Sku { get; set; } = "";
    public string Hsn { get; set; } = "";
    public string? Unit { get; set; }
    public string? GroupId { get; set; }
    public string Gst { get; set; } = "18";
    public string Mrp { get; set; } = "";
    public string PurchasePrice { get; set; } = "";
    public string SellingPrice { get; set; } = "";
    public string ReorderLevel { get; set; } = "";
    public bool IsBatchTracked { get; set; }
    public bool IsActive { get; set; } = true;
    public List<UnitRow> Units { get; } = [];

    public ItemForm(Item? item, Catalogue catalogue)
    {
        Editing = item;
        if (item == null) return;
        (Name, Sku, Hsn, Unit, GroupId) = (item.Name, item.Sku ?? "", item.HsnCode ?? "", item.Unit, item.ItemGroupId);
        (Gst, Mrp, PurchasePrice, SellingPrice) = (Format.Input(item.Igst), Format.Input(item.Mrp), Format.Input(item.PurchasePrice), Format.Input(item.SellingPrice));
        (ReorderLevel, IsBatchTracked, IsActive) = (Format.Input(item.ReorderLevel), item.IsBatchTracked, item.IsActive);
        Units.AddRange(catalogue.AlternateUnits(item).Select(u => new UnitRow
        {
            Unit = u.Unit, Factor = Format.Input(u.ConversionFactor), SellingPrice = Format.Input(u.SellingPrice), ForPurchase = u.IsDefaultPurchase, ForSale = u.IsDefaultSale,
        }));
    }

    /// <summary>Only one unit can be the default for purchase, and one for sale.</summary>
    public void SetDefault(UnitRow row, bool purchase, bool on)
    {
        foreach (var unit in Units)
            if (purchase) unit.ForPurchase = on && unit == row;
            else unit.ForSale = on && unit == row;
    }

    public string Body()
    {
        var name = Read.Required(Tr("Name"), Name);
        var unit = Read.Required(Tr("Unit"), Unit);
        var gst = Read.Number(Tr("GST %"), Gst);
        var reorder = Read.Optional(Tr("Reorder level"), ReorderLevel) ?? 0;
        if (reorder != Math.Floor(reorder)) throw new FormException(Tr("{field} must be a whole number.", ("field", Tr("Reorder level"))));
        var units = Units.Select(u => new
        {
            Unit = Read.Required(Tr("Unit"), u.Unit), ConversionFactor = Read.Above0(Tr("Quantity"), u.Factor, 0.0001),
            SellingPrice = Read.Optional(Tr("Selling price"), u.SellingPrice), IsDefaultPurchase = u.ForPurchase, IsDefaultSale = u.ForSale,
        }).ToArray();
        if (units.Select(u => u.Unit).Append(unit).Distinct().Count() <= units.Length) throw new FormException(Tr("A unit can be used only once."));

        var body = new Dictionary<string, object?>
        {
            ["name"] = name, ["sku"] = Read.Text(Sku), ["hsn_code"] = Read.Text(Hsn), ["unit"] = unit, ["item_group_id"] = GroupId,
            ["igst"] = gst, ["cgst"] = gst / 2, ["sgst"] = gst / 2, ["mrp"] = Read.Optional(Tr("MRP"), Mrp),
            ["purchase_price"] = Read.Optional(Tr("Purchase price"), PurchasePrice), ["selling_price"] = Read.Optional(Tr("Selling price"), SellingPrice),
            ["reorder_level"] = (long)reorder, ["is_batch_tracked"] = IsBatchTracked, ["alternate_units"] = units,
        };
        if (Editing != null) body["is_active"] = IsActive;
        return Json.Write(body);
    }
}

public enum StockEntryKind { Opening, Adjustment, Transfer }

public sealed class StockEntryForm
{
    public StockEntryKind Kind { get; set; }
    public Item? Item { get; private set; }
    public Batch? Batch { get; set; }
    /// <summary>For a transfer, the godown it takes from.</summary>
    public Godown? Godown { get; set; }
    public Godown? To { get; set; }
    public bool Reduce { get; set; }
    public string Quantity { get; set; } = "";
    public string Rate { get; set; } = "";
    public string Narration { get; set; } = "";

    public void Choose(Item item)
    {
        Item = item;
        Batch = null;
        Rate = Format.Input(item.PurchasePrice);
    }

    /// <summary>Empties the form after a save, except its kind and godown.</summary>
    public void Clear()
    {
        (Item, Batch, To, Reduce) = (null, null, null, false);
        Quantity = Rate = Narration = "";
    }

    public (string Path, string Body) Request()
    {
        if (Item == null) throw new FormException(Tr("Choose an item"));
        if (Godown == null || (Kind == StockEntryKind.Transfer && To == null)) throw new FormException(Tr("Choose a godown"));
        if (Kind == StockEntryKind.Transfer && To!.Id == Godown.Id) throw new FormException(Tr("Choose two different godowns."));
        var quantity = Read.Above0(Tr("Quantity"), Quantity, 0.001);
        var rate = Read.Number(Tr("Rate"), Rate);
        var narration = Read.Text(Narration);
        if (Kind == StockEntryKind.Adjustment && narration is not { Length: >= 3 }) throw new FormException(Tr("Give a reason of at least 3 characters."));

        var body = new Dictionary<string, object?> { ["item_id"] = Item.Id, ["batch_id"] = Batch?.Id, ["quantity"] = quantity, ["rate"] = rate, ["narration"] = narration };
        if (Kind == StockEntryKind.Transfer)
        {
            body["from_godown_id"] = Godown.Id;
            body["to_godown_id"] = To!.Id;
            return ("stock-ledger/transfer", Json.Write(body));
        }
        body["godown_id"] = Godown.Id;
        if (Kind == StockEntryKind.Opening) return ("stock-ledger/opening", Json.Write(body));
        if (Reduce) body["quantity"] = -quantity;
        return ("stock-ledger/adjustment", Json.Write(body));
    }
}
