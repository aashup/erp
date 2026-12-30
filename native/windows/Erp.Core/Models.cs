namespace Erp.Core;

public record Company(string Id, string Name, string? Gstin, string? Address, string? Phone, string? StateCode = null);

public record User(string Id, string CompanyId, string Name, string Email, string? Role, Company? Company);

public record SignIn(User User, string[] Permissions, string Token);

public record Item(
    string Id, string Name, string? Sku, string? HsnCode, string? Unit, double Igst, double? Mrp, double? PurchasePrice, double? SellingPrice,
    double ReorderLevel, string? ItemGroupId, bool IsBatchTracked, bool IsActive);

public record AlternateUnit(string ItemId, string Unit, double ConversionFactor, double? SellingPrice, bool IsDefaultPurchase, bool IsDefaultSale);

public record Unit(string Value, string Label, string? Status);

public record ItemGroup(string Id, string Name, string? ParentId, bool IsActive);

public record Godown(string Id, string Name, string? Code, string? Address, bool IsDefault, bool IsActive);

public record Batch(string Id, string ItemId, string BatchNumber, string? ManufacturingDate, string? ExpiryDate, double? PurchasePrice, double? SellingPrice);

public record StockBalance(string ItemId, string GodownId, string? BatchId, double Quantity);

public record Party(string Id, string? CompanyId, string Name, string? Phone, string? Gstin, string? Type, bool IsActive, string? StateCode = null)
{
    public const string WalkIn = "Walk-in Customer";
}

public record ItemName(string Id, string Name);

public record InvoiceLine(string ItemId, ItemName? Item, double Quantity, string? Unit, double Rate, double DiscountPercent, double GstRate, double LineTotal);

public record Invoice(
    string Id, string? PartyId, Party? Party, string? GodownId, string InvoiceNumber, DateTimeOffset InvoiceDate, bool IsInterState, string? Status,
    double TaxableAmount, double CgstTotal, double SgstTotal, double IgstTotal, double RoundOff, double GrandTotal, double BalanceDue,
    string? Notes, string? ShareToken, InvoiceLine[]? Lines)
{
    /// <summary>The customer, or null for a walk-in sale.</summary>
    public Party? Customer => Party is { Name: not Party.WalkIn } ? Party : null;
}

/// <summary>One line as sent to /pos/checkout and /pos/hold.</summary>
public record LineRequest(string ItemId, string? BatchId, double Quantity, string? Unit, double Rate, double DiscountPercent, double GstRate);

public record PurchaseLine(
    string ItemId, string? BatchId, string? GodownId, double Quantity, string? Unit, double ConversionFactor, double Rate, double DiscountPercent, double GstRate, double LineTotal);

public record PurchaseInvoice(
    string Id, string? PartyId, string InvoiceNumber, string? VendorInvoiceNumber, DateTimeOffset InvoiceDate, string? DueDate, bool IsInterState, string? Status,
    double TaxableAmount, double CgstTotal, double SgstTotal, double IgstTotal, double GrandTotal, double BalanceDue, string? Notes, PurchaseLine[]? Lines)
{
    /// <summary>Null for a cancelled invoice, where the server keeps the old value.</summary>
    public double? Due => Status == "cancelled" ? null : BalanceDue;
}

public record OrderLine(string Id, string ItemId, double Quantity, double ReceivedQuantity, double Rate, double DiscountPercent, double GstRate, double LineTotal)
{
    public double Pending => Math.Max(0, Math.Round(Quantity - ReceivedQuantity, 3));
}

public record PurchaseOrder(
    string Id, string? PartyId, string PoNumber, DateTimeOffset PoDate, string? ExpectedDeliveryDate, string? Status, double TotalAmount, double GstAmount, double GrandTotal, string? Notes);

public record Movement(DateTimeOffset Date, ItemName? Item, ItemName? Godown, MovementBatch? Batch, string Type, double Quantity, double Rate, string? Narration);

public record MovementBatch(string BatchNumber);

public record Page<T>(T[] Data, int CurrentPage, int LastPage);

public record PaymentRow(string Mode, double Amount, string? Reference);

public record WaitingDocument(string Id, string Kind, string Body, string Local, string? Error, DateTimeOffset CreatedAt);
