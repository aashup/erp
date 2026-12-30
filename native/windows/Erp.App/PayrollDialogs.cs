using System.Diagnostics;
using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

static class PayrollDialogs
{
    // Departments, designations and components

    public static Task Department(ErpSession erp, Department? editing)
    {
        var (name, active) = (editing?.Name ?? "", editing?.IsActive ?? true);
        var fields = Ui.Column(12, Field.Text(Tr("Name"), name, t => name = t), Field.Check(Tr("Active"), active, on => active = on));
        return new FormDialog(erp, editing == null ? Tr("New department") : Tr("Edit department"), fields, () => erp.SaveDepartment(editing, name, active), online: true).Show();
    }

    public static Task Designation(ErpSession erp, Designation? editing, List<Department> departments)
    {
        var (name, departmentId, active) = (editing?.Name ?? "", editing?.Department?.Id, editing?.IsActive ?? true);
        var fields = Ui.Column(12, Field.Text(Tr("Name"), name, t => name = t),
            Office(Tr("Department"), departments.Select(d => (d.Id, d.Name, d.IsActive)), editing?.Department, id => departmentId = id), Field.Check(Tr("Active"), active, on => active = on));
        return new FormDialog(erp, editing == null ? Tr("New designation") : Tr("Edit designation"), fields, () => erp.SaveDesignation(editing, name, departmentId, active), online: true).Show();
    }

    /// <summary>None, the active ones, and the one chosen before.</summary>
    static ComboBox Office(string name, IEnumerable<(string Id, string Name, bool IsActive)> all, ItemName? own, Action<string?> changed)
    {
        var offered = all.Where(o => o.IsActive || o.Id == own?.Id).Select(o => ((string?)o.Id, o.Name)).ToList();
        if (own != null && !offered.Exists(o => o.Item1 == own.Id)) offered.Add((own.Id, own.Name));
        return Field.Choice(name, offered.Prepend((null, Tr("None"))), own?.Id, changed);
    }

    public static Task Component(ErpSession erp, SalaryComponent? editing)
    {
        var (name, type, active) = (editing?.Name ?? "", editing?.Type ?? "earning", editing?.IsActive ?? true);
        var fields = Ui.Column(12, Field.Text(Tr("Name"), name, t => name = t), Field.Choice(Tr("Type"), [("earning", Tr("Earning")), ("deduction", Tr("Deduction"))], type, t => type = t));
        if (editing != null) fields.Children.Add(Field.Check(Tr("Active"), active, on => active = on));
        return new FormDialog(erp, editing == null ? Tr("New component") : Tr("Edit component"), fields, () => erp.SaveComponent(editing, name, type, active), online: true).Show();
    }

    public static Task Split(ErpSession erp, SalarySetup setup)
    {
        var form = new SplitForm(setup);
        var sum = Ui.Text("", "BodyStrong");
        void ShowSum() => sum.Text = $"{Tr("Total")}: {Format.Quantity(form.Sum)}%";
        var fields = Ui.Column(12, Ui.Text(Tr("Used when a total gross salary is entered for an employee."), faint: true), Pairs(form.Lines.Select(l => Field.Text(l.Name + " %", l.Text, t =>
        {
            l.Text = t;
            ShowSum();
        }))), sum);
        ShowSum();
        return new FormDialog(erp, Tr("Salary split"), fields, () => erp.SaveSplit(form), online: true).Show();
    }

    /// <summary>Fields in two columns.</summary>
    static StackPanel Pairs(IEnumerable<FrameworkElement> fields) => Ui.Column(12, [.. fields.Chunk(2).Select(pair => Ui.Columns("* *", pair))]);

    // Employees

