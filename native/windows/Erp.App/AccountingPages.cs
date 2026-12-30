using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

static class AccountingPages
{
    /// <summary>A type filter with "all" first.</summary>
    static ComboBox Filter(string all, IEnumerable<(string Value, string Text)> choices, Action<string?> changed) =>
        Field.Choice(null, choices.Select(c => ((string?)c.Value, c.Text)).Prepend((null, all)), null, changed);

    // Vouchers

    public static IScreen Vouchers(ErpSession erp)
    {
        string? type = null;
        var search = new TextBox { PlaceholderText = Tr("Search number") };
        Loader<Page<Voucher>> loader = null!;
        var pager = new Pager(() => loader.Ask());
        void Changed()
        {
            pager.Reset();
            loader.Ask();
        }
        var period = new PeriodPicker(erp, Changed);
        var table = new Table<Voucher>(
        [
            new(Tr("Number"), "120", v => v.VoucherNumber),
            new(Tr("Date"), "100", v => Format.Date(v.VoucherDate)),
            new(Tr("Type"), "100", v => Format.VoucherType(v.VoucherType)),
            new(Tr("Ledgers"), "*", v => v.LedgerNames),
            new(Tr("Amount"), "120", v => Format.Number(v.Amount), true),
            new(Tr("Narration"), "*", v => v.Narration ?? ""),
        ], Tr("No entries in this period."), v => VoucherDialogs.Open(erp, v.Id));
        loader = new(erp, () => erp.Vouchers(erp.Period.Read(erp.Accounts!), pager.Page, type, search.Text), page =>
        {
            pager.Show(page?.LastPage);
            if (page == null) table.Clear();
            else table.Show(page.Data);
        });

        Func<Task> New(string kind) => () => VoucherDialogs.New(erp, kind);
        var add = erp.Has("accounting.create")
            ? Ui.Menu(Tr("New voucher"), (Tr("New payment"), New("payment")), (Tr("New receipt"), New("receipt")), (Tr("New contra"), New("contra")), (Tr("New journal"), New("journal")))
            : null;
        var types = Filter(Tr("All types"), Format.VoucherTypes.Select(t => (t, Format.VoucherType(t))), t =>
        {
            type = t;
            Changed();
        });
        return new ListPage(Tr("Vouchers"), add, [search, types, period.View], Ui.Rows("auto * auto", loader.View, table.View, pager.View), () =>
        {
            period.Refresh();
            loader.Refresh();
        }, Ui.Later(Changed));
    }

    // Payments and receipts

