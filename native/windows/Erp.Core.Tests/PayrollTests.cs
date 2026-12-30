using System.Text.Json;
using Erp.Core;

namespace Erp.Core.Tests;

public class PayrollTests
{
    const string Books = """
        {"financial_years":[{"id":"y26","label":"2026-27","start_date":"2026-04-01T00:00:00.000000Z","end_date":"2027-03-31T00:00:00.000000Z","is_current":true}],
         "accounting_groups":[{"id":"g-cash","parent_id":null,"code":"1","name":"Cash-in-hand","type":"asset","system_key":"cash_account","is_system":true,"is_active":true,"balance_type":"dr"},
                              {"id":"g-exp","parent_id":null,"code":"2","name":"Expenses","type":"expense","system_key":null,"is_system":false,"is_active":true,"balance_type":"dr"}],
         "ledgers":[{"id":"l-cash","name":"Cash","group_id":"g-cash","opening_type":"dr"},{"id":"l-rent","name":"Rent","group_id":"g-exp","opening_type":"dr"}]}
        """;

    const string Asha = """
        {"id":"e1","employee_code":"EMP-00001","name":"Asha","gender":null,"date_of_birth":"1990-12-31T18:30:00.000000Z","phone":"9812345670","department_id":"d-gone","department":null,"designation_id":"s1",
         "designation":{"id":"s1","name":"Clerk"},"joining_date":"2026-03-31T18:30:00.000000Z","employment_type":"contract","is_pf_applicable":true,"is_esi_applicable":false,"is_active":true,
         "salary_structure":{"effective_from":"2026-04-01T00:00:00.000000Z","basic":"10000.00","hra":"4000.50","da":null,"professional_tax":"200.00","tds_amount":"0.00",
           "custom_components":[{"definition_id":"c1","name":"Food","type":"earning","amount":500.25},{"definition_id":"c-gone","name":"Loan","type":"deduction","amount":"300"}]} }
        """;

    const string Others = """
        {"id":"e3","employee_code":"EMP-00003","name":"zed","department":{"id":"d1","name":"Shop"},"is_active":false,"salary_structure":null},
        {"id":"e2","employee_code":"EMP-00002","name":"Bala","department":{"id":"d1","name":"Shop"},"is_active":true,"salary_structure":null}
        """;

    const string Components = """
        {"data":[{"id":"c1","name":"Food","type":"earning","is_active":true},{"id":"c2","name":"Old","type":"earning","is_active":false},{"id":"c3","name":"Canteen","type":"deduction","is_active":true}]}
        """;

    // The example of a real server, with one deduction component of 500
    const string Run = """
        {"data":{"id":"r1","month":12,"year":2026,"working_days":26,"status":"draft","total_gross":"22000.75","total_deductions":"3565.00","total_net":"18435.75","total_pf_employer":"1950.00","total_esi_employer":"715.03","voucher":null,
         "entries":[{"id":"n2","employee_id":"e2","employee":{"id":"e2","name":"Bala"},"present_days":13,"gross_salary":"7000.25","pf_employee":"600.00","esi_employee":"52.50","professional_tax":"200.00","tds":"100.00","total_deductions":"952.50","net_salary":"6047.75","is_paid":true,"payment_voucher":{"id":"v9","voucher_number":"PAY-1"} },
                    {"id":"n1","employee_id":"e1","employee":{"id":"e1","name":"asha"},"present_days":26,"gross_salary":"15000.50","pf_employee":"1200.00","esi_employee":"112.50","professional_tax":"200.00","tds":"100.00","total_deductions":"2112.50","net_salary":"12888.00","is_paid":false,
                     "custom_components":[{"definition_id":"c3","name":"Canteen","type":"deduction","amount":500}]},
                    {"id":"n3","employee_id":"e9","employee":null,"present_days":0,"net_salary":"0.00","is_paid":0}]} }
        """;

    static string Page(string rows, int last = 1) => $$"""{"data":[{{rows}}],"current_page":1,"last_page":{{last}}}""";

