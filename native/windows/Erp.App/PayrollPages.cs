using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

static class PayrollPages
{
    static Column<T> Active<T>(Func<T, bool> isActive) => new(Tr("Status"), "90", x => isActive(x) ? Tr("Active") : Tr("Inactive"), false, x => isActive(x) ? null : Ui.Warning);

    /// <summary>Edit and delete, as far as they are allowed.</summary>
    static UIElement[] Actions(ErpSession erp, Func<Task> edit, string question, Func<Task> delete)
    {
        List<UIElement> buttons = [];
        if (erp.Has("payroll.edit")) buttons.Add(Ui.IconButton(Symbol.Edit, Tr("Edit"), () => Ui.Run(edit)));
        if (erp.Has("payroll.delete"))
        {
            var button = Ui.IconButton(Symbol.Delete, Tr("Delete"), () => Ui.Run(async () =>
            {
                if (await Ui.Confirm(Tr("Delete"), question, Tr("Delete"))) await delete();
            }));
            button.IsEnabled = erp.IsOnline;
            buttons.Add(button);
        }
        return [.. buttons];
    }

    static string Question(string name) => Tr("Delete {name}?", ("name", name));

    static void ShowOffline(ErpSession erp, TextBlock text) =>
        text.Visibility = erp.IsOnline || !(erp.Has("payroll.create") || erp.Has("payroll.edit") || erp.Has("payroll.delete")) ? Visibility.Collapsed : Visibility.Visible;

    // Employees

    public static IScreen Employees(ErpSession erp)
    {
        string? departmentId = null;
        bool? active = true;
        Staff? shown = null;
        var search = new TextBox { PlaceholderText = Tr("Search name, code or phone") };
        var offline = Ui.Offline();

        Task Edit(Employee? employee) => PayrollDialogs.Employee(erp, employee, shown?.Offices ?? new([], []));
        var table = new Table<Employee>(
        [
            new(Tr("Name"), "*", e => e.Name),
            new(Tr("Code"), "95", e => e.EmployeeCode ?? ""),
            new(Tr("Department"), "120", e => e.Department?.Name ?? ""),
            new(Tr("Designation"), "120", e => e.Designation?.Name ?? ""),
            new(Tr("Phone"), "105", e => e.Phone ?? ""),
            new(Tr("Joining date"), "90", e => e.JoiningDate is { } day ? Format.Date(day) : ""),
            new(Tr("Gross salary"), "115", e => e.SalaryStructure is { } salary ? Format.Number(salary.Gross) : Tr("No salary"), true, e => e.SalaryStructure == null ? Ui.Warning : null),
            Active<Employee>(e => e.IsActive),
        ], Tr("Nothing found"), e => Ui.Run(() => Edit(e)), e =>
        [
            Ui.IconButton(Symbol.Calculator, Tr("Salary"), () => Ui.Run(() => PayrollDialogs.Salary(erp, e))),
            Ui.IconButton(Symbol.Upload, Tr("Advances"), () => Ui.Run(() => PayrollDialogs.Advances(erp, e))),
            .. Actions(erp, () => Edit(e), Tr("Delete employee {name}? Old payroll runs and payslips stay.", ("name", e.Name)), () => erp.DeleteEmployee(e)),
        ], 190);

        void Show()
        {
            if (shown == null) table.Clear();
            else table.Show(shown.Find(search.Text, departmentId, active));
        }
        List<Department>? offered = null;
        var departments = new ContentControl { MinWidth = 150 };
        void ShowDepartments()
        {
            // The filter stays as it is while there is no answer
            if (shown == null && offered != null) return;
            var wanted = shown?.Offices.Departments ?? [];
            if (offered?.SequenceEqual(wanted) == true) return;
            offered = wanted;
            if (!wanted.Exists(d => d.Id == departmentId)) departmentId = null;
            departments.Content = Field.Choice(null, wanted.Select(d => ((string?)d.Id, d.Name)).Prepend((null, Tr("All departments"))), departmentId, id =>
            {
                departmentId = id;
                Show();
            });
        }
        ShowDepartments();
        var states = Field.Choice<bool?>(null, [(true, Tr("Active employees")), (false, Tr("Inactive employees")), (null, Tr("All employees"))], true, state =>
        {
            active = state;
            Show();
        });
        var loader = new Loader<Staff>(erp, erp.Staff, staff =>
        {
            shown = staff;
            ShowDepartments();
            Show();
        });
        var add = erp.Has("payroll.create") ? Ui.Button(Tr("New employee"), () => Edit(null), accent: true) : null;
        return new ListPage(Tr("Employees"), add, [search, departments, states, offline], Ui.Rows("auto *", loader.View, table.View), () =>
        {
            ShowOffline(erp, offline);
            Show();
            loader.Refresh();
        }, Show);
    }

