using System.Globalization;
using System.Text.Json;

namespace Erp.Core;

/// <summary>Texts of the app. The key is the English text; native/shared/hi.json holds the Hindi.</summary>
public static class Texts
{
    static readonly Dictionary<string, string> Hindi = Load();

    public static bool IsHindi { get; set; } = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "hi";

    public static bool HasHindi(string text) => Hindi.ContainsKey(text);

    public static string Tr(string text, params ReadOnlySpan<(string Name, object Value)> values)
    {
        var found = IsHindi && Hindi.TryGetValue(text, out var hindi) ? hindi : text;
        foreach (var (name, value) in values) found = found.Replace("{" + name + "}", value.ToString());
        return found;
    }

    static Dictionary<string, string> Load()
    {
        using var file = typeof(Texts).Assembly.GetManifestResourceStream("hi.json")!;
        return JsonSerializer.Deserialize<Dictionary<string, string>>(file)!;
    }
}

public static class Format
{
    static readonly CultureInfo India = CultureInfo.GetCultureInfo("en-IN");
    static readonly CultureInfo Hindi = CultureInfo.GetCultureInfo("hi-IN");
    static readonly TimeSpan IndiaOffset = new(5, 30, 0);

    public static string Number(double amount) => amount.ToString("N2", India);

    /// <summary>Nothing for 0, as accounting books show it.</summary>
    public static string Blank(double amount) => Core.Money.Paise(amount) == 0 ? "" : Number(amount);

    /// <param name="amount">Debit less credit.</param>
    public static string Balance(double amount) => Core.Money.Paise(amount) == 0 ? "" : $"{Number(Math.Abs(amount))} {(amount > 0 ? Texts.Tr("Dr") : Texts.Tr("Cr"))}";

    public static string Money(double amount) => (amount < 0 ? "-₹" : "₹") + Number(Math.Abs(amount));

    public static string Quantity(double quantity) => quantity.ToString("0.###", CultureInfo.InvariantCulture);

    /// <summary>Dates are stored in UTC; a bill made after midnight in India must show that day.</summary>
    public static string Date(DateTimeOffset date) => date.ToOffset(IndiaOffset).ToString("dd/MM/yyyy", CultureInfo.InvariantCulture);

