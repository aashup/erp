using System.Text.Json;

namespace Erp.Core;

/// <summary>Accounting: reports and lists come from the server, with its last answers for when it cannot be reached.</summary>
public sealed partial class ErpSession
{
    /// <summary>The answer of the server, or the one kept for the same path when it cannot be reached.</summary>
    async Task<Answer<JsonElement>> Ask(string path)
    {
        var user = User;
        if (IsOnline)
        {
            try
            {
                var answer = await api.Get(path);
                // After a sign-out in the meantime it must not stay on this computer
                if (User == user) store.Keep(path, answer.GetRawText());
                return new(answer, null);
            }
            catch (UnreachableException) { }
        }
        return User == user && store.Kept(path) is { } kept ? new(Json.Read<JsonElement>(kept.Body), kept.At) : throw new UnreachableException();
    }

    static string Filter(string name, string? value) => string.IsNullOrWhiteSpace(value) ? "" : $"&{name}={Uri.EscapeDataString(value.Trim())}";

    // Vouchers

    public async Task<Answer<Page<Voucher>>> Vouchers(Period period, int page, string? type, string search) =>
        (await Ask($"vouchers?per_page=50&page={page}&{period.Query}{Filter("voucher_type", type)}{Filter("search", search)}")).Select(Json.Read<Page<Voucher>>);

    public async Task<Answer<Voucher>> Voucher(string id) => (await Ask("vouchers/" + id)).Select(a => Json.Read<Voucher>(a.GetProperty("data")));

    /// <summary>Returns the number the server gave.</summary>
    public async Task<string> SaveVoucher(VoucherForm form)
    {
        var answer = await Online(() => api.Post("vouchers", form.Body(Accounts!)));
        return answer.GetProperty("data").GetProperty("voucher_number").ToString();
    }

    /// <summary>Debit less credit now, or null if that cannot be told.</summary>
    public async Task<double?> Balance(Ledger ledger)
    {
        if (!IsOnline) return null;
        try
        {
            var data = (await api.Get($"ledgers/{ledger.Id}/balance")).GetProperty("data");
            return Json.Read<double>(data.GetProperty("balance")) * (data.GetProperty("balance_type").GetString() == "cr" ? -1 : 1);
        }
        catch (Exception e) when (e is UnreachableException or RefusedException) { return null; }
    }

    // Payments and receipts

    public async Task<Answer<Page<PaymentReceipt>>> Payments(Period period, int page, string? type, string search)
    {
        var answer = await Ask($"payment-receipts?per_page=50&page={page}&{period.PlainQuery}{Filter("type", type)}{Filter("search", search)}");
        return answer.Select(a =>
        {
            var payments = Json.Read<Page<PaymentReceipt>>(a);
            return payments with { Data = [.. payments.Data.Where(p => period.Has(p.ReceiptDate))] };
        });
    }

    /// <summary>Latest first.</summary>
    public List<PaymentReceipt> WaitingPayments() => [.. Waiting().Where(w => w.Kind == "payment").Select(w => Json.Read<PaymentReceipt>(w.Local)).Reverse()];

    /// <summary>Tells whether it waits.</summary>
    public async Task<bool> SavePayment(PaymentForm form)
    {
        var (companyId, payment) = (CompanyId, form.Record());
        var body = PaymentForm.Body(payment);
        var waits = NeedsWaiting(companyId, body) || await SendNow("payment-receipts", body) == null;
        if (waits) store.Queue(companyId, "payment", payment.Id, body, Json.Write(payment));
        Saved();
        return waits;
    }

    public Task DeletePayment(PaymentReceipt payment) => Online(() => api.Delete("payment-receipts/" + payment.Id));

    /// <summary>The invoices this party can still pay (receipt) or be paid for (payment), oldest first.</summary>
    public List<UnpaidInvoice> Unpaid(Party party, string type)
    {
        var waiting = Waiting();
        var paid = Paid(waiting);
        IEnumerable<UnpaidInvoice?> found = type == "receipt"
            ? Local<Invoice>("pos").Where(b => b.PartyId == party.Id).Concat(store.Unpaid<Invoice>("sales_invoices", party.Id)).DistinctBy(b => b.Id).Select(b => Due(b, paid))
            : Local<PurchaseInvoice>("purchase").Where(p => p.PartyId == party.Id).Concat(store.Unpaid<PurchaseInvoice>("purchase_invoices", party.Id)).DistinctBy(p => p.Id).Select(p => Due(p, paid));
        return [.. found.OfType<UnpaidInvoice>().OrderBy(i => i.Date)];

        IEnumerable<T> Local<T>(string kind) => waiting.Where(w => w.Kind == kind).Select(w => Json.Read<T>(w.Local));
    }

    /// <summary>What the waiting payments pay, by invoice.</summary>
    static Dictionary<string, double> Paid(List<WaitingDocument> waiting) => waiting.Where(w => w.Kind == "payment").Select(w => Json.Read<PaymentReceipt>(w.Local))
        .GroupBy(p => p.SalesInvoiceId ?? p.PurchaseInvoiceId ?? "").ToDictionary(g => g.Key, g => Money.Sum(g.Select(p => p.Amount)));