    // Departments and designations

    public static IScreen Departments(ErpSession erp)
    {
        var offline = Ui.Offline();
        Offices? shown = null;
        var departments = new Table<Department>([new(Tr("Name"), "*", d => d.Name), Active<Department>(d => d.IsActive)], Tr("Nothing found"), null,
            d => Actions(erp, () => PayrollDialogs.Department(erp, d), Question(d.Name), () => erp.DeleteDepartment(d)), 96);
        var designations = new Table<Designation>([new(Tr("Name"), "*", d => d.Name), new(Tr("Department"), "*", d => d.Department?.Name ?? ""), Active<Designation>(d => d.IsActive)], Tr("Nothing found"), null,
            d => Actions(erp, () => PayrollDialogs.Designation(erp, d, shown?.Departments ?? []), Question(d.Name), () => erp.DeleteDesignation(d)), 96);
        void Show()
        {
            if (shown == null)
            {
                departments.Clear();
                designations.Clear();
                return;
            }
            departments.Show(shown.Departments);
            designations.Show(shown.Designations);
        }
        var loader = new Loader<Offices>(erp, erp.Offices, offices =>
        {
            shown = offices;
            Show();
        });

        Grid List(string title, string add, Func<Task> work, FrameworkElement table)
        {
            var head = Ui.Columns("* auto", Ui.Text(title, "Subtitle"));
            if (erp.Has("payroll.create"))
            {
                var button = Ui.Button(add, work);
                Grid.SetColumn(button, 1);
                head.Children.Add(button);
            }
            return Ui.Rows("auto *", head, table);
        }
        var left = List(Tr("Departments"), Tr("New department"), () => PayrollDialogs.Department(erp, null), departments.View);
        var right = List(Tr("Designations"), Tr("New designation"), () => PayrollDialogs.Designation(erp, null, shown?.Departments ?? []), designations.View);
        // The right one has a column more
        var both = Ui.Columns("2* 3*", left, right);
        both.ColumnSpacing = 16;
        left.VerticalAlignment = right.VerticalAlignment = VerticalAlignment.Stretch;
        return new ListPage(Tr("Departments"), null, [offline], Ui.Rows("auto *", loader.View, both), () =>
        {
            ShowOffline(erp, offline);
            Show();
            loader.Refresh();
        });
    }

    // Salary components