    static async Task<TestApp> Open(string split = "null")
    {
        var app = await TestApp.SignedIn();
        app.Server.Pages.Enqueue(FakeServer.Page(Books));
        await app.Erp.Sync();
        app.Server.Before = path => path.Split('?')[0] switch
        {
            // Two pages
            "employees" when path.EndsWith("&page=2") => (200, Page(Others, 2)),
            "employees" => (200, Page(Asha, 2)),
            "departments" => (200, Page("""{"id":"d1","name":"Shop","is_active":true}""")),
            "designations" => (200, Page("""{"id":"s1","name":"Clerk","is_active":true,"department_id":"d-gone","department":null}""")),
            "salary-component-definitions" => (200, Components),
            "company-settings" => (200, $$"""{"data":{"salary_distribution_percentages":{{split}}} }"""),
            "payroll-runs" => (200, Page("")),
            "payroll-runs/r1" => (200, Run),
            _ => null,
        };
        Forget(app);
        return app;
    }

    static void Forget(TestApp app)
    {
        app.Server.Requests.Clear();
        app.Server.Bodies.Clear();
    }

    static string Problem(Action work) => Assert.Throws<FormException>(work).Message;

    static JsonElement Parse(string body) => JsonSerializer.Deserialize<JsonElement>(body);

    /// <summary>The changes sent, without what a sync asks for.</summary>
    static List<string> Changes(TestApp app)
    {
        lock (app.Server.Requests) return [.. app.Server.Requests.Where(r => !r.StartsWith("GET") && !r.EndsWith("sync/push"))];
    }

    [Fact]
    public async Task Employees_come_from_all_pages_and_are_kept()
    {
        using var app = await Open();
        var (staff, savedAt) = await app.Erp.Staff();
        Assert.Null(savedAt);
        Assert.Equal(["Asha", "Bala", "zed"], staff.Employees.Select(e => e.Name));
        Assert.Equal(["Asha"], staff.Find("98123", null, true).Select(e => e.Name));
        Assert.Equal(["Bala"], staff.Find("emp-", "d1", true).Select(e => e.Name));
        Assert.Equal(["zed"], staff.Find("", null, false).Select(e => e.Name));
        Assert.Equal(3, staff.Find(" ", null, null).Count);
        Assert.Equal(["Bala"], staff.WithoutSalary.Select(e => e.Name));
        Assert.True(staff.HasSalaries);
        Assert.Equal(14500.75, staff.Employees[0].SalaryStructure!.Gross);

        app.Server.Down = true;
        (staff, savedAt) = await app.Erp.Staff();
        Assert.Equal(3, staff.Employees.Count);
        Assert.NotNull(savedAt);
        await Assert.ThrowsAsync<UnreachableException>(() => app.Erp.PayrollRuns());
        Assert.Equal("Needs a connection.", (await Assert.ThrowsAsync<FormException>(() => app.Erp.DeleteEmployee(staff.Employees[0]))).Message);
        Assert.Equal("Needs a connection.", (await Assert.ThrowsAsync<FormException>(() => app.Erp.SaveEmployee(new(null) { Name = "A" }))).Message);
        Assert.Empty(app.Erp.Waiting());
    }

    [Fact]
    public async Task Answer_after_signing_out_is_not_kept()
    {
        using var app = await Open();
        var before = app.Server.Before;
        app.Server.Before = path =>
        {
            if (path == "payroll-runs/r1") app.Erp.SignOut().Wait();
            return before(path);
        };
        await app.Erp.PayrollRun("r1");
        Assert.Null(app.Store.Kept("payroll-runs/r1"));
    }

