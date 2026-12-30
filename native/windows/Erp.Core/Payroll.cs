using System.Text.Json;
using static Erp.Core.Texts;

namespace Erp.Core;

// Answers of the server

public record Department(string Id, string Name, bool IsActive);

/// <param name="Department">Null when there is none, or it is gone.</param>
public record Designation(string Id, string Name, bool IsActive, ItemName? Department);

public record SalaryComponent(string Id, string Name, string Type, bool IsActive);

/// <summary>A component as it was when the salary was saved.</summary>
public record ComponentAmount(string DefinitionId, string Name, string Type, double Amount);

public record Salary(
    DateTimeOffset? EffectiveFrom, double Basic, double Hra, double Da, double Conveyance, double Medical, double SpecialAllowance,
    double ProfessionalTax, double TdsAmount, ComponentAmount[]? CustomComponents)
{
    public double Gross => Money.Sum([Basic, Hra, Da, Conveyance, Medical, SpecialAllowance, .. (CustomComponents ?? []).Where(c => c.Type == "earning").Select(c => c.Amount)]);
}

public record Employee(
    string Id, string? EmployeeCode, string Name, string? Gender, DateTimeOffset? DateOfBirth, string? Phone, string? Email, string? Address, string? City, string? State,
    ItemName? Department, ItemName? Designation, DateTimeOffset? JoiningDate, string? EmploymentType,
    string? BankAccountName, string? BankAccountNo, string? BankIfsc, string? BankName, string? Pan, string? PfNumber, string? EsiNumber,
    bool IsPfApplicable, bool IsEsiApplicable, bool IsActive, Salary? SalaryStructure);

public record VoucherNumber(string Id, [property: System.Text.Json.Serialization.JsonPropertyName("voucher_number")] string Number);

public record PayrollEntry(
    string Id, string EmployeeId, Employee? Employee, int PresentDays, double GrossSalary, double PfEmployee, double EsiEmployee, double ProfessionalTax, double Tds,
    double TotalDeductions, double NetSalary, double PfEmployer, double EsiEmployer, ComponentAmount[]? CustomComponents, bool IsPaid, VoucherNumber? PaymentVoucher)
{
    public string Name => Employee?.Name ?? Tr("Deleted employee");
    public double OtherDeductions => Money.Sum((CustomComponents ?? []).Where(c => c.Type != "earning").Select(c => c.Amount));
    public bool CanBePaid => !IsPaid && Money.Paise(NetSalary) >= 0;
}

/// <param name="Entries">Only in the answer for one run.</param>
public record PayrollRun(
    string Id, int Month, int Year, int WorkingDays, string Status, double TotalGross, double TotalDeductions, double TotalNet, double TotalPfEmployer, double TotalEsiEmployer,
    string? Notes, VoucherNumber? Voucher, PayrollEntry[]? Entries)
{
    public string MonthName => Format.Month(Year, Month);
    public bool IsDraft => Status == "draft";

    /// <summary>A file name for the payslip, whatever characters the employee's name has.</summary>
    public string PayslipName(PayrollEntry entry)
    {
        var name = string.Concat(entry.Name.Select(c => char.IsControl(c) || "<>:\"/\\|?*".Contains(c) ? '_' : c)).Trim();
        return $"Payslip-{(name.Length > 60 ? name[..60] : name)}-{Year}-{Month:00}.pdf";
    }

    public string ApprovalQuestion => Tr("Approve payroll for {month}? Net salary: {amount}. The voucher is dated the first of the month.", ("month", MonthName), ("amount", Format.Money(TotalNet)));
}

public record AdvanceVoucher(string Id, string VoucherNumber, DateTimeOffset VoucherDate, string? Narration, double Amount);

public record Advances(double Outstanding, AdvanceVoucher[] Vouchers);

// What the pages show

public record Offices(List<Department> Departments, List<Designation> Designations);

public record Staff(List<Employee> Employees, Offices Offices)
{
    /// <param name="departmentId">Null for all.</param>
    /// <param name="active">Null for both.</param>
    public List<Employee> Find(string text, string? departmentId, bool? active)
    {
        var wanted = text.Trim();
        bool Has(string? field) => field?.Contains(wanted, StringComparison.CurrentCultureIgnoreCase) == true;
        return [.. Employees.Where(e => (departmentId == null || e.Department?.Id == departmentId) && (active == null || e.IsActive == active)
            && (wanted == "" || Has(e.Name) || Has(e.EmployeeCode) || Has(e.Phone)))];
    }

    /// <summary>Active employees that a new payroll leaves out.</summary>
    public List<Employee> WithoutSalary => [.. Employees.Where(e => e.IsActive && e.SalaryStructure == null)];

    public bool HasSalaries => Employees.Any(e => e.IsActive && e.SalaryStructure != null);
}

/// <param name="Split">Percentages by the name of a fixed earning or the id of a component; empty when none is set.</param>
public record SalarySetup(List<SalaryComponent> Components, Dictionary<string, double> Split)
{
    internal static Dictionary<string, double> ReadSplit(JsonElement settings)
    {
        if (settings.ValueKind != JsonValueKind.Object || !settings.TryGetProperty("salary_distribution_percentages", out var split)) return [];
        try { return (Json.Read<Dictionary<string, double>?>(split.ToString()) ?? []).Where(p => p.Value > 0).ToDictionary(); }
        catch (JsonException) { return []; }
    }
}