    public static IScreen Components(ErpSession erp)
    {
        var offline = Ui.Offline();
        SalarySetup? shown = null;
        var table = new Table<SalaryComponent>(
        [
            new(Tr("Name"), "*", c => c.Name), new(Tr("Type"), "120", c => c.Type == "earning" ? Tr("Earning") : Tr("Deduction")), Active<SalaryComponent>(c => c.IsActive),
        ], Tr("Nothing found"), null, c => Actions(erp, () => PayrollDialogs.Component(erp, c), Question(c.Name), () => erp.DeleteComponent(c)), 96);
        var split = Ui.Text("");
        var edit = Ui.Button(Tr("Edit"), () => shown == null ? Task.CompletedTask : PayrollDialogs.Split(erp, shown));
        void Show()
        {
            edit.Visibility = shown != null && erp.Has("payroll.edit") ? Visibility.Visible : Visibility.Collapsed;
            if (shown == null)
            {
                split.Text = "";
                table.Clear();
                return;
            }
            table.Show(shown.Components);
            var parts = new SplitForm(shown).Lines.Where(l => l.Text != "").Select(l => $"{l.Name} {l.Text}%").ToList();
            split.Text = parts.Count == 0 ? Tr("None") : string.Join(" · ", parts);
        }
        var loader = new Loader<SalarySetup>(erp, erp.SalarySetup, setup =>
        {
            shown = setup;
            Show();
        });
        var add = erp.Has("payroll.create") ? Ui.Button(Tr("New component"), () => PayrollDialogs.Component(erp, null), accent: true) : null;
        var below = Ui.Column(4, Ui.Text(Tr("Salary split"), "Subtitle"), Ui.Text(Tr("Used when a total gross salary is entered for an employee."), "Caption", faint: true), Ui.Columns("* auto", split, edit));
        return new ListPage(Tr("Salary Components"), add, [offline], Ui.Rows("auto * auto", loader.View, table.View, below), () =>
        {
            ShowOffline(erp, offline);
            Show();
            loader.Refresh();
        });
    }
}

/// <summary>The list of payroll runs, and one of them when it is opened.</summary>
sealed class PayrollRunsPage : IScreen
{
    readonly ErpSession erp;
    readonly ContentControl view = new() { HorizontalContentAlignment = HorizontalAlignment.Stretch, VerticalContentAlignment = VerticalAlignment.Stretch };
    IScreen current;

    public FrameworkElement View => view;

    public PayrollRunsPage(ErpSession erp)
    {
        this.erp = erp;
        view.Content = (current = List()).View;
    }

    public void Refresh() => current.Refresh();

    void Go(IScreen screen)
    {
        current = screen;
        view.Content = screen.View;
        screen.Refresh();
    }

    void Open(string id) => Go(new PayrollRunView(erp, id, () => Go(List())));

    IScreen List()
    {
        var offline = Ui.Offline();
        var table = new Table<PayrollRun>(
        [
            new(Tr("Month"), "*", r => r.MonthName),
            new(Tr("Status"), "120", r => Format.Status(r.Status)),
            new(Tr("Working days"), "120", r => r.WorkingDays.ToString(), true),
            new(Tr("Gross"), "140", r => Format.Number(r.TotalGross), true),
            new(Tr("Deductions"), "140", r => Format.Number(r.TotalDeductions), true),
            new(Tr("Net"), "140", r => Format.Number(r.TotalNet), true),
        ], Tr("Nothing found"), r => Open(r.Id));
        var loader = new Loader<List<PayrollRun>>(erp, erp.PayrollRuns, runs =>
        {
            if (runs == null) table.Clear();
            else table.Show(runs);
        });
        var add = erp.Has("payroll.create") ? Ui.Button(Tr("Generate payroll"), async () =>
        {
            if (await PayrollDialogs.Generate(erp) is { } id) Open(id);
        }, accent: true) : null;
        return new ListPage(Tr("Payroll Runs"), add, [offline], Ui.Rows("auto *", loader.View, table.View), () =>
        {
            offline.Visibility = erp.IsOnline || add == null ? Visibility.Collapsed : Visibility.Visible;
            loader.Refresh();
        });
    }
}

sealed class PayrollRunView : IScreen
{
    readonly ErpSession erp;
    readonly Action back;
    readonly Loader<PayrollRun> loader;
    readonly Table<PayrollEntry> table;
    readonly TextBlock title = Ui.Text("", "Title"), totals = Ui.Text(""), count = Ui.Text(""), offline = Ui.Offline();
    readonly CheckBox all;
    readonly StackPanel actions = Ui.Row(8), vouchers = Ui.Row(8);
    readonly HashSet<string> chosen = [];
    PayrollRun? run;