    [Fact]
    public async Task Employee_form_sends_what_the_server_needs()
    {
        using var app = await Open();
        Assert.Equal("Name is required.", Problem(() => new EmployeeForm(null).Body()));
        Assert.Equal("Joining date is required.", Problem(() => new EmployeeForm(null) { Name = "A", Joined = null }.Body()));
        var made = Parse(new EmployeeForm(null) { Name = " A ", Joined = new(2026, 4, 1) }.Body());
        Assert.Equal(("A", "2026-04-01", "permanent"), (made.GetProperty("name").GetString(), made.GetProperty("joining_date").GetString(), made.GetProperty("employment_type").GetString()));
        Assert.True(made.GetProperty("is_pf_applicable").GetBoolean() && made.GetProperty("is_esi_applicable").GetBoolean());
        Assert.Equal(JsonValueKind.Null, made.GetProperty("phone").ValueKind);
        Assert.False(made.TryGetProperty("is_active", out _));

        // Days in India; a department that is gone counts as none
        var asha = (await app.Erp.Staff()).Value.Employees[0];
        var changed = Parse(new EmployeeForm(asha) { IsActive = false }.Body());
        Assert.Equal(("1991-01-01", "2026-04-01", "contract"), (changed.GetProperty("date_of_birth").GetString(), changed.GetProperty("joining_date").GetString(), changed.GetProperty("employment_type").GetString()));
        Assert.Equal((JsonValueKind.Null, "s1", false, false), (changed.GetProperty("department_id").ValueKind, changed.GetProperty("designation_id").GetString(), changed.GetProperty("is_esi_applicable").GetBoolean(), changed.GetProperty("is_active").GetBoolean()));
        Assert.Equal("permanent", Parse(new EmployeeForm(asha with { EmploymentType = null }).Body()).GetProperty("employment_type").GetString());
    }

    [Fact]
    public async Task A_salary_the_server_lost_is_reported()
    {
        using var app = await Open();
        var form = new SalaryForm((await app.Erp.Staff()).Value.Employees[1], (await app.Erp.SalarySetup()).Value);
        form.Lines[0].Text = "5";
        var usual = app.Server.Before!;
        app.Server.Before = path => path.EndsWith("/salary-structure") ? (200, "{\"data\":null}") : usual(path);
        Assert.StartsWith("The server did not keep this salary", (await Assert.ThrowsAsync<FormException>(() => app.Erp.SaveSalary(form))).Message);
        app.Server.Before = path => path.EndsWith("/salary-structure") ? (200, "{\"data\":{\"id\":\"s\"}}") : usual(path);
        await app.Erp.SaveSalary(form);
    }

    [Fact]
    public async Task Salary_is_sent_as_numbers()
    {
        using var app = await Open();
        var setup = (await app.Erp.SalarySetup()).Value;
        var staff = (await app.Erp.Staff()).Value;
        var form = new SalaryForm(staff.Employees[0], setup);
        Assert.Equal(Format.Today, form.From);
        form.From = new(2026, 4, 2);
        // An inactive component is not offered, one that is gone stays
        Assert.Equal(["basic", "hra", "da", "conveyance", "medical", "special_allowance", "c1", "professional_tax", "tds_amount", "c3", "c-gone"], form.Lines.Select(l => l.Key));
        Assert.Equal((14500.75, 500d), (form.Gross, form.FixedDeductions));
        Assert.Equal("""
            {"effective_from":"2026-04-02","basic":10000,"hra":4000.5,"da":0,"conveyance":0,"medical":0,"special_allowance":0,"professional_tax":200,"tds_amount":0,"custom_components":[{"definition_id":"c1","name":"Food","type":"earning","amount":500.25},{"definition_id":"c-gone","name":"Loan","type":"deduction","amount":300}]}
            """, form.Body());

        form = new(staff.Employees[1], setup);
        SalaryLine Line(string key) => form.Lines.Single(l => l.Key == key);
        Assert.Equal("Basic must be above 0.", Problem(() => form.Body()));
        Line("basic").Text = "100.005";
        Assert.Equal("Basic can have at most 2 decimals.", Problem(() => form.Body()));
        Line("basic").Text = "100";
        Assert.Equal(JsonValueKind.Null, Parse(form.Body()).GetProperty("custom_components").ValueKind);
        Line("hra").Text = "-1";
        Assert.Equal("HRA cannot be below 0.", Problem(() => form.Body()));
        Assert.Equal(100, form.Gross);
        Line("hra").Text = "9999999999.99";
        Line("professional_tax").Text = "1000000";
        Assert.StartsWith("Professional tax can be at most ", Problem(() => form.Body()));
        Line("professional_tax").Text = "";
        Line("tds_amount").Text = "100000000";
        Assert.StartsWith("TDS can be at most ", Problem(() => form.Body()));
        Assert.False(form.HasSplit);
    }

