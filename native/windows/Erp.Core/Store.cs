using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace Erp.Core;

/// <summary>The local database: downloaded tables as received, and what the server does not have yet.</summary>
public sealed class Store : IDisposable
{
    readonly SqliteConnection db;
    readonly Lock gate = new();

    public Store(string path)
    {
        db = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Pooling = false }.ToString());
        db.Open();
        Run("""
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS docs (tbl TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (tbl, id)) WITHOUT ROWID;
            CREATE INDEX IF NOT EXISTS docs_invoice_date ON docs (json_extract(body, '$.invoice_date')) WHERE tbl = 'sales_invoices';
            CREATE INDEX IF NOT EXISTS docs_invoice_line ON docs (json_extract(body, '$.sales_invoice_id')) WHERE tbl = 'sales_invoice_lines';
            CREATE INDEX IF NOT EXISTS docs_purchase_line ON docs (json_extract(body, '$.purchase_invoice_id')) WHERE tbl = 'purchase_invoice_lines';
            CREATE INDEX IF NOT EXISTS docs_order_line ON docs (json_extract(body, '$.purchase_order_id')) WHERE tbl = 'po_lines';
            CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, local TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS held (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            """);
    }

    public string? this[string key]
    {
        get => Query("SELECT value FROM meta WHERE key = $1", r => r.GetString(0), key).FirstOrDefault();
        set
        {
            if (value == null) Run("DELETE FROM meta WHERE key = $1", key);
            else Run("INSERT INTO meta VALUES ($1, $2) ON CONFLICT DO UPDATE SET value = excluded.value", key, value);
        }
    }

    /// <summary>Saves one page of /sync/pull, all of it or nothing.</summary>
    public void SavePage(JsonElement tables)
    {
        // PHP writes an empty map as []
        if (tables.ValueKind != JsonValueKind.Object) return;
        lock (gate)
        {
            using var transaction = db.BeginTransaction();
            foreach (var table in tables.EnumerateObject())
                foreach (var row in table.Value.EnumerateArray())
                {
                    var id = row.GetProperty("id").GetString()!;
                    if (row.TryGetProperty("deleted_at", out var deleted) && deleted.ValueKind != JsonValueKind.Null)
                        Delete(table.Name, id);
                    else
                        Save(table.Name, id, row.GetRawText());
                }
            transaction.Commit();
        }
    }

    public void Save(string table, string id, string body) =>
        Run("INSERT INTO docs VALUES ($1, $2, $3) ON CONFLICT DO UPDATE SET body = excluded.body", table, id, body);

    public List<T> All<T>(string table) => Query("SELECT body FROM docs WHERE tbl = $1", Body<T>, table);

    public T? Find<T>(string table, string? id) where T : class =>
        id == null ? null : Query("SELECT body FROM docs WHERE tbl = $1 AND id = $2", Body<T>, table, id).FirstOrDefault();

    public void Delete(string table, string id) => Run("DELETE FROM docs WHERE tbl = $1 AND id = $2", table, id);

    public List<Invoice> LatestInvoices(int count) => Query("""
        SELECT body FROM docs WHERE tbl = 'sales_invoices' AND json_extract(body, '$.status') <> 'draft'
        ORDER BY json_extract(body, '$.invoice_date') DESC LIMIT $1
        """, Body<Invoice>, count);

    /// <summary>Documents of a party with something due. Table is sales_invoices or purchase_invoices.</summary>
    public List<T> Unpaid<T>(string table, string partyId) => Query("""
        SELECT body FROM docs WHERE tbl = $1 AND json_extract(body, '$.party_id') = $2 AND json_extract(body, '$.balance_due') + 0 > 0
        """, Body<T>, table, partyId);

    public List<InvoiceLine> InvoiceLines(string invoiceId) => Query(
        "SELECT body FROM docs WHERE tbl = 'sales_invoice_lines' AND json_extract(body, '$.sales_invoice_id') = $1", Body<InvoiceLine>, invoiceId);

    public List<PurchaseInvoice> LatestPurchases(int count) => Query("""
        SELECT body FROM docs WHERE tbl = 'purchase_invoices'
        ORDER BY date(json_extract(body, '$.invoice_date'), '+330 minutes') DESC, json_extract(body, '$.created_at') DESC LIMIT $1
        """, Body<PurchaseInvoice>, count);

    public List<PurchaseLine> PurchaseLines(string invoiceId) => Query(
        "SELECT body FROM docs WHERE tbl = 'purchase_invoice_lines' AND json_extract(body, '$.purchase_invoice_id') = $1", Body<PurchaseLine>, invoiceId);

    public List<PurchaseOrder> LatestOrders(int count) => Query("""
        SELECT body FROM docs WHERE tbl = 'purchase_orders'
        ORDER BY json_extract(body, '$.po_date') DESC, json_extract(body, '$.created_at') DESC LIMIT $1
        """, Body<PurchaseOrder>, count);

    public List<OrderLine> OrderLines(string orderId) => Query(
        "SELECT body FROM docs WHERE tbl = 'po_lines' AND json_extract(body, '$.purchase_order_id') = $1", Body<OrderLine>, orderId);

    const string SavedAnswers = "saved";

    /// <summary>Keeps an answer of the server to show while offline; the 60 latest stay.</summary>
    public void Keep(string path, string answer)
    {
        lock (gate)
        {
            Save(SavedAnswers, path, Json.Write(new SavedAnswer(DateTimeOffset.UtcNow, answer)));
            Run("""
                DELETE FROM docs WHERE tbl = $1 AND id NOT IN
                (SELECT id FROM docs WHERE tbl = $1 ORDER BY json_extract(body, '$.at') DESC LIMIT 60)
                """, SavedAnswers);
        }
    }

    public SavedAnswer? Kept(string path) => Find<SavedAnswer>(SavedAnswers, path);

    public void ClearDownloaded()
    {
        Run("DELETE FROM docs");
        this["last_synced_at"] = null;
    }

    // Everything below is limited to one company: another company's rows are never shown, sent or deleted

    public List<WaitingDocument> Waiting(string companyId) => Query(
        "SELECT id, kind, body, local, error, created_at FROM outbox WHERE company_id = $1 ORDER BY created_at, rowid",
        r => new WaitingDocument(r.GetString(0), r.GetString(1), r.GetString(2), r.GetString(3), r.IsDBNull(4) ? null : r.GetString(4), DateTimeOffset.Parse(r.GetString(5))),
        companyId);

    /// <summary>Adds a document, or replaces it if it is waiting already.</summary>
    public void Queue(string companyId, string kind, string id, string body, string local) => Run("""
        INSERT INTO outbox VALUES ($1, $2, $3, $4, $5, NULL, $6)
        ON CONFLICT (id) DO UPDATE SET body = excluded.body, local = excluded.local, error = NULL
        """, id, companyId, kind, body, local, Now);

    // The body is compared because the user can replace a document while its older version is being sent

    public void SetError(string companyId, WaitingDocument sent, string? error) =>
        Run("UPDATE outbox SET error = $4 WHERE company_id = $1 AND id = $2 AND body = $3", companyId, sent.Id, sent.Body, (object?)error ?? DBNull.Value);

    /// <summary>The server has it now: its copy replaces the waiting one.</summary>
    /// <param name="table">Null for a document that is not kept here.</param>
    public void MarkSent(string companyId, WaitingDocument sent, string? table, string body)
    {
        lock (gate)
        {
            using var transaction = db.BeginTransaction();
            if (table != null) Save(table, sent.Id, body);
            Run("DELETE FROM outbox WHERE company_id = $1 AND id = $2 AND body = $3", companyId, sent.Id, sent.Body);
            transaction.Commit();
        }
    }

    public void Discard(string companyId, string id) => Run("DELETE FROM outbox WHERE company_id = $1 AND id = $2", companyId, id);

    public List<Invoice> Held(string companyId) =>
        Query("SELECT body FROM held WHERE company_id = $1 ORDER BY created_at DESC", Body<Invoice>, companyId);

    public void Hold(string companyId, Invoice bill) => Run("INSERT INTO held VALUES ($1, $2, $3, $4)", bill.Id, companyId, Json.Write(bill), Now);

    public void DeleteHeld(string companyId, string id) => Run("DELETE FROM held WHERE company_id = $1 AND id = $2", companyId, id);

    public void Dispose()
    {
        lock (gate) db.Dispose();
    }

    static string Now => DateTimeOffset.UtcNow.ToString("O");

    static T Body<T>(SqliteDataReader row) => Json.Read<T>(row.GetString(0));

    void Run(string sql, params object[] values)
    {
        lock (gate)
        {
            using var command = Command(sql, values);
            command.ExecuteNonQuery();
        }
    }

    List<T> Query<T>(string sql, Func<SqliteDataReader, T> read, params object[] values)
    {
        lock (gate)
        {
            using var command = Command(sql, values);
            using var reader = command.ExecuteReader();
            var rows = new List<T>();
            while (reader.Read()) rows.Add(read(reader));
            return rows;
        }
    }

    SqliteCommand Command(string sql, object[] values)
    {
        var command = db.CreateCommand();
        command.CommandText = sql;
        for (var i = 0; i < values.Length; i++) command.Parameters.AddWithValue("$" + (i + 1), values[i]);
        return command;
    }
}

public record SavedAnswer(DateTimeOffset At, string Body);