    public FrameworkElement View { get; }

    public PayrollRunView(ErpSession erp, string id, Action back)
    {
        (this.erp, this.back) = (erp, back);
        table = new(
        [
            new(Tr("Employee"), "*", e => e.Name),
            new(Tr("Present days"), "70", e => e.PresentDays.ToString(), true),
            new(Tr("Gross"), "95", e => Format.Number(e.GrossSalary), true),
            new(Tr("PF"), "80", e => Format.Blank(e.PfEmployee), true),
            new(Tr("ESI"), "75", e => Format.Blank(e.EsiEmployee), true),
            new(Tr("Professional tax"), "85", e => Format.Blank(e.ProfessionalTax), true),
            new(Tr("TDS"), "80", e => Format.Blank(e.Tds), true),
            new(Tr("Other deductions"), "90", e => Format.Blank(e.OtherDeductions), true),
            new(Tr("Deductions"), "90", e => Format.Number(e.TotalDeductions), true),
            new(Tr("Net"), "95", e => Format.Number(e.NetSalary), true, e => e.NetSalary < 0 ? Ui.Bad : null),
            new(Tr("Status"), "65", e => e.IsPaid ? Tr("Paid") : Tr("Unpaid"), false, e => e.IsPaid ? Ui.Good : null),
        ], Tr("Nothing found"), null, RowActions, 130);
        loader = new(erp, () => erp.PayrollRun(id), found =>
        {
            run = found;
            Show();
        });
        all = Field.Check(Tr("Select all"), false, on =>
        {
            chosen.Clear();
            if (on) chosen.UnionWith(Selectable.Select(e => e.Id));
            Show();
        });
        View = Ui.Rows("auto auto auto auto auto *", Ui.Columns("auto * auto", Ui.IconButton(Symbol.Back, Tr("Back"), back), title, actions), loader.View, totals, vouchers, Ui.Row(16, all, count, offline), table.View);
    }

    public void Refresh()
    {
        Show();
        loader.Refresh();
    }

    bool CanEdit => erp.Has("payroll.edit");

    /// <summary>In a draft for the present days, in an approved run for paying.</summary>
    IEnumerable<PayrollEntry> Selectable => !CanEdit || run?.Entries == null ? [] : run.Entries.Where(e => run.Status switch
    {
        // Nothing is known of an employee that is missing
        "draft" => e.Employee != null,
        "approved" => e.CanBePaid,
        _ => false,
    });

    PayrollEntry[] Chosen => [.. Selectable.Where(e => chosen.Contains(e.Id))];

    UIElement[] RowActions(PayrollEntry entry)
    {
        List<UIElement> buttons = [];
        if (Selectable.Contains(entry))
        {
            var box = Field.Check("", chosen.Contains(entry.Id), on =>
            {
                if (on) chosen.Add(entry.Id);
                else chosen.Remove(entry.Id);
                ShowCount();
            });
            Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(box, entry.Name);
            buttons.Add(box);
            if (run!.IsDraft) buttons.Add(NeedsConnection(Ui.IconButton(Symbol.Edit, Tr("Set present days"), () => Ui.Run(() => PayrollDialogs.PresentDays(erp, run, [entry])))));
        }
        // The server finds no payslip of a deleted employee
        if (entry.Employee != null) buttons.Add(NeedsConnection(Ui.IconButton(Symbol.Document, Tr("Payslip"), () => Ui.Run(() => PayrollDialogs.Payslip(erp, run!, entry)))));
        return [.. buttons];
    }

    Button NeedsConnection(Button button)
    {
        button.IsEnabled = erp.IsOnline;
        return button;
    }