    public static IScreen Payments(ErpSession erp)
    {
        string? type = null;
        Page<PaymentReceipt>? shown = null;
        var waiting = new Dictionary<string, WaitingDocument>();
        var search = new TextBox { PlaceholderText = Tr("Search number") };
        var offline = Ui.Offline();
        Loader<Page<PaymentReceipt>> loader = null!;
        var pager = new Pager(() => loader.Ask());
        void Changed()
        {
            pager.Reset();
            loader.Ask();
        }
        var period = new PeriodPicker(erp, Changed);

        async Task Delete(PaymentReceipt payment)
        {
            if (await Ui.Confirm(Tr("Delete"), Tr("Delete {number}? Its voucher is removed, and the invoice is due again.", ("number", payment.ReceiptNumber)), Tr("Delete"))) await erp.DeletePayment(payment);
        }

        var table = new Table<PaymentReceipt>(
        [
            new(Tr("Number"), "180", p => p.ReceiptNumber),
            new(Tr("Date"), "100", p => Format.Date(p.ReceiptDate)),
            new(Tr("Party"), "*", p => p.Party?.Name ?? ""),
            new(Tr("Type"), "90", p => Format.VoucherType(p.Type)),
            new(Tr("Payment mode"), "90", p => Format.PaymentMode(p.PaymentMode)),
            new(Tr("Amount"), "120", p => Format.Money(p.Amount), true),
            new(Tr("Notes"), "*", p => p.Notes ?? ""),
            SalesPages.Status<PaymentReceipt>(p => waiting.GetValueOrDefault(p.Id), _ => Tr("Sent")),
        ], Tr("No entries in this period."), null, payment =>
        {
            // One that waits can be discarded under Waiting instead
            if (!erp.Has("accounting.delete") || waiting.ContainsKey(payment.Id)) return [];
            var delete = Ui.IconButton(Symbol.Delete, Tr("Delete"), () => Ui.Run(() => Delete(payment)));
            delete.IsEnabled = erp.IsOnline;
            return [delete];
        }, 48);

        // Those that wait are shown even when there is no answer
        void Show()
        {
            waiting = erp.Waiting().ToDictionary(w => w.Id);
            List<PaymentReceipt> rows = [.. (pager.Page == 1 ? erp.WaitingPayments() : []).Concat(shown?.Data ?? []).DistinctBy(p => p.Id)];
            if (shown == null && rows.Count == 0) table.Clear();
            else table.Show(rows);
        }
        loader = new(erp, () => erp.Payments(erp.Period.Read(erp.Accounts!), pager.Page, type, search.Text), page =>
        {
            shown = page;
            pager.Show(page?.LastPage);
            Show();
        });

        Func<Task> New(string kind) => () => PaymentDialogs.New(erp, new(kind));
        var add = erp.Has("accounting.create") ? Ui.Menu(Tr("Add"), (Tr("New receipt"), New("receipt")), (Tr("New payment"), New("payment"))) : null;
        var types = Filter(Tr("All types"), new[] { "receipt", "payment" }.Select(t => (t, Format.VoucherType(t))), t =>
        {
            type = t;
            Changed();
        });
        return new ListPage(Tr("Payments"), add, [search, types, period.View, offline], Ui.Rows("auto * auto", loader.View, table.View, pager.View), () =>
        {
            offline.Visibility = erp.IsOnline || !erp.Has("accounting.delete") ? Visibility.Collapsed : Visibility.Visible;
            period.Refresh();
            Show();
            loader.Refresh();
        }, Ui.Later(Changed));
    }

    // Ledgers

    public static IScreen Ledgers(ErpSession erp, Action<Ledger> open)
    {
        string? groupId = null;
        var waiting = new Dictionary<string, WaitingDocument>();
        var search = new TextBox { PlaceholderText = Tr("Search name or alias") };
        var offline = Ui.Offline();

        async Task Delete(Ledger ledger)
        {
            if (await Ui.Confirm(Tr("Delete"), Tr("Delete ledger {name}?", ("name", ledger.Name)), Tr("Delete"))) await erp.DeleteLedger(ledger);
        }

        var table = new Table<Ledger>(
        [
            new(Tr("Name"), "*", l => l.Name),
            new(Tr("Alias"), "150", l => l.Alias ?? ""),
            new(Tr("Group"), "200", l => erp.Accounts?.Group(l.GroupId)?.Name ?? ""),
            new(Tr("Opening balance"), "150", l => Format.Balance(l.Opening), true),
            SalesPages.Status<Ledger>(l => waiting.GetValueOrDefault(l.Id), l => l.IsSystem ? Tr("System") : ""),
        ], Tr("Nothing found"), open, ledger =>
        {
            List<UIElement> buttons = [];
            if (erp.Has("accounting.edit")) buttons.Add(Ui.IconButton(Symbol.Edit, Tr("Edit"), () => Ui.Run(() => EditLedger(erp, ledger))));
            if (erp.Has("accounting.delete") && !ledger.IsFixed && !waiting.ContainsKey(ledger.Id))
            {
                var delete = Ui.IconButton(Symbol.Delete, Tr("Delete"), () => Ui.Run(() => Delete(ledger)));
                delete.IsEnabled = erp.IsOnline;
                buttons.Add(delete);
            }
            return [.. buttons];
        }, 96);
        void Show()
        {
            offline.Visibility = erp.IsOnline || !erp.Has("accounting.delete") ? Visibility.Collapsed : Visibility.Visible;
            waiting = erp.Waiting().ToDictionary(w => w.Id);
            table.Show(erp.Accounts?.Find(search.Text, groupId) ?? []);
        }
        var groups = Filter(Tr("All groups"), (erp.Accounts?.Groups ?? []).Select(g => (g.Id, g.Name)), g =>
        {
            groupId = g;
            Show();
        });
        var add = erp.Has("accounting.create") ? Ui.Button(Tr("New ledger"), () => EditLedger(erp, null), accent: true) : null;
        return new ListPage(Tr("Ledgers"), add, [search, groups, offline], table.View, Show);
    }