    public static Task Employee(ErpSession erp, Employee? editing, Offices offices)
    {
        var form = new EmployeeForm(editing);
        static TextBlock Head(string text) => Ui.Text(text, "BodyStrong");
        var fields = Ui.Column(12,
            Head(Tr("Personal details")),
            Pairs([
                Field.Text(Tr("Name"), form.Name, t => form.Name = t),
                Field.Choice(Tr("Gender"), Format.Genders.Select(g => ((string?)g, Format.Gender(g))).Prepend((null, Tr("None"))), form.Gender, g => form.Gender = g),
                Field.Day(Tr("Date of birth"), form.Born, d => form.Born = d),
                Field.Text(Tr("Phone"), form.Phone, t => form.Phone = t),
                Field.Text(Tr("Email"), form.Email, t => form.Email = t),
                Field.Text(Tr("Address"), form.Address, t => form.Address = t),
                Field.Text(Tr("City"), form.City, t => form.City = t),
                Field.Text(Tr("State"), form.State, t => form.State = t),
            ]),
            Head(Tr("Work")),
            Pairs([
                Field.Day(Tr("Joining date"), form.Joined, d => form.Joined = d),
                Field.Choice(Tr("Employment type"), Format.EmploymentTypes.Select(t => (t, Format.EmploymentType(t))), form.EmploymentType, t => form.EmploymentType = t),
                Office(Tr("Department"), offices.Departments.Select(d => (d.Id, d.Name, d.IsActive)), editing?.Department, id => form.DepartmentId = id),
                Office(Tr("Designation"), offices.Designations.Select(d => (d.Id, d.Name, d.IsActive)), editing?.Designation, id => form.DesignationId = id),
            ]),
            Head(Tr("Bank account")),
            Pairs([
                Field.Text(Tr("Account holder"), form.AccountName, t => form.AccountName = t),
                Field.Text(Tr("Account number"), form.AccountNumber, t => form.AccountNumber = t),
                Field.Text(Tr("IFSC"), form.Ifsc, t => form.Ifsc = t),
                Field.Text(Tr("Bank name"), form.BankName, t => form.BankName = t),
            ]),
            Head(Tr("Tax and insurance")),
            Pairs([
                Field.Check(Tr("PF applies"), form.HasPf, on => form.HasPf = on),
                Field.Check(Tr("ESI applies"), form.HasEsi, on => form.HasEsi = on),
                Field.Text(Tr("PF number"), form.PfNumber, t => form.PfNumber = t),
                Field.Text(Tr("ESI number"), form.EsiNumber, t => form.EsiNumber = t),
                Field.Text(Tr("PAN"), form.Pan, t => form.Pan = t),
            ]));
        if (editing != null) fields.Children.Add(Field.Check(Tr("Active"), form.IsActive, on => form.IsActive = on));
        var canSave = erp.Has(editing == null ? "payroll.create" : "payroll.edit");
        var title = editing == null ? Tr("New employee") : canSave ? Tr("Edit employee") : editing.Name;
        return new FormDialog(erp, title, fields, () => erp.SaveEmployee(form), online: true, width: 640, canSave: canSave).Show();
    }

    public static async Task Salary(ErpSession erp, Employee employee)
    {
        var form = new SalaryForm(employee, (await erp.SalarySetup()).Value);
        var canSave = erp.Has("payroll.edit");
        TextBlock gross = Ui.Text("", "BodyStrong"), deductions = Ui.Text("", "BodyStrong");
        void ShowSums()
        {
            gross.Text = $"{Tr("Gross salary")}: {Format.Money(form.Gross)}";
            deductions.Text = $"{Tr("Fixed deductions")}: {Format.Money(form.FixedDeductions)}";
        }
        var boxes = form.Lines.ToDictionary(l => l, l => Field.Text(l.Name, l.Text, t =>
        {
            l.Text = t;
            ShowSums();
        }));
        StackPanel Part(bool earnings) => Pairs(form.Lines.Where(l => l.IsEarning == earnings).Select(l => boxes[l]));

        var fields = Ui.Column(12, Field.Day(Tr("Effective from"), form.From, d => form.From = d));
        if (form.HasSplit && canSave)
        {
            fields.Children.Add(Field.Text(Tr("Total gross"), "", t =>
            {
                if (!form.Fill(t)) return;
                foreach (var (line, box) in boxes) box.Text = line.Text;
            }));
            fields.Children.Add(Ui.Text(Tr("Fills the earnings by the salary split."), "Caption", faint: true));
        }
        foreach (var part in new UIElement[] { Ui.Text(Tr("Earnings"), "BodyStrong"), Part(true), gross, Ui.Text(Tr("Deductions"), "BodyStrong"), Part(false), deductions }) fields.Children.Add(part);
        ShowSums();
        await new FormDialog(erp, $"{Tr("Salary")} · {employee.Name}", fields, () => erp.SaveSalary(form), online: true, width: 520, canSave: canSave).Show();
    }

    public static async Task Advances(ErpSession erp, Employee employee)
    {
        var (advances, savedAt) = await erp.Advances(employee);
        var table = new Table<AdvanceVoucher>(
        [
            new(Tr("Voucher"), "120", v => v.VoucherNumber), new(Tr("Date"), "100", v => Format.Date(v.VoucherDate)), new(Tr("Narration"), "*", v => v.Narration ?? ""), new(Tr("Amount"), "130", v => Format.Number(v.Amount), true),
        ], Tr("No advances yet"), erp.Has("accounting.view") ? v => Ui.Leave(() => VoucherDialogs.Open(erp, v.Id)) : null);
        table.Show(advances.Vouchers);
        table.View.MaxHeight = 420;
        List<UIElement> content = [Ui.Text($"{Tr("Outstanding advance")}: {Format.Money(advances.Outstanding)}", "Subtitle"), Ui.Text(Tr("Advances are not taken off the salary automatically."), faint: true), table.View];
        if (savedAt is { } at) content.Insert(0, Ui.Text(Tr("Offline: saved {time}", ("time", at.ToLocalTime().ToString("g")))));
        await DetailsDialog.Show(erp, $"{Tr("Advances")} · {employee.Name}", [.. content], erp.Has("payroll.edit") ? (Tr("Pay advance"), () => PayAdvance(erp, employee)) : null);
    }

