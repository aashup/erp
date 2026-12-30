using static Erp.Core.Texts;

namespace Erp.Core;

public sealed class EmployeeForm(Employee? editing)
{
    public Employee? Editing => editing;
    public string Name { get; set; } = editing?.Name ?? "";
    public string? Gender { get; set; } = editing?.Gender;
    public DateOnly? Born { get; set; } = Day(editing?.DateOfBirth);
    public string Phone { get; set; } = editing?.Phone ?? "";
    public string Email { get; set; } = editing?.Email ?? "";
    public string Address { get; set; } = editing?.Address ?? "";
    public string City { get; set; } = editing?.City ?? "";
    public string State { get; set; } = editing?.State ?? "";
    // From the names in the answer, not from its ids: those can be of deleted ones
    public string? DepartmentId { get; set; } = editing?.Department?.Id;
    public string? DesignationId { get; set; } = editing?.Designation?.Id;
    public DateOnly? Joined { get; set; } = editing == null ? Format.Today : Day(editing.JoiningDate);
    public string EmploymentType { get; set; } = editing?.EmploymentType ?? "permanent";
    public string AccountName { get; set; } = editing?.BankAccountName ?? "";
    public string AccountNumber { get; set; } = editing?.BankAccountNo ?? "";
    public string Ifsc { get; set; } = editing?.BankIfsc ?? "";
    public string BankName { get; set; } = editing?.BankName ?? "";
    public string Pan { get; set; } = editing?.Pan ?? "";
    public string PfNumber { get; set; } = editing?.PfNumber ?? "";
    public string EsiNumber { get; set; } = editing?.EsiNumber ?? "";
    public bool HasPf { get; set; } = editing?.IsPfApplicable ?? true;
    public bool HasEsi { get; set; } = editing?.IsEsiApplicable ?? true;
    public bool IsActive { get; set; } = editing?.IsActive ?? true;

    static DateOnly? Day(DateTimeOffset? time) => time is { } at ? Format.Day(at) : null;

    public string Body()
    {
        var body = new Dictionary<string, object?>
        {
            ["name"] = Read.Required(Tr("Name"), Name),
            ["joining_date"] = Read.Required(Tr("Joining date"), Format.Plain(Joined)),
            ["gender"] = Gender, ["date_of_birth"] = Format.Plain(Born),
            ["phone"] = Read.Text(Phone), ["email"] = Read.Text(Email), ["address"] = Read.Text(Address), ["city"] = Read.Text(City), ["state"] = Read.Text(State),
            ["department_id"] = DepartmentId, ["designation_id"] = DesignationId, ["employment_type"] = EmploymentType,
            ["bank_account_name"] = Read.Text(AccountName), ["bank_account_no"] = Read.Text(AccountNumber), ["bank_ifsc"] = Read.Text(Ifsc), ["bank_name"] = Read.Text(BankName),
            ["pan"] = Read.Text(Pan), ["pf_number"] = Read.Text(PfNumber), ["esi_number"] = Read.Text(EsiNumber),
            ["is_pf_applicable"] = HasPf, ["is_esi_applicable"] = HasEsi,
        };
        if (editing != null) body["is_active"] = IsActive;
        return Json.Write(body);
    }
}

/// <summary>The parts of every salary, by their names on the server.</summary>
static class SalaryParts
{
    public static (string Key, string Name)[] Earnings =>
    [
        ("basic", Tr("Basic")), ("hra", Tr("HRA")), ("da", Tr("DA")), ("conveyance", Tr("Conveyance")), ("medical", Tr("Medical")), ("special_allowance", Tr("Special allowance")),
    ];
}

/// <param name="component">The part is a salary component, not a field of its own.</param>
/// <param name="highest">What fits in the server's database.</param>
public sealed class SalaryLine(string key, string name, bool isEarning, bool component, double highest, double amount)
{
    public string Key => key;
    public string Name => name;
    public bool IsEarning => isEarning;
    public bool IsComponent => component;
    public string Text { get; set; } = amount == 0 ? "" : Format.Input(amount);

    internal double Typed
    {
        get
        {
            try { return Read.Amount("", Text); }
            catch (FormException) { return 0; }
        }
    }

    internal double Amount()
    {
        var typed = Read.Amount(name, Text);
        if (key == "basic") Read.Above0(name, Text == "" ? "0" : Text, 0.01);
        return typed <= highest ? typed : throw new FormException(Tr("{field} can be at most {high}.", ("field", name), ("high", Format.Number(highest))));
    }
}

/// <summary>The salary of an employee. Saving replaces the one before.</summary>
public sealed class SalaryForm
{
    const double Highest = 9999999999.99;
    readonly Dictionary<string, double> split;

    public Employee Employee { get; }
    public DateOnly? From { get; set; }
    public List<SalaryLine> Lines { get; }
    public bool HasSplit => split.Count > 0;