    static async Task EditLedger(ErpSession erp, Ledger? ledger)
    {
        var form = new LedgerForm(ledger);
        var name = Field.Text(Tr("Name"), form.Name, t => form.Name = t);
        var group = Field.Choice(Tr("Group"), (erp.Accounts?.Groups ?? []).Where(g => g.IsActive || g.Id == form.GroupId).Select(g => ((string?)g.Id, g.Name)), form.GroupId, g => form.GroupId = g);
        name.IsEnabled = group.IsEnabled = ledger is not { IsFixed: true };
        var fields = Ui.Column(12, name, Field.Text(Tr("Alias"), form.Alias, t => form.Alias = t), group,
            Ui.Columns("* 90", Field.Text(Tr("Opening balance"), form.OpeningBalance, t => form.OpeningBalance = t), Nature(null, form.OpeningType, t => form.OpeningType = t)),
            Field.Day(Tr("Opening date"), form.OpeningDate, d => form.OpeningDate = d));
        await new FormDialog(erp, ledger == null ? Tr("New ledger") : Tr("Edit ledger"), fields, () => erp.SaveLedger(form), online: false).Show();
    }

    static ComboBox Nature(string? name, string value, Action<string> changed)
    {
        var box = Field.Choice(name, [("dr", Tr("Dr")), ("cr", Tr("Cr"))], value, changed);
        // Level with the field next to it, which has a name above it
        if (name == null) box.Header = " ";
        return box;
    }

    // Chart of accounts

    public static IScreen Chart(ErpSession erp, Action<Ledger> open)
    {
        var search = new TextBox { PlaceholderText = Tr("Search name or code") };
        var offline = Ui.Offline();
        AccountGroup? Group(Node node) => node.Kind == NodeKind.Group ? erp.Accounts?.Group(node.Id) : null;

        async Task Delete(AccountGroup group)
        {
            if (await Ui.Confirm(Tr("Delete"), Tr("Delete group {name}?", ("name", group.Name)), Tr("Delete"))) await erp.DeleteAccountGroup(group);
        }

        var tree = new TreeTable(
        [
            new(Tr("Code"), "120", n => Group(n)?.Code ?? ""),
            new(Tr("Nature"), "90", n => Group(n)?.BalanceType switch { "dr" => Tr("Dr"), "cr" => Tr("Cr"), _ => "" }),
            new(Tr("Status"), "110", n => Group(n) is { } g ? g.IsActive ? Tr("Active") : Tr("Inactive") : "", false, n => Group(n) is { IsActive: false } ? Ui.Warning : null),
        ], Tr("Nothing found"), n => open(erp.Accounts!.Ledger(n.Id)!), node =>
        {
            if (Group(node) is not { } group) return [];
            List<UIElement> buttons = [];
            if (erp.Has("accounting.edit")) buttons.Add(Ui.IconButton(Symbol.Edit, Tr("Edit"), () => Ui.Run(() => EditGroup(erp, group))));
            if (erp.Has("accounting.delete") && erp.Accounts!.CanDelete(group))
            {
                var delete = Ui.IconButton(Symbol.Delete, Tr("Delete"), () => Ui.Run(() => Delete(group)));
                delete.IsEnabled = erp.IsOnline;
                buttons.Add(delete);
            }
            return [.. buttons];
        }, 96);
        var add = erp.Has("accounting.create") ? Ui.Button(Tr("New group"), () => EditGroup(erp, null), accent: true) : null;
        return new ListPage(Tr("Chart of Accounts"), add, [search, offline], tree.View, () =>
        {
            offline.Visibility = erp.IsOnline || !erp.Has("accounting.delete") ? Visibility.Collapsed : Visibility.Visible;
            tree.Show(erp.Accounts?.Chart(search.Text) ?? [], allOpen: search.Text.Trim() != "");
        });
    }

