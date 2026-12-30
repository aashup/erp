using Erp.Core;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Windows.UI;

namespace Erp.App;

static class Theme
{
    public static readonly (string Id, string Name, uint Colour)[] Accents =
    [
        ("blue", "Blue", 0x2563EB), ("indigo", "Indigo", 0x4F46E5), ("violet", "Violet", 0x7C3AED), ("pink", "Pink", 0xDB2777),
        ("rose", "Rose", 0xE11D48), ("amber", "Amber", 0xD97706), ("emerald", "Emerald", 0x059669), ("teal", "Teal", 0x0D9488),
    ];

    public static Color Rgb(uint value) => Color.FromArgb(255, (byte)(value >> 16), (byte)(value >> 8), (byte)value);

    public static string Appearance(ErpSession erp) => erp["appearance"] ?? "system";

    public static string Accent(ErpSession erp) => erp["accent"] ?? "blue";

    public static void Apply(ErpSession erp, FrameworkElement root, AppWindow window)
    {
        var accent = Rgb(Accents.First(a => a.Id == Accent(erp)).Colour);
        var resources = Application.Current.Resources;
        resources["SystemAccentColor"] = accent;
        for (var i = 1; i <= 3; i++)
        {
            resources["SystemAccentColorLight" + i] = Mix(accent, 255, 0.2 * i);
            resources["SystemAccentColorDark" + i] = Mix(accent, 0, 0.12 * i);
        }

        var theme = Appearance(erp) switch { "light" => ElementTheme.Light, "dark" => ElementTheme.Dark, _ => ElementTheme.Default };
        // Controls read the accent again only when their theme changes
        root.RequestedTheme = root.ActualTheme == ElementTheme.Dark ? ElementTheme.Light : ElementTheme.Dark;
        root.RequestedTheme = theme;
        window.TitleBar.PreferredTheme = theme switch
        {
            ElementTheme.Light => TitleBarTheme.Light,
            ElementTheme.Dark => TitleBarTheme.Dark,
            _ => TitleBarTheme.UseDefaultAppMode,
        };
    }

    static Color Mix(Color colour, byte with, double share)
    {
        byte Part(byte value) => (byte)(value + (with - value) * share);
        return Color.FromArgb(255, Part(colour.R), Part(colour.G), Part(colour.B));
    }
}