    public SalaryForm(Employee employee, SalarySetup setup)
    {
        (Employee, split) = (employee, setup.Split);
        var salary = employee.SalaryStructure;
        From = Format.Today;
        double[] fixedParts = salary == null ? new double[6] : [salary.Basic, salary.Hra, salary.Da, salary.Conveyance, salary.Medical, salary.SpecialAllowance];

        var saved = (salary?.CustomComponents ?? []).DistinctBy(c => c.DefinitionId).ToDictionary(c => c.DefinitionId);
        var known = setup.Components.Select(c => c.Id).ToHashSet();
        // Those that are gone still belong to this salary
        var components = setup.Components.Where(c => c.IsActive || saved.ContainsKey(c.Id)).Select(c => (c.Id, c.Name, c.Type))
            .Concat(saved.Values.Where(c => !known.Contains(c.DefinitionId)).Select(c => (Id: c.DefinitionId, c.Name, c.Type)))
            .Select(c => new SalaryLine(c.Id, c.Name, c.Type == "earning", true, Highest, saved.GetValueOrDefault(c.Id)?.Amount ?? 0)).ToList();
        Lines =
        [
            .. SalaryParts.Earnings.Select((p, i) => new SalaryLine(p.Key, p.Name, true, false, Highest, fixedParts[i])),
            .. components.Where(c => c.IsEarning),
            new("professional_tax", Tr("Professional tax"), false, false, 999999.99, salary?.ProfessionalTax ?? 0),
            new("tds_amount", Tr("TDS"), false, false, 99999999.99, salary?.TdsAmount ?? 0),
            .. components.Where(c => !c.IsEarning),
        ];
    }

    // For showing while typing: what is not a number counts as 0

    public double Gross => Money.Sum(Lines.Where(l => l.IsEarning).Select(l => l.Typed));
    public double FixedDeductions => Money.Sum(Lines.Where(l => !l.IsEarning).Select(l => l.Typed));

    /// <summary>Gives every earning its part of the total. Does nothing while no amount is typed.</summary>
    public bool Fill(string total)
    {
        double amount;
        try { amount = Read.Amount("", total); }
        catch (FormException) { return false; }
        if (amount == 0 || !HasSplit) return false;
        foreach (var line in Lines.Where(l => l.IsEarning)) line.Text = Format.Input(Money.Round(amount * split.GetValueOrDefault(line.Key) / 100));
        return true;
    }

    public string Body()
    {
        var body = new Dictionary<string, object?> { ["effective_from"] = Read.Required(Tr("Effective from"), Format.Plain(From)) };
        // Always numbers, never null
        foreach (var line in Lines.Where(l => !l.IsComponent)) body[line.Key] = line.Amount();
        var components = Lines.Where(l => l.IsComponent).Select(l => new ComponentAmount(l.Key, l.Name, l.IsEarning ? "earning" : "deduction", l.Amount())).Where(c => c.Amount > 0).ToArray();
        body["custom_components"] = components.Length == 0 ? null : components;
        return Json.Write(body);
    }
}

public sealed class SplitLine(string key, string name, double percent)
{
    public string Key => key;
    public string Name => name;
    public string Text { get; set; } = percent == 0 ? "" : Format.Input(percent);
}

/// <summary>How a total gross salary is divided.</summary>
public sealed class SplitForm(SalarySetup setup)
{
    public List<SplitLine> Lines { get; } =
    [
        .. SalaryParts.Earnings.Concat(setup.Components.Where(c => c.IsActive && c.Type == "earning").Select(c => (c.Id, c.Name)))
            .Select(p => new SplitLine(p.Item1, p.Item2, setup.Split.GetValueOrDefault(p.Item1))),
    ];

    /// <summary>For showing while typing: what is not a number counts as 0.</summary>
    public double Sum => Money.Sum(Lines.Select(l =>
    {
        try { return Read.Amount("", l.Text); }
        catch (FormException) { return 0; }
    }));

    public string Body()
    {
        var percentages = Lines.ToDictionary(l => l.Key, l => Read.Amount(l.Name, l.Text));
        // In hundredths, because sums such as 33.33 + 66.67 are not exact
        if (percentages.Values.Sum(Money.Paise) != 10000) throw new FormException(Tr("The split must add up to 100%."));
        var text = Json.Write(percentages.Where(p => p.Value > 0).ToDictionary());
        return Json.Write(new { Settings = new { SalaryDistributionPercentages = text } });
    }
}

public sealed class AdvanceForm
{
    public Ledger? Ledger { get; set; }
    public string Amount { get; set; } = "";
    public DateOnly? Date { get; set; } = Format.Today;
    public string Description { get; set; } = "";

    public string Body(Accounts accounts)
    {
        if (Ledger == null || !accounts.IsCashOrBank(Ledger)) throw new FormException(Tr("Choose a cash or bank ledger."));
        Read.Above0(Tr("Amount"), Amount, 0.01);
        var amount = Read.Amount(Tr("Amount"), Amount);
        if (Date is not { } date) throw new FormException(Tr("{field} is required.", ("field", Tr("Date"))));
        if (accounts.YearOf(date) == null) throw new FormException(Tr("No financial year covers this date."));
        return Json.Write(new { PaymentLedgerId = Ledger.Id, Amount = amount, AdvanceDate = Format.Midnight(date), Description = Read.Text(Description) });
    }
}

public sealed class PayrollForm
{
    public int Month { get; set; } = Format.Today.Month;
    public string Year { get; set; } = Format.Today.Year.ToString();
    public string WorkingDays { get; set; } = "26";
    public string Notes { get; set; } = "";

    public string Body(Accounts accounts)
    {
        var year = Read.Whole(Tr("Year"), Year, 2000, 2100);
        var days = Read.Whole(Tr("Working days"), WorkingDays, 1, 31);
        if (accounts.YearOf(new(year, Month, 1)) == null) throw new FormException(Tr("No financial year covers this date."));
        return Json.Write(new { Month, Year = year, WorkingDays = days, Notes = Read.Text(Notes) });
    }
}
