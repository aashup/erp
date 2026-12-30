using System.Text.Json;
using static Erp.Core.Texts;

namespace Erp.Core;

/// <summary>Payroll: read like reports. No change is safe to repeat, so all of them need a connection.</summary>
public sealed partial class ErpSession
{
    /// <summary>All pages of a list. The oldest answer tells how old the list is.</summary>
    async Task<Answer<List<T>>> AskAll<T>(string path)
    {
        var user = User;
        List<T> rows = [];
        DateTimeOffset? savedAt = null;
        for (var number = 1; ; number++)
        {
            var (page, at) = (await Ask($"{path}?per_page=500&page={number}")).Select(Json.Read<Page<T>>);
            // Someone else may have signed in meanwhile
            if (User != user) throw new UnreachableException();
            rows.AddRange(page.Data);
            savedAt = Oldest(savedAt, at);
            if (number >= page.LastPage) return new(rows, savedAt);
        }
    }

    static DateTimeOffset? Oldest(DateTimeOffset? a, DateTimeOffset? b) => a == null || b < a ? b ?? a : a;

    // Departments and designations

    public async Task<Answer<Offices>> Offices()
    {
        var (departments, at) = await AskAll<Department>("departments");
        var (designations, also) = await AskAll<Designation>("designations");
        return new(new(departments, designations), Oldest(at, also));
    }

    public Task SaveDepartment(Department? editing, string name, bool active) =>
        SaveOnline("departments", editing?.Id, () => Json.Write(new { Name = Read.Required(Tr("Name"), name), IsActive = active }));

    public Task SaveDesignation(Designation? editing, string name, string? departmentId, bool active) =>
        SaveOnline("designations", editing?.Id, () => Json.Write(new { Name = Read.Required(Tr("Name"), name), DepartmentId = departmentId, IsActive = active }));

    public Task DeleteDepartment(Department department) => Online(() => api.Delete("departments/" + department.Id));

    public Task DeleteDesignation(Designation designation) => Online(() => api.Delete("designations/" + designation.Id));

    // Employees

    /// <summary>Employees by name.</summary>
    public async Task<Answer<Staff>> Staff()
    {
        var (employees, at) = await AskAll<Employee>("employees");
        var (offices, also) = await Offices();
        return new(new([.. employees.OrderBy(e => e.Name, StringComparer.CurrentCultureIgnoreCase)], offices), Oldest(at, also));
    }

    public Task SaveEmployee(EmployeeForm form) => SaveOnline("employees", form.Editing?.Id, form.Body);

    public Task DeleteEmployee(Employee employee) => Online(() => api.Delete("employees/" + employee.Id));

    public async Task SaveSalary(SalaryForm form)
    {
        var path = $"employees/{form.Employee.Id}/salary-structure";
        await Online(() => api.Post(path, form.Body()));
        JsonElement kept;
        try { kept = await api.Get(path); }
        catch (Exception e) when (e is UnreachableException or RefusedException) { return; }
        // A salary that is not kept would leave the employee out of payroll without a word
        if (kept.TryGetProperty("data", out var salary) && salary.ValueKind == JsonValueKind.Null)
            throw new FormException(Tr("The server did not keep this salary. Save it again."));
    }

    public async Task<Answer<Advances>> Advances(Employee employee) => (await Ask($"employees/{employee.Id}/advance-balance")).Select(Json.Read<Advances>);

    public Task PayAdvance(Employee employee, AdvanceForm form) => Online(() => api.Post($"employees/{employee.Id}/advance", form.Body(Accounts!)));

    // Salary components

    public async Task<Answer<SalarySetup>> SalarySetup()
    {
        var (components, at) = (await Ask("salary-component-definitions")).Select(a => Json.Read<List<SalaryComponent>>(a.GetProperty("data")));
        var (split, also) = (await Ask("company-settings")).Select(a => Core.SalarySetup.ReadSplit(a.GetProperty("data")));
        return new(new(components, split), Oldest(at, also));
    }