    static UnpaidInvoice? Due(Invoice bill, Dictionary<string, double> paid) => Due(bill.Id, bill.InvoiceNumber, bill.InvoiceDate, bill.Status, bill.BalanceDue, paid);

    static UnpaidInvoice? Due(PurchaseInvoice invoice, Dictionary<string, double> paid) => Due(invoice.Id, invoice.InvoiceNumber, invoice.InvoiceDate, invoice.Status, invoice.BalanceDue, paid);

    static UnpaidInvoice? Due(string id, string number, DateTimeOffset date, string? status, double balance, Dictionary<string, double> paid)
    {
        var due = Money.Round(balance - paid.GetValueOrDefault(id));
        return due > 0 && status is not ("draft" or "cancelled") ? new(id, number, date, due) : null;
    }

    /// <summary>A filled form for what is due on a bill; null when nothing is due, or for a walk-in sale.</summary>
    public PaymentForm? PaymentFor(Invoice bill) => bill.Customer == null ? null : PaymentFor("receipt", bill.PartyId, Due(bill, Paid(Waiting())));

    public PaymentForm? PaymentFor(PurchaseInvoice invoice) => PaymentFor("payment", invoice.PartyId, Due(invoice, Paid(Waiting())));

    PaymentForm? PaymentFor(string type, string? partyId, UnpaidInvoice? invoice)
    {
        if (invoice == null || !Has("accounting.create") || Catalogue?.Party(partyId) is not { } party) return null;
        var form = new PaymentForm(type) { Party = party };
        form.Choose(invoice);
        return form;
    }

    // Ledgers and groups

    public async Task<bool> SaveLedger(LedgerForm form)
    {
        var (ledger, userId) = (form.Record(), User!.Id);
        var body = new Dictionary<string, object?>
        {
            ["id"] = ledger.Id, ["name"] = ledger.Name, ["alias"] = ledger.Alias, ["group_id"] = ledger.GroupId, ["opening_balance"] = ledger.OpeningBalance,
            ["opening_type"] = ledger.OpeningType, ["opening_date"] = ledger.OpeningDate, ["updated_by"] = userId,
        };
        // Also for an edit of one that the server does not have yet
        if (store.Find<Ledger>("ledgers", ledger.Id) == null) body["created_by"] = userId;
        return await SaveRecord("ledger", ledger.Id, Json.Write(body), Json.Write(ledger));
    }

    public Task DeleteLedger(Ledger ledger) => DeleteOnline("ledgers", "ledgers", ledger.Id);

    public Task SaveAccountGroup(AccountGroupForm form) => SaveOnline("accounting-groups", form.Editing?.Id, form.Body);

    public Task DeleteAccountGroup(AccountGroup group) => DeleteOnline("accounting-groups", "accounting_groups", group.Id);

    // Reports

    public async Task<Answer<Book>> Statement(Period period, string ledgerId) =>
        (await Ask($"reports/ledger-transactions?ledger_id={ledgerId}&{period.Query}")).Select(a => Book.Read(a, newestFirst: true));

    public async Task<Answer<Book>> CashBook(Period period) => (await Ask($"reports/cash-book?{period.Query}")).Select(a => Book.Read(a, newestFirst: false));

    /// <param name="ledgerId">Null for the first bank.</param>
    public async Task<Answer<Book>> BankBook(Period period, string? ledgerId) =>
        (await Ask($"reports/bank-book?{period.Query}{Filter("ledger_id", ledgerId)}")).Select(a => Book.Read(a, newestFirst: false));

    public async Task<Answer<DayBook>> DayBook(Period period) => (await Ask($"reports/day-book?{period.Query}")).Select(Json.Read<DayBook>);

    public async Task<Answer<TrialBalance>> TrialBalance(Period period) => (await Ask($"reports/trial-balance?{period.Query}")).Select(Core.TrialBalance.Read);

    public async Task<Answer<ProfitAndLoss>> ProfitAndLoss(Period period) => (await Ask($"reports/profit-and-loss?{period.Query}")).Select(Core.ProfitAndLoss.Read);

    public async Task<Answer<BalanceSheet>> BalanceSheet(Period period) => (await Ask($"reports/balance-sheet?{period.Query}")).Select(Core.BalanceSheet.Read);

    public async Task<Answer<Page<AuditEntry>>> AuditTrail(Period period, int page, string? module, string? action, string search)
    {
        var answer = await Ask($"reports/audit-trail?per_page=50&page={page}&{period.Query}{Filter("subject_type", module)}{Filter("event", action)}{Filter("search", search)}");
        return answer.Select(a =>
        {
            var meta = a.GetProperty("meta");
            return new Page<AuditEntry>(Json.Read<AuditEntry[]>(a.GetProperty("data")), meta.GetProperty("current_page").GetInt32(), meta.GetProperty("last_page").GetInt32());
        });
    }

    public async Task<Answer<AuditModule[]>> AuditModules() => (await Ask("reports/audit-trail/filters")).Select(a => Json.Read<AuditModule[]>(a.GetProperty("subject_types")));
}