    /// <summary>A plain day such as an expiry date: its first 10 characters, never moved to another time zone.</summary>
    public static string Date(string? day) => Day(day)?.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) ?? "";

    public static DateOnly? Day(string? day) => day is { Length: >= 10 } ? DateOnly.ParseExact(day[..10], "yyyy-MM-dd", CultureInfo.InvariantCulture) : null;

    public static DateOnly Day(DateTimeOffset time) => DateOnly.FromDateTime(time.ToOffset(IndiaOffset).DateTime);

    public static DateOnly Today => Day(DateTimeOffset.UtcNow);

    public static string Time(DateTimeOffset time) => time.ToOffset(IndiaOffset).ToString("dd/MM/yyyy HH:mm:ss", CultureInfo.InvariantCulture);

    /// <summary>For when something was saved or sent.</summary>
    public static string Minute(DateTimeOffset time) => time.ToOffset(IndiaOffset).ToString("dd/MM/yyyy HH:mm", CultureInfo.InvariantCulture);

    /// <summary>A time as the server writes it in reports: in UTC, with or without saying so.</summary>
    public static DateTimeOffset Moment(string time) => DateTimeOffset.Parse(time, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal);

    /// <summary>The last second of a day in India, in UTC.</summary>
    public static string LastSecond(DateOnly day) =>
        new DateTimeOffset(day.ToDateTime(new TimeOnly(23, 59, 59)), IndiaOffset).UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    /// <summary>A day in India as the server wants it: the UTC time at which it begins.</summary>
    public static string Midnight(DateOnly day) =>
        new DateTimeOffset(day.ToDateTime(TimeOnly.MinValue), IndiaOffset).UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    public static string? Plain(DateOnly? day) => day?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>A number as the user would type it.</summary>
    public static string Input(double? number) => number?.ToString("0.####", CultureInfo.InvariantCulture) ?? "";

    public static string Month(int year, int month) => new DateTime(year, month, 1).ToString("MMMM yyyy", Texts.IsHindi ? Hindi : India);

    public static string MonthOnly(int month) => new DateTime(2000, month, 1).ToString("MMMM", Texts.IsHindi ? Hindi : India);

    public static readonly string[] Genders = ["male", "female", "other"];

    public static string Gender(string gender) => gender switch { "male" => Texts.Tr("Male"), "female" => Texts.Tr("Female"), "other" => Texts.Tr("Other"), _ => gender };

    public static readonly string[] EmploymentTypes = ["permanent", "contract", "part_time"];

    public static string EmploymentType(string type) => type switch { "permanent" => Texts.Tr("Permanent"), "contract" => Texts.Tr("Contract"), "part_time" => Texts.Tr("Part time"), _ => type };

    public static string Status(string? status) => status switch
    {
        "draft" => Texts.Tr("Draft"),
        "confirmed" => Texts.Tr("Confirmed"),
        "partially_received" => Texts.Tr("Partially received"),
        "received" => Texts.Tr("Received"),
        "cancelled" => Texts.Tr("Cancelled"),
        "approved" => Texts.Tr("Approved"),
        "paid" => Texts.Tr("Paid"),
        _ => status ?? "",
    };

    public static readonly string[] VoucherTypes = ["contra", "payment", "receipt", "journal", "sales", "purchase", "payroll"];

    public static string VoucherType(string type) => type switch
    {
        "contra" => Texts.Tr("Contra"),
        "payment" => Texts.Tr("Payment"),
        "receipt" => Texts.Tr("Receipt"),
        "journal" => Texts.Tr("Journal"),
        "sales" => Texts.Tr("Sales"),
        "purchase" => Texts.Tr("Purchase"),
        "payroll" => Texts.Tr("Payroll"),
        _ => type,
    };

    public static readonly string[] PaymentModes = ["cash", "bank", "cheque", "upi", "other"];

    public static string PaymentMode(string mode) => mode switch
    {
        "cash" => Texts.Tr("Cash"),
        "bank" => Texts.Tr("Bank"),
        "cheque" => Texts.Tr("Cheque"),
        "upi" => Texts.Tr("UPI"),
        "other" => Texts.Tr("Other"),
        _ => mode,
    };

    public static readonly string[] AccountTypes = ["asset", "liability", "equity", "income", "expense"];

    public static string AccountType(string type) => type switch
    {
        "asset" => Texts.Tr("Assets"),
        "liability" => Texts.Tr("Liabilities"),
        "equity" => Texts.Tr("Equity"),
        "income" => Texts.Tr("Income"),
        "expense" => Texts.Tr("Expenses"),
        _ => type,
    };

    public static readonly string[] AuditEvents = ["created", "updated", "deleted"];

    public static string AuditEvent(string? name) => name switch
    {
        "created" => Texts.Tr("Created"),
        "updated" => Texts.Tr("Updated"),
        "deleted" => Texts.Tr("Deleted"),
        _ => name ?? "",
    };

    public static readonly string[] MovementTypes = ["opening", "purchase", "purchase_reversal", "sale", "sale_reversal", "adjustment", "transfer_in", "transfer_out"];

    public static string MovementType(string type) => type switch
    {
        "opening" => Texts.Tr("Opening stock"),
        "purchase" => Texts.Tr("Purchase"),
        "purchase_reversal" => Texts.Tr("Purchase cancelled"),
        "sale" => Texts.Tr("Sale"),
        "sale_reversal" => Texts.Tr("Sale cancelled"),
        "adjustment" => Texts.Tr("Adjustment"),
        "transfer_in" => Texts.Tr("Transfer in"),
        "transfer_out" => Texts.Tr("Transfer out"),
        _ => type,
    };
}