    public Task SaveComponent(SalaryComponent? editing, string name, string type, bool active) => SaveOnline("salary-component-definitions", editing?.Id, () =>
    {
        var body = new Dictionary<string, object?> { ["name"] = Read.Required(Tr("Name"), name), ["type"] = type };
        if (name.Trim().Length > 100) throw new FormException(Tr("{field} can have at most {count} characters.", ("field", Tr("Name")), ("count", 100)));
        if (editing != null) body["is_active"] = active;
        return Json.Write(body);
    });

    public Task DeleteComponent(SalaryComponent component) => Online(() => api.Delete("salary-component-definitions/" + component.Id));

    public Task SaveSplit(SplitForm form) => Online(() => api.Put("company-settings", form.Body()));

    // Payroll runs

    /// <summary>Latest month first.</summary>
    public Task<Answer<List<PayrollRun>>> PayrollRuns() => AskAll<PayrollRun>("payroll-runs");

    /// <summary>One run with its entries, by employee name.</summary>
    public async Task<Answer<PayrollRun>> PayrollRun(string id) => (await Ask("payroll-runs/" + id)).Select(a =>
    {
        var run = Json.Read<PayrollRun>(a.GetProperty("data"));
        return run with { Entries = [.. (run.Entries ?? []).OrderBy(e => e.Name, StringComparer.CurrentCultureIgnoreCase)] };
    });

    /// <summary>Returns the id of the new run.</summary>
    public async Task<string> GeneratePayroll(PayrollForm form, Staff staff)
    {
        // The run would be empty
        if (!staff.HasSalaries) throw new FormException(Tr("No employee has a salary yet."));
        var answer = await Online(() => api.Post("payroll-runs/generate", form.Body(Accounts!)));
        return answer.GetProperty("data").GetProperty("id").GetString()!;
    }

    public Task SetPresentDays(PayrollRun run, IReadOnlyCollection<PayrollEntry> entries, string days) => Online(async () =>
    {
        if (entries.Count == 0) throw new FormException(Tr("Choose at least one employee."));
        var body = Json.Write(new { PresentDays = Read.Whole(Tr("Present days"), days, 0, run.WorkingDays) });
        JsonElement answer = default;
        var sent = 0;
        try
        {
            // One after the other: the server adds up the run after each, and at the same time it would miss some
            foreach (var entry in entries)
            {
                answer = await api.Patch($"payroll-runs/{run.Id}/entries/{entry.Id}", body);
                sent++;
            }
        }
        catch (RefusedException) when (sent > 0)
        {
            // Those before it were changed
            _ = SyncAgain();
            throw;
        }
        return answer;
    });

    /// <summary>False when the server made no voucher.</summary>
    public async Task<bool> ApprovePayroll(PayrollRun run)
    {
        var answer = await Online(() => api.Patch($"payroll-runs/{run.Id}/approve", "{}"));
        return answer.GetProperty("data").TryGetProperty("voucher_id", out var voucher) && voucher.ValueKind == JsonValueKind.String;
    }

    public Task PaySalaries(PayrollRun run, IReadOnlyCollection<PayrollEntry> entries, Ledger? ledger) => Online(() =>
    {
        if (entries.Count == 0) throw new FormException(Tr("Choose at least one employee."));
        if (!entries.All(e => e.CanBePaid)) throw new FormException(Tr("A net salary below 0 cannot be paid."));
        if (ledger == null || !Accounts!.IsCashOrBank(ledger)) throw new FormException(Tr("Choose a cash or bank ledger."));
        return api.Patch($"payroll-runs/{run.Id}/mark-paid", Json.Write(new { EntryIds = entries.Select(e => e.Id), PaymentLedgerId = ledger.Id }));
    });

    public Task DeletePayroll(PayrollRun run) => Online(() => api.Delete("payroll-runs/" + run.Id));

    /// <summary>The payslip as a PDF.</summary>
    public Task<byte[]> Payslip(PayrollRun run, PayrollEntry entry) =>
        IsOnline ? api.Pdf($"payroll-runs/{run.Id}/payslip/{entry.EmployeeId}") : throw new FormException(Tr("Needs a connection."));
}