    [Fact]
    public async Task Split_fills_the_earnings()
    {
        using var app = await Open("""  "{\"basic\":50,\"hra\":33.33,\"c1\":16.67}"  """);
        var setup = (await app.Erp.SalarySetup()).Value;
        var form = new SalaryForm((await app.Erp.Staff()).Value.Employees[0], setup);
        Assert.False(form.Fill("1x"));
        Assert.False(form.Fill(""));
        Assert.Equal(14500.75, form.Gross);
        Assert.True(form.Fill("1000.50"));
        Assert.Equal(["500.25", "333.47", "0", "0", "0", "0", "166.78", "200", "", "", "300"], form.Lines.Select(l => l.Text));
        // Exactly half a paisa goes up
        Assert.True(form.Fill("0.01"));
        Assert.Equal("0.01", form.Lines[0].Text);

        var split = new SplitForm(setup);
        Assert.Equal(["basic", "hra", "da", "conveyance", "medical", "special_allowance", "c1"], split.Lines.Select(l => l.Key));
        Assert.Equal(100, split.Sum);
        await app.Erp.SaveSplit(split);
        Assert.Contains("""{"settings":{"salary_distribution_percentages":"{\u0022basic\u0022:50,\u0022hra\u0022:33.33,\u0022c1\u0022:16.67}"}}""", app.Server.Bodies);
        split.Lines[0].Text = "50.01";
        Assert.Equal("The split must add up to 100%.", Problem(() => split.Body()));
        split.Lines[0].Text = "49.999";
        Assert.Equal("Basic can have at most 2 decimals.", Problem(() => split.Body()));
    }

    [Theory]
    [InlineData("null")]
    [InlineData("\"\"")]
    [InlineData("\"half\"")]
    [InlineData("\"[1]\"")]
    [InlineData("\"null\"")]
    public async Task Unreadable_split_counts_as_none(string split)
    {
        using var app = await Open(split);
        Assert.Empty((await app.Erp.SalarySetup()).Value.Split);
    }

    [Fact]
    public async Task Approval_asks_and_reports_a_missing_voucher()
    {
        using var app = await Open();
        var run = (await app.Erp.PayrollRun("r1")).Value;
        Assert.Equal(["asha", "Bala", "Deleted employee"], run.Entries!.Select(e => e.Name));
        Assert.Equal(500, run.Entries![0].OtherDeductions);
        Assert.Contains("December 2026", run.ApprovalQuestion);

        app.Server.Before = path => path.EndsWith("/approve") ? (200, """{"data":{"id":"r1","voucher_id":null}}""") : null;
        Assert.False(await app.Erp.ApprovePayroll(run));
        app.Server.Before = path => path.EndsWith("/approve") ? (200, """{"data":{"id":"r1","voucher_id":"v1"}}""") : null;
        Assert.True(await app.Erp.ApprovePayroll(run));
    }

