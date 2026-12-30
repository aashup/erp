using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

sealed class CustomerPicker
{
    readonly ErpSession erp;
    readonly Picker<Party> picker;

    public FrameworkElement View => picker.View;

    public CustomerPicker(ErpSession erp, Action changed)
    {
        this.erp = erp;
        void Choose(Party? customer)
        {
            erp.Cart.Customer = customer;
            picker!.Close();
            changed();
        }

        var name = new TextBox { PlaceholderText = Tr("Name") };
        var phone = new TextBox { PlaceholderText = Tr("Phone") };
        Button add = null!;
        add = Ui.Button(Tr("Add"), async () =>
        {
            if (string.IsNullOrWhiteSpace(name.Text)) return;
            add.IsEnabled = false;
            try
            {
                var customer = await erp.AddCustomer(name.Text, phone.Text);
                name.Text = phone.Text = "";
                Choose(customer);
            }
            catch
            {
                picker!.Close(); // it would cover the dialog with the reason
                throw;
            }
            finally { add.IsEnabled = true; }
        });
        var form = new Expander { Header = Tr("New customer"), Content = Ui.Column(8, name, phone, add), HorizontalAlignment = HorizontalAlignment.Stretch, HorizontalContentAlignment = HorizontalAlignment.Stretch, IsEnabled = erp.Has("pos.create") };
        picker = new(Tr("Search name or phone"), Tr("No customers found"), Tr("Walk-in Customer"), true,
            text => erp.Catalogue?.SearchCustomers(text) ?? [], c => (c.Name, c.Phone ?? ""), Choose, form);
    }

    public void Refresh() => picker.Show(erp.Cart.Customer);
}
