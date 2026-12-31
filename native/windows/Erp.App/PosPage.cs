using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Windows.System;
using static Erp.Core.Texts;

namespace Erp.App;

sealed class PosPage : IScreen
{
    readonly ErpSession erp;
    readonly TextBox search = new() { PlaceholderText = Tr("Search item or scan barcode") };
    readonly StackPanel groups = Ui.Row(6);
    readonly GridView items = new() { SelectionMode = ListViewSelectionMode.None, IsItemClickEnabled = true };
    double tileWidth = 190;
    readonly TextBlock empty = Ui.Text("", faint: true);
    readonly CartPanel cart;
    Catalogue? shown;
    string? group;

    public FrameworkElement View { get; }

    public PosPage(ErpSession erp)
    {
        this.erp = erp;
        cart = new CartPanel(erp);
        if (!erp.Has("pos.view"))
        {
            View = Ui.Text(Tr("You don't have permission to use POS."));
            return;
        }

        search.TextChanged += (_, _) => ShowItems();
        search.KeyDown += (_, e) =>
        {
            // Handled here so that a scanner's Enter does not reach a button
            if (e.Key != VirtualKey.Enter || Ui.IsControlDown || erp.Catalogue == null) return;
            e.Handled = true;
            if (erp.Catalogue.Pick(search.Text, group) is not { } item) return;
            search.Text = "";
            Ui.Run(() => Add(item));
        };
        items.ItemClick += (_, e) => Ui.Run(() => Add((Item)((FrameworkElement)e.ClickedItem).Tag));
        // As many columns as fit, and no gap at the right
        items.SizeChanged += (_, e) =>
        {
            var width = Math.Floor(e.NewSize.Width / Math.Max(1, Math.Floor(e.NewSize.Width / 165))) - 5;
            if (width == tileWidth || width <= 0) return;
            tileWidth = width;
            ShowItems();
        };
        empty.HorizontalAlignment = HorizontalAlignment.Center;

        var list = new Grid { Children = { items, empty } };
        var chips = new ScrollViewer { Content = groups, HorizontalScrollMode = ScrollMode.Auto, HorizontalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalScrollMode = ScrollMode.Disabled };
        var page = Ui.Columns("* 400", Ui.Rows("auto auto *", search, chips, list), cart.View);
        foreach (var side in page.Children.Cast<FrameworkElement>()) side.VerticalAlignment = VerticalAlignment.Stretch;
        page.ColumnSpacing = 16;
        View = page;

        Ui.Shortcut(page, VirtualKey.F2, VirtualKeyModifiers.None, FocusSearch);
        Ui.Shortcut(page, VirtualKey.F, VirtualKeyModifiers.Control, FocusSearch);
        Ui.Shortcut(page, VirtualKey.Enter, VirtualKeyModifiers.Control, cart.Pay);
        Ui.Shortcut(page, VirtualKey.D, VirtualKeyModifiers.Control, cart.Hold);
        page.Loaded += (_, _) => FocusSearch();
    }

    void FocusSearch()
    {
        search.Focus(FocusState.Programmatic);
        search.SelectAll();
    }

    public void Refresh()
    {
        if (!erp.Has("pos.view")) return;
        if (shown != erp.Catalogue)
        {
            shown = erp.Catalogue;
            ShowGroups();
            ShowItems();
        }
        cart.Refresh();
    }

    void ShowGroups()
    {
        groups.Children.Clear();
        Chip(null, Tr("All"));
        foreach (var g in erp.Catalogue?.Groups ?? []) Chip(g.Id, g.Name);
    }

    void Chip(string? id, string name)
    {
        var chip = new ToggleButton { Content = name, IsChecked = id == group };
        chip.Click += (_, _) =>
        {
            group = id;
            foreach (var other in groups.Children.Cast<ToggleButton>()) other.IsChecked = other == chip;
            ShowItems();
        };
        groups.Children.Add(chip);
    }

    void ShowItems()
    {
        items.Items.Clear();
        foreach (var item in erp.Catalogue?.Search(search.Text, group) ?? []) items.Items.Add(Tile(item));
        empty.Text = items.Items.Count > 0 ? "" : erp.LastSync == null ? Tr("Downloading your data…") : Tr("No items found");
    }

    FrameworkElement Tile(Item item)
    {
        var stock = erp.Catalogue!.Stock(item.Id);
        var left = Ui.Text(stock > 0 ? $"{Format.Quantity(stock)} {item.Unit}" : Tr("Out of stock"), "Caption");
        left.Foreground = stock > 0 ? Ui.Good : Ui.Bad;
        var name = Ui.Bold(item.Name);
        name.TextWrapping = TextWrapping.Wrap;
        name.MaxLines = 2;
        var tile = Ui.Rows("* auto auto", name, Ui.Text(item.Sku ?? "", "Caption", faint: true), Ui.Columns("* auto", Ui.Bold(Format.Money(item.SellingPrice ?? 0)), left));
        tile.Width = tileWidth;
        tile.Height = 96;
        tile.Padding = new(8);
        tile.Tag = item;
        return tile;
    }

    async Task Add(Item item)
    {
        if (!erp.Has("pos.create")) throw new RefusedException(403, Tr("You don't have permission for this."));
        var quantity = (erp.Cart.Find(item)?.Quantity ?? 0) + 1;
        if (!erp.Catalogue!.Exceeds(item.Id, quantity) || await cart.ConfirmStock(item.Name, item.Id, quantity))
        {
            erp.Cart.Add(item);
            cart.Refresh();
        }
        search.Focus(FocusState.Programmatic);
    }
}
