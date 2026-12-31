namespace Erp.Core;

/// <summary>Widths of a table's columns, so that the main ones never vanish in a small window.</summary>
public static class ColumnFit
{
    const double LeastStar = 120, LeastShare = 0.8;

    /// <param name="columns">Each is pixels, "*" or a multiple such as "2*". Stars share what the others leave.</param>
    /// <param name="available">Room for all of them. The result can be wider: then the table must scroll sideways.</param>
    public static double[] Widths(IReadOnlyList<string> columns, double available)
    {
        var stars = columns.Sum(Stars);
        var pixels = columns.Sum(Pixels);
        // Columns of a fixed width give way a little first
        var share = pixels == 0 ? 1 : Math.Clamp((available - stars * LeastStar) / pixels, LeastShare, 1);
        var star = stars == 0 ? 0 : Math.Max(LeastStar, (available - pixels * share) / stars);
        return [.. columns.Select(c => Pixels(c) * share + Stars(c) * star)];
    }

    static double Stars(string column) => !column.EndsWith('*') ? 0 : column == "*" ? 1 : Parse(column[..^1]);

    static double Pixels(string column) => column.EndsWith('*') ? 0 : Parse(column);

    static double Parse(string number) => double.Parse(number, System.Globalization.CultureInfo.InvariantCulture);
}
