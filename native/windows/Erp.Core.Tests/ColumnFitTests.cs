using Erp.Core;

namespace Erp.Core.Tests;

public class ColumnFitTests
{
    // The ledger list: name, alias, group, opening balance, status
    static readonly string[] Ledgers = ["*", "150", "200", "150", "150"];

    [Fact]
    public void Stars_share_what_is_left()
    {
        Assert.Equal([350, 150, 200, 150, 150], ColumnFit.Widths(Ledgers, 1000));
        Assert.Equal([200, 100, 400], ColumnFit.Widths(["*", "100", "2*"], 700));
        Assert.Equal([100, 50], ColumnFit.Widths(["100", "50"], 700));
    }

    [Fact]
    public void Fixed_columns_give_way_to_the_main_one()
    {
        var widths = ColumnFit.Widths(Ledgers, 705);
        Assert.Equal(120, widths[0], 6);
        Assert.Equal(135, widths[1], 6);
        Assert.Equal(705, widths.Sum(), 6);
    }

    [Theory]
    [InlineData(602)]
    [InlineData(100)]
    [InlineData(-50)]
    public void A_table_is_wider_than_a_window_that_is_too_small(double available)
    {
        var widths = ColumnFit.Widths(Ledgers, available);
        Assert.Equal([120, 120, 160, 120, 120], widths.Select(w => Math.Round(w, 6)));
    }
}