    static async Task EditGroup(ErpSession erp, AccountGroup? group)
    {
        var form = new AccountGroupForm(group);
        var name = Field.Text(Tr("Name"), form.Name, t => form.Name = t);
        var nature = Nature(Tr("Nature"), form.BalanceType, t => form.BalanceType = t);
        name.IsEnabled = nature.IsEnabled = group is not { IsSystem: true };
        var fields = Ui.Column(12, name);
        if (group == null)
        {
            var type = Field.Choice(Tr("Type"), Format.AccountTypes.Select(t => (t, Format.AccountType(t))), form.Type, t => form.Type = t);
            var parents = (erp.Accounts?.Groups ?? []).Where(g => g.IsActive).Select(g => ((string?)g.Id, g.Name)).Prepend((null, Tr("None")));
            fields.Children.Add(Field.Text(Tr("Code"), "", t => form.Code = t));
            fields.Children.Add(Field.Choice(Tr("Parent group"), parents, null, id =>
            {
                form.Parent = erp.Accounts?.Group(id);
                // A group has the type of the one above it
                type.IsEnabled = form.Parent == null;
                type.SelectedIndex = Array.IndexOf(Format.AccountTypes, form.Parent?.Type ?? form.Type);
            }));
            fields.Children.Add(type);
        }
        fields.Children.Add(nature);
        if (group != null) fields.Children.Add(Field.Check(Tr("Active"), form.IsActive, on => form.IsActive = on));
        await new FormDialog(erp, group == null ? Tr("New group") : Tr("Edit group"), fields, () => erp.SaveAccountGroup(form), online: true).Show();
    }

    // Audit trail

    public static IScreen Audit(ErpSession erp)
    {
        string? module = null, action = null;
        var labels = new Dictionary<string, string>();
        var search = new TextBox { PlaceholderText = Tr("Search changes") };
        Loader<Page<AuditEntry>> loader = null!;
        var pager = new Pager(() => loader.Ask());
        void Changed()
        {
            pager.Reset();
            loader.Ask();
        }
        var period = new PeriodPicker(erp, Changed);
        string Module(AuditEntry entry) => labels.GetValueOrDefault(entry.SubjectType ?? "", entry.SubjectType ?? "");

        Task Open(AuditEntry entry)
        {
            var changes = new Table<(string Field, string Before, string After)>(
            [
                new(Tr("Field"), "*", c => c.Field), new(Tr("Before"), "*", c => c.Before), new(Tr("After"), "*", c => c.After),
            ], Tr("Nothing found"));
            changes.Show(entry.Changes());
            changes.View.MaxHeight = 420;
            return DetailsDialog.Show(erp, $"{Module(entry)} {entry.SubjectLabel}", [Ui.Text($"{Format.Time(entry.CreatedAt)} · {entry.Causer?.Name} · {Format.AuditEvent(entry.Event)}"), changes.View]);
        }

        var table = new Table<AuditEntry>(
        [
            new(Tr("Time"), "160", a => Format.Time(a.CreatedAt)),
            new(Tr("User"), "*", a => a.Causer?.Name ?? ""),
            new(Tr("Action"), "100", a => Format.AuditEvent(a.Event)),
            new(Tr("Module"), "160", Module),
            new(Tr("Record"), "*", a => a.SubjectLabel ?? ""),
        ], Tr("No entries in this period."), a => Ui.Run(() => Open(a)));
        loader = new(erp, () => erp.AuditTrail(erp.Period.Read(erp.Accounts!), pager.Page, module, action, search.Text), page =>
        {
            pager.Show(page?.LastPage);
            if (page == null) table.Clear();
            else table.Show(page.Data);
        });

        var modules = new ContentControl();
        ComboBox Modules() => Filter(Tr("All modules"), labels.Select(l => (l.Key, l.Value)), m =>
        {
            module = m;
            Changed();
        });
        modules.Content = Modules();
        var names = new Loader<AuditModule[]>(erp, erp.AuditModules, found =>
        {
            if (found == null || labels.Count > 0) return;
            labels = found.ToDictionary(m => m.Key, m => m.Label);
            modules.Content = Modules();
        });
        var events = Filter(Tr("All actions"), Format.AuditEvents.Select(e => (e, Format.AuditEvent(e))), e =>
        {
            action = e;
            Changed();
        });
        return new ListPage(Tr("Audit Trail"), null, [search, modules, events, period.View], Ui.Rows("auto * auto", loader.View, table.View, pager.View), () =>
        {
            period.Refresh();
            names.Refresh();
            loader.Refresh();
        }, Ui.Later(Changed));
    }
}
