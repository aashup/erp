namespace Erp.Core;

public enum RowStyle { Title, Centre, Bold, Normal, Net, Line }

/// <summary>One printed row: text on the left, and possibly an amount on the right.</summary>
public record ReceiptRow(RowStyle Style, string Left = "", string Right = "");

/// <summary>What a receipt says. Always in English, because the customer gets it.</summary>
public static class Receipt
{
    public static List<ReceiptRow> Rows(Invoice bill, Company? company)
    {
        var rows = new List<ReceiptRow> { new(RowStyle.Title, company?.Name ?? "") };
        void Centre(string label, string? value) { if (!string.IsNullOrWhiteSpace(value)) rows.Add(new(RowStyle.Centre, label + value)); }
        void Amount(string label, double value) => rows.Add(new(RowStyle.Normal, label, Format.Number(value)));

        Centre("GSTIN: ", company?.Gstin);
        Centre("Ph: ", company?.Phone);
        rows.Add(new(RowStyle.Centre, "TAX INVOICE"));
        rows.Add(new(RowStyle.Line));
        rows.Add(new(RowStyle.Bold, bill.InvoiceNumber, Format.Date(bill.InvoiceDate)));
        if (bill.Customer is { } customer)
        {
            rows.Add(new(RowStyle.Bold, customer.Name));
            if (!string.IsNullOrWhiteSpace(customer.Gstin)) rows.Add(new(RowStyle.Normal, "GSTIN: " + customer.Gstin));
            if (!string.IsNullOrWhiteSpace(customer.Phone)) rows.Add(new(RowStyle.Normal, "Ph: " + customer.Phone));
        }
        rows.Add(new(RowStyle.Line));
        foreach (var line in bill.Lines ?? [])
        {
            rows.Add(new(RowStyle.Bold, line.Item?.Name ?? "Item"));
            var discount = line.DiscountPercent > 0 ? $" -{Format.Quantity(line.DiscountPercent)}%" : "";
            rows.Add(new(RowStyle.Normal, $"{Format.Quantity(line.Quantity)} {line.Unit} x {Format.Number(line.Rate)}{discount}", Format.Number(line.LineTotal)));
        }
        rows.Add(new(RowStyle.Line));
        Amount("Subtotal", bill.TaxableAmount);
        if (bill.CgstTotal > 0) Amount("CGST", bill.CgstTotal);
        if (bill.SgstTotal > 0) Amount("SGST", bill.SgstTotal);
        if (bill.IgstTotal > 0) Amount("IGST", bill.IgstTotal);
        Amount("Round Off", bill.RoundOff);
        rows.Add(new(RowStyle.Net, "NET PAYABLE", Format.Money(bill.GrandTotal)));
        if (bill.BalanceDue > 0) Amount("Balance Due", bill.BalanceDue);
        rows.Add(new(RowStyle.Line));
        rows.Add(new(RowStyle.Centre, "Thank you for your business!"));
        return rows;
    }

    public static Uri WhatsApp(Invoice bill, string server)
    {
        var digits = string.Concat((bill.Customer?.Phone ?? "").Where(char.IsAsciiDigit));
        var phone = digits.Length switch
        {
            10 => "91" + digits,
            11 when digits[0] == '0' => "91" + digits[1..],
            12 when digits.StartsWith("91") => digits,
            _ => "",
        };
        List<string> text = [$"*Invoice {bill.InvoiceNumber}*"];
        if (bill.Customer != null) text.Add($"Customer: {bill.Customer.Name}");
        text.Add($"Amount: {Format.Money(bill.GrandTotal)}");
        text.Add($"Date: {Format.Date(bill.InvoiceDate)}");
        if (bill.ShareToken != null) text.Add($"\nView & Download Invoice:\n{server}/api/v1/public/invoices/{bill.ShareToken}");
        text.Add("\nThank you for your business!");
        return new Uri($"https://wa.me/{phone}?text={Uri.EscapeDataString(string.Join("\n", text))}");
    }
}