    static Task PayAdvance(ErpSession erp, Employee employee)
    {
        var form = new AdvanceForm();
        var fields = Ui.Column(12, Ui.Text(employee.Name, "BodyStrong"), PaidFrom(erp, l => form.Ledger = l),
            Ui.Columns("* *", Field.Text(Tr("Amount"), "", t => form.Amount = t), Field.Day(Tr("Date"), form.Date, d => form.Date = d)), Field.Text(Tr("Description"), "", t => form.Description = t));
        return new FormDialog(erp, Tr("Pay advance"), fields, () => erp.PayAdvance(employee, form), online: true).Show();
    }

    static StackPanel PaidFrom(ErpSession erp, Action<Ledger> chosen) => Ui.Column(4, Ui.Text(Tr("Payment from")), VoucherDialogs.Choice(erp, null, true, chosen));

    // Payroll runs

    /// <summary>Returns the id of the new run, or null.</summary>
    public static async Task<string?> Generate(ErpSession erp)
    {
        var staff = (await erp.Staff()).Value;
        var form = new PayrollForm();
        string? id = null;
        var fields = Ui.Column(12,
            Ui.Columns("* 100 130", Field.Choice(Tr("Month"), Enumerable.Range(1, 12).Select(m => (m, Format.MonthOnly(m))), form.Month, m => form.Month = m),
                Field.Text(Tr("Year"), form.Year, t => form.Year = t), Field.Text(Tr("Working days"), form.WorkingDays, t => form.WorkingDays = t)),
            Field.Text(Tr("Notes"), "", t => form.Notes = t));
        if (!staff.HasSalaries) fields.Children.Add(Warning(Tr("No employee has a salary yet.")));
        else if (staff.WithoutSalary is { Count: > 0 } left) fields.Children.Add(Warning(Tr("Left out, because they have no salary: {names}", ("names", string.Join(", ", left.Select(e => e.Name))))));
        await new FormDialog(erp, Tr("Generate payroll"), fields, async () => id = await erp.GeneratePayroll(form, staff), online: true, button: Tr("Generate")).Show();
        return id;
    }

    static TextBlock Warning(string message)
    {
        var text = Ui.Text(message);
        text.Foreground = Ui.Warning;
        return text;
    }

    public static async Task PresentDays(ErpSession erp, PayrollRun run, PayrollEntry[] entries)
    {
        if (entries.Length == 0) throw new FormException(Tr("Choose at least one employee."));
        var days = (entries.Length == 1 ? entries[0].PresentDays : run.WorkingDays).ToString();
        var fields = Ui.Column(12, Ui.Text(entries.Length == 1 ? entries[0].Name : Tr("{count} selected", ("count", entries.Length))), Field.Text(Tr("Present days"), days, t => days = t));
        await new FormDialog(erp, Tr("Set present days"), fields, () => erp.SetPresentDays(run, entries, days), online: true).Show();
    }

    /// <summary>The dialog is also the confirmation: the question with the sum stands above its button.</summary>
    public static async Task Pay(ErpSession erp, PayrollRun run, PayrollEntry[] entries)
    {
        if (entries.Length == 0) throw new FormException(Tr("Choose at least one employee."));
        Ledger? ledger = null;
        var question = Tr("Mark {count} salaries as paid? Total: {amount}. The voucher is dated today.", ("count", entries.Length), ("amount", Format.Money(entries.Sum(e => e.NetSalary))));
        await new FormDialog(erp, Tr("Pay salaries"), Ui.Column(12, Ui.Text(question), PaidFrom(erp, l => ledger = l)), () => erp.PaySalaries(run, entries, ledger), online: true, button: Tr("Mark as paid")).Show();
    }

    public static async Task Payslip(ErpSession erp, PayrollRun run, PayrollEntry entry)
    {
        var pdf = await erp.Payslip(run, entry);
        // A new folder each time: a PDF program can hold on to the file it shows
        var path = Path.Combine(Directory.CreateTempSubdirectory("erp-payslip-").FullName, run.PayslipName(entry));
        await File.WriteAllBytesAsync(path, pdf);
        Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
    }
}
