using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.System;
using static Erp.Core.Texts;

namespace Erp.App;

sealed class SignInPage : IScreen
{
    readonly ErpSession erp;
    readonly TextBox email = new() { Header = Tr("Email") };
    readonly PasswordBox password = new() { Header = Tr("Password") };
    readonly InfoBar message = new() { IsClosable = false };
    readonly Button signIn;

    public FrameworkElement View { get; }

    public SignInPage(ErpSession erp, Action applyTheme)
    {
        this.erp = erp;
        signIn = Ui.Button(Tr("Sign In"), SignIn, accent: true);
        password.KeyDown += (_, e) => { if (e.Key == VirtualKey.Enter && signIn.IsEnabled) Ui.Run(SignIn); };
        if (erp.SessionEnded) Say(Tr("Your session has ended. Please sign in again."), InfoBarSeverity.Warning);

        View = new ScrollViewer
        {
            Content = new StackPanel
            {
                Width = 360,
                Spacing = 14,
                VerticalAlignment = VerticalAlignment.Center,
                Children =
                {
                    Ui.Text(Program.Name, "Title"),
                    Ui.Text(Tr("Works offline. Sales are sent when the server can be reached."), faint: true),
                    message, email, password, signIn,
                    Server(),
                    Ui.Columns("* *", SettingsPage.LanguageBox(erp), SettingsPage.AppearanceBox(erp, applyTheme)),
                },
            },
            VerticalContentAlignment = VerticalAlignment.Center,
            HorizontalContentAlignment = HorizontalAlignment.Center,
        };
    }

    public void Refresh() { }

    async Task SignIn()
    {
        message.IsOpen = false;
        signIn.IsEnabled = false;
        signIn.Content = Tr("Signing in…");
        try { await erp.SignIn(email.Text, password.Password); }
        catch (Exception e) when (e is UnreachableException or RefusedException) { Say(e.Message, InfoBarSeverity.Error); }
        finally
        {
            signIn.IsEnabled = true;
            signIn.Content = Tr("Sign In");
        }
    }

    Expander Server()
    {
        var address = new TextBox { Text = erp.Server };
        var header = Ui.Text("", "Caption");
        void ShowServer() => header.Text = $"{Tr("Server address")}: {new Uri(erp.Server).Authority}";
        ShowServer();
        var expander = new Expander { Header = header, HorizontalAlignment = HorizontalAlignment.Stretch, HorizontalContentAlignment = HorizontalAlignment.Stretch };
        Button save = null!;
        save = Ui.Button(Tr("Save"), async () =>
        {
            save.IsEnabled = false;
            save.Content = Tr("Checking…");
            try
            {
                var problem = await erp.SetServer(address.Text);
                message.IsOpen = false;
                if (problem != null) Say(problem, InfoBarSeverity.Error);
                else expander.IsExpanded = false;
                ShowServer();
            }
            finally
            {
                save.IsEnabled = true;
                save.Content = Tr("Save");
            }
        });
        expander.Content = Ui.Column(8, address, save);
        return expander;
    }

    void Say(string text, InfoBarSeverity severity)
    {
        message.Message = text;
        message.Severity = severity;
        message.IsOpen = true;
    }
}
