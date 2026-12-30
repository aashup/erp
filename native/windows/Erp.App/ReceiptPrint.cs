using System.Drawing;
using System.Drawing.Printing;
using Erp.Core;

namespace Erp.App;

/// <summary>Draws a receipt on roll paper, on a page exactly as long as the receipt.</summary>
sealed class ReceiptPrint(List<ReceiptRow> rows, bool wide, string printer)
{
    // Paper is measured in hundredths of an inch
    static int Hundredths(double millimetres) => (int)Math.Round(millimetres / 25.4 * 100);

    // Thermal heads print 72 mm of 80 mm paper and 48 mm of 58 mm paper
    readonly int paper = Hundredths(wide ? 80 : 58), width = Hundredths(wide ? 72 : 48);
    int next;

    public void Print()
    {
        using var document = new PrintDocument { DocumentName = "Receipt", OriginAtMargins = false };
        document.PrinterSettings.PrinterName = printer;
        int height;
        using (var graphics = document.PrinterSettings.CreateMeasurementGraphics())
        {
            graphics.PageUnit = GraphicsUnit.Display;
            height = (int)Math.Ceiling(rows.Sum(row => Draw(graphics, row, 0, 0, measure: true)));
        }
        document.DefaultPageSettings.PaperSize = new PaperSize("Receipt", paper, height + Hundredths(10));
        document.DefaultPageSettings.Margins = new(0, 0, 0, 0);
        document.PrintPage += Page;
        document.Print();
    }

    void Page(object sender, PrintPageEventArgs page)
    {
        var graphics = page.Graphics!;
        // The driver starts at the edge of what it can print, not at the edge of the paper
        var left = Math.Max(0, (paper - width) / 2f - page.PageSettings.HardMarginX);
        var y = 0f;
        for (var first = next; next < rows.Count; next++)
        {
            var height = Draw(graphics, rows[next], left, y, measure: true);
            // A printer with its own paper size, such as A4, may need more than one page
            if (next > first && y + height > page.PageBounds.Height)
            {
                page.HasMorePages = true;
                return;
            }
            Draw(graphics, rows[next], left, y, measure: false);
            y += height;
        }
        next = 0;
    }

    /// <summary>Returns the height of the row.</summary>
    float Draw(Graphics graphics, ReceiptRow row, float left, float y, bool measure)
    {
        if (row.Style == RowStyle.Line)
        {
            if (!measure) graphics.DrawLine(Pens.Black, left, y + 4, left + width, y + 4);
            return 8;
        }
        var size = row.Style switch { RowStyle.Title => 12f, RowStyle.Net => 11f, _ => 8.5f };
        using var font = new Font("Segoe UI", size, row.Style is RowStyle.Normal or RowStyle.Centre ? FontStyle.Regular : FontStyle.Bold);
        using var format = new StringFormat { Alignment = row.Style is RowStyle.Title or RowStyle.Centre ? StringAlignment.Center : StringAlignment.Near };
        using var right = new StringFormat { Alignment = StringAlignment.Far, FormatFlags = StringFormatFlags.NoWrap };

        var amount = row.Right == "" ? 0 : graphics.MeasureString(row.Right, font).Width + 4;
        var height = graphics.MeasureString(row.Left == "" ? " " : row.Left, font, new SizeF(width - amount, 10_000), format).Height;
        if (!measure)
        {
            graphics.DrawString(row.Left, font, Brushes.Black, new RectangleF(left, y, width - amount, height + 1), format);
            graphics.DrawString(row.Right, font, Brushes.Black, new RectangleF(left, y, width, height + 1), right);
        }
        return height + 1;
    }
}