    void ShowCount()
    {
        var (selectable, picked) = (Selectable.Count(), Chosen.Length);
        all.IsChecked = picked > 0 && picked == selectable;
        all.Visibility = count.Visibility = selectable > 0 ? Visibility.Visible : Visibility.Collapsed;
        count.Text = Tr("{count} selected", ("count", picked));
    }

    void Show()
    {
        offline.Visibility = erp.IsOnline ? Visibility.Collapsed : Visibility.Visible;
        actions.Children.Clear();
        vouchers.Children.Clear();
        ShowCount();
        if (run == null)
        {
            title.Text = totals.Text = "";
            table.Clear();
            return;
        }
        title.Text = $"{run.MonthName} · {Format.Status(run.Status)}";
        totals.Text = string.Join("   ", new[]
        {
            $"{Tr("Working days")}: {run.WorkingDays}", $"{Tr("Gross")}: {Format.Money(run.TotalGross)}", $"{Tr("Deductions")}: {Format.Money(run.TotalDeductions)}", $"{Tr("Net")}: {Format.Money(run.TotalNet)}",
            $"{Tr("Employer PF")}: {Format.Money(run.TotalPfEmployer)}", $"{Tr("Employer ESI")}: {Format.Money(run.TotalEsiEmployer)}",
        }) + (run.Notes is { Length: > 0 } notes ? $"\n{notes}" : "");

        void Add(string text, Func<Task> work, bool accent = false) => actions.Children.Add(NeedsConnection(Ui.Button(text, work, accent)));
        if (run.IsDraft && CanEdit)
        {
            Add(Tr("Set present days"), () => PayrollDialogs.PresentDays(erp, run, Chosen));
            Add(Tr("Approve"), Approve, accent: true);
        }
        if (run.IsDraft && erp.Has("payroll.delete")) Add(Tr("Delete"), Delete);
        if (run.Status == "approved" && CanEdit) Add(Tr("Pay salaries"), () => PayrollDialogs.Pay(erp, run, Chosen), accent: true);
        ShowVouchers(run);
        table.Show(run.Entries ?? []);
    }

    void ShowVouchers(PayrollRun of)
    {
        var payments = (of.Entries ?? []).Select(e => e.PaymentVoucher).OfType<VoucherNumber>().DistinctBy(v => v.Id).ToList();
        if (erp.Has("accounting.view"))
        {
            Func<Task> Open(VoucherNumber voucher) => () =>
            {
                VoucherDialogs.Open(erp, voucher.Id);
                return Task.CompletedTask;
            };
            if (of.Voucher is { } made) vouchers.Children.Add(Ui.Button($"{Tr("Payroll voucher")} {made.Number}", Open(made)));
            if (payments.Count > 0) vouchers.Children.Add(Ui.Menu(Tr("Payment vouchers"), [.. payments.Select(p => (p.Number, Open(p)))]));
        }
        else
        {
            if (of.Voucher is { } made) vouchers.Children.Add(Ui.Text($"{Tr("Payroll voucher")}: {made.Number}"));
            if (payments.Count > 0) vouchers.Children.Add(Ui.Text($"{Tr("Payment vouchers")}: {string.Join(", ", payments.Select(p => p.Number))}"));
        }
    }

    async Task Approve()
    {
        // The question must be about what the server has now, also right after a change of the days
        var (now, savedAt) = await erp.PayrollRun(run!.Id);
        if (savedAt != null) throw new UnreachableException();
        if (!await Ui.Confirm(Tr("Approve"), now.ApprovalQuestion, Tr("Approve"))) return;
        if (!await erp.ApprovePayroll(now)) await Ui.Say(Tr("Approved, but the server made no voucher. Check the salary ledgers."));
    }

    async Task Delete()
    {
        if (!await Ui.Confirm(Tr("Delete"), Tr("Delete the payroll run for {month}? You can generate it again.", ("month", run!.MonthName)), Tr("Delete"))) return;
        await erp.DeletePayroll(run);
        back();
    }
}