    [Fact]
    public async Task Present_days_go_one_after_the_other()
    {
        using var app = await Open();
        var run = (await app.Erp.PayrollRun("r1")).Value;
        Task Set(string days) => app.Erp.SetPresentDays(run, run.Entries!, days);
        async Task<string> Wrong(string days) => (await Assert.ThrowsAsync<FormException>(() => Set(days))).Message;
        Assert.Equal("Present days must be a whole number.", await Wrong("1.5"));
        Assert.Equal("Present days must be between 0 and 26.", await Wrong("27"));
        Assert.Equal("Present days must be between 0 and 26.", await Wrong("-1"));
        Assert.Equal("Present days is required.", await Wrong(""));
        Assert.Equal("Choose at least one employee.", (await Assert.ThrowsAsync<FormException>(() => app.Erp.SetPresentDays(run, [], "1"))).Message);
        Assert.Empty(Changes(app));

        // The next one starts only when the one before is answered
        int open = 0, most = 0;
        app.Server.Before = path =>
        {
            if (path.Contains("/entries/")) most = Math.Max(most, Interlocked.Increment(ref open));
            return null;
        };
        app.Server.After = path =>
        {
            if (!path.Contains("/entries/")) return;
            Thread.Sleep(20);
            Interlocked.Decrement(ref open);
        };
        await Set("20");
        Assert.Equal(1, most);
        Assert.Equal(["PATCH payroll-runs/r1/entries/n1", "PATCH payroll-runs/r1/entries/n2", "PATCH payroll-runs/r1/entries/n3"], Changes(app));
        Assert.Contains("""{"present_days":20}""", app.Server.Bodies);

        // One that is refused ends it, and the page is read again
        await app.Erp.Sync();
        Forget(app);
        app.Server.Before = path => path.EndsWith("n2") ? (422, """{"message":"No"}""") : null;
        await Assert.ThrowsAsync<RefusedException>(() => Set("3"));
        Assert.Equal(2, Changes(app).Count);
        await app.Erp.Sync();
        Assert.Contains(app.Server.Requests, r => r.StartsWith("GET sync/pull"));
    }

    [Fact]
    public async Task Pays_only_what_can_be_paid()
    {
        using var app = await Open();
        var (erp, run) = (app.Erp, (await app.Erp.PayrollRun("r1")).Value);
        var cash = erp.Accounts!.Ledger("l-cash")!;
        Assert.Equal(["n1", "n3"], run.Entries!.Where(e => e.CanBePaid).Select(e => e.Id));
        async Task<string> Wrong(PayrollEntry[] entries, Ledger? ledger) => (await Assert.ThrowsAsync<FormException>(() => erp.PaySalaries(run, entries, ledger))).Message;
        Assert.Equal("Choose at least one employee.", await Wrong([], cash));
        Assert.Equal("Choose a cash or bank ledger.", await Wrong([run.Entries![0]], erp.Accounts.Ledger("l-rent")));
        Assert.Equal("A net salary below 0 cannot be paid.", await Wrong([run.Entries[0] with { NetSalary = -0.01 }], cash));
        await erp.PaySalaries(run, [run.Entries[0]], cash);
        Assert.Contains("""{"entry_ids":["n1"],"payment_ledger_id":"l-cash"}""", app.Server.Bodies);
    }

    [Fact]
    public async Task Generates_a_month_that_a_year_covers()
    {
        using var app = await Open();
        var staff = (await app.Erp.Staff()).Value;
        Assert.Equal((Format.Today.Month, Format.Today.Year.ToString(), "26"), (new PayrollForm().Month, new PayrollForm().Year, new PayrollForm().WorkingDays));
        var form = new PayrollForm { Month = 3, Year = "2026" };
        async Task<string> Wrong(Staff with) => (await Assert.ThrowsAsync<FormException>(() => app.Erp.GeneratePayroll(form, with))).Message;
        Assert.Equal("No financial year covers this date.", await Wrong(staff));
        (form.Month, form.WorkingDays) = (4, "32");
        Assert.Equal("Working days must be between 1 and 31.", await Wrong(staff));
        form.WorkingDays = "25";
        Assert.Equal("No employee has a salary yet.", await Wrong(staff with { Employees = staff.WithoutSalary }));
        app.Server.Before = path => path.EndsWith("generate") ? (201, """{"data":{"id":"r7"}}""") : null;
        Assert.Equal("r7", await app.Erp.GeneratePayroll(form, staff));
        Assert.Contains("""{"month":4,"year":2026,"working_days":25,"notes":null}""", app.Server.Bodies);
    }

    [Fact]
    public async Task Advance_needs_a_cash_ledger_and_a_year()
    {
        using var app = await Open();
        var books = app.Erp.Accounts!;
        var form = new AdvanceForm { Amount = "10.50", Date = new(2026, 4, 1), Ledger = books.Ledger("l-rent") };
        Assert.Equal("Choose a cash or bank ledger.", Problem(() => form.Body(books)));
        form.Ledger = books.Ledger("l-cash");
        Assert.Equal("""{"payment_ledger_id":"l-cash","amount":10.5,"advance_date":"2026-03-31T18:30:00Z","description":null}""", form.Body(books));
        form.Date = new(2026, 3, 31);
        Assert.Equal("No financial year covers this date.", Problem(() => form.Body(books)));
        form.Amount = "0";
        Assert.Equal("Amount must be above 0.", Problem(() => form.Body(books)));
    }

    [Fact]
    public async Task Lost_answer_is_not_sent_again()
    {
        using var app = await Open();
        app.Server.Before = _ => null;
        app.Server.After = path => { if (path == "departments") throw new HttpRequestException("lost"); };
        var error = await Assert.ThrowsAsync<FormException>(() => app.Erp.SaveDepartment(null, "Shop", true));
        Assert.StartsWith("The server did not answer.", error.Message);
        app.Server.After = _ => { };
        await app.Erp.Tick();
        await app.Erp.Sync();
        Assert.Single(app.Server.Requests, "POST departments");
        await app.Erp.SaveDesignation(new("s1", "Clerk", true, null), " Head ", "d1", false);
        Assert.Contains("""{"name":"Head","department_id":"d1","is_active":false}""", app.Server.Bodies);
        await app.Erp.SaveComponent(null, "Food", "earning", true);
        Assert.Contains("""{"name":"Food","type":"earning"}""", app.Server.Bodies);
        await Assert.ThrowsAsync<FormException>(() => app.Erp.SaveComponent(null, new('x', 101), "earning", true));
    }

    [Fact]
    public async Task Payslip_is_a_pdf()
    {
        using var app = await Open();
        var run = (await app.Erp.PayrollRun("r1")).Value;
        var body = "%PDF-1.7 slip";
        app.Server.Before = path => path == "payroll-runs/r1/payslip/e1" ? (200, body) : null;
        Assert.Equal("%PDF-1.7 slip"u8.ToArray(), await app.Erp.Payslip(run, run.Entries![0]));
        Assert.True(app.Erp.IsOnline);
        Assert.Equal("Payslip-asha-2026-12.pdf", run.PayslipName(run.Entries[0]));
        Assert.Equal("Payslip-a_b__c_ आशा-2026-12.pdf", run.PayslipName(run.Entries[0] with { Employee = run.Entries[0].Employee! with { Name = "a/b:\\c\" आशा" } }));
        // A refusal keeps its reason
        app.Server.Before = _ => (404, """{"message":"Gone"}""");
        Assert.Equal("Gone", (await Assert.ThrowsAsync<RefusedException>(() => app.Erp.Payslip(run, run.Entries![0]))).Message);
        app.Server.Before = _ => (200, body);
        // JSON and a Wi-Fi login page are no payslip
        body = "{}";
        await Assert.ThrowsAsync<UnreachableException>(() => app.Erp.Payslip(run, run.Entries![0]));
        app.Server.Before = path => path == "payroll-runs/r1/payslip/e1" ? (200, body) : null;
        await app.Erp.Tick();
        Assert.True(app.Erp.IsOnline);
        // Being back online starts a sync, whose answers would show the app online again below
        await app.Erp.SyncQuietly();
        body = "<html>";
        await Assert.ThrowsAsync<UnreachableException>(() => app.Erp.Payslip(run, run.Entries![0]));
        await Assert.ThrowsAsync<FormException>(() => app.Erp.Payslip(run, run.Entries![0]));
    }

    [Fact]
    public void Months_have_names_in_both_languages()
    {
        Texts.IsHindi = true;
        try { Assert.Equal("दिसंबर 2026", Format.Month(2026, 12).Replace("दिसम्बर", "दिसंबर")); }
        finally { Texts.IsHindi = false; }
        Assert.Equal("December 2026", Format.Month(2026, 12));
    }
}
