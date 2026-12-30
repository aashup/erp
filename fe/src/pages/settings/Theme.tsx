import { Check, Menu, Monitor, Palette, Sun, Moon, Type, ZoomIn, RotateCcw } from "lucide-react";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useTheme } from "@/contexts/ThemeContext";
import { useThemeStore } from "@/store/themeStore";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import type {
  ThemeAccentColorOptions,
  ThemeSurfaceColorOptions,
  FontFamilyOption,
} from "@/store/themeStore";
import { tr } from "@/i18n";

const accentOptions: ThemeAccentColorOptions[] = [
  { value: "blue", label: tr('Blue'), color: "bg-blue-500", ring: "ring-blue-500" },
  {
    value: "indigo",
    label: tr('Indigo'),
    color: "bg-indigo-500",
    ring: "ring-indigo-500",
  },
  {
    value: "violet",
    label: tr('Violet'),
    color: "bg-violet-500",
    ring: "ring-violet-500",
  },
  { value: "pink", label: tr('Pink'), color: "bg-pink-500", ring: "ring-pink-500" },
  { value: "rose", label: tr('Rose'), color: "bg-rose-500", ring: "ring-rose-500" },
  {
    value: "amber",
    label: tr('Amber'),
    color: "bg-amber-500",
    ring: "ring-amber-500",
  },
  {
    value: "emerald",
    label: tr('Emerald'),
    color: "bg-emerald-500",
    ring: "ring-emerald-500",
  },
  { value: "teal", label: tr('Teal'), color: "bg-teal-500", ring: "ring-teal-500" },
];

const surfaceOptions: {
  light: ThemeSurfaceColorOptions[];
  dark: ThemeSurfaceColorOptions[];
} = {
  light: [
    {
      value: "gray",
      label: tr('Default'),
      swatch: "bg-gray-300",
      ring: "ring-gray-400",
    },
    {
      value: "cream",
      label: tr('Cream'),
      swatch: "bg-amber-200",
      ring: "ring-amber-300",
    },
    { value: "sky", label: tr('Sky'), swatch: "bg-sky-300", ring: "ring-sky-400" },
    {
      value: "sage",
      label: tr('Sage'),
      swatch: "bg-green-300",
      ring: "ring-green-400",
    },
    {
      value: "lavender",
      label: tr('Lavender'),
      swatch: "bg-purple-300",
      ring: "ring-purple-400",
    },
  ],
  dark: [
    {
      value: "gray",
      label: tr('Default'),
      swatch: "bg-gray-500",
      ring: "ring-gray-500",
    },
    {
      value: "slate",
      label: tr('Slate'),
      swatch: "bg-slate-500",
      ring: "ring-slate-500",
    },
    {
      value: "zinc",
      label: tr('Zinc'),
      swatch: "bg-zinc-500",
      ring: "ring-zinc-500",
    },
    {
      value: "neutral",
      label: tr('Neutral'),
      swatch: "bg-neutral-500",
      ring: "ring-neutral-500",
    },
    {
      value: "stone",
      label: tr('Stone'),
      swatch: "bg-stone-500",
      ring: "ring-stone-500",
    },
  ],
};

const fontOptions: FontFamilyOption[] = [
  { value: "sans", label: tr('Sans'), category: "system" },
  { value: "serif", label: tr('Serif'), category: "system" },
  { value: "monospace", label: tr('Monospace'), category: "system" },
  { value: "inter", label: tr('Inter'), category: "web" },
  { value: "roboto", label: tr('Roboto'), category: "web" },
  { value: "poppins", label: tr('Poppins'), category: "web" },
  { value: "openSans", label: tr('Open Sans'), category: "web" },
  { value: "merriweather", label: tr('Merriweather'), category: "web" },
];

export default function Theme() {
  usePageTitle(tr('Theme'));
  const { theme, accent, surfaceLight, surfaceDark, fontFamily, fontSizeScale, setTheme, setAccent, setSurfaceLight, setSurfaceDark, setFontFamily, setFontSizeScale } =
    useTheme();
  const { showSidebar, setSidebarVisibility } = useThemeStore();

  const handleResetToDefaults = () => {
    if (confirm(tr('Reset all theme settings to defaults? This cannot be undone.'))) {
      setTheme("system");
      setAccent("blue");
      setSurfaceLight("gray");
      setSurfaceDark("gray");
      setFontFamily("sans");
      setFontSizeScale(100);
      setSidebarVisibility(true);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
        {tr('Theme')}
      </h1>

      {/* Theme Settings */}
      <Card>
        <CardHeader>
          <h3 className="text-lg font-semibold">{tr('Appearance')}</h3>
        </CardHeader>
        <CardContent>
          <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">
            {tr('Choose how the app looks for you')}
          </p>
          <div className="grid grid-cols-3 gap-3">
            <button
              onClick={() => setTheme("light")}
              className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 p-4 transition-all ${
                theme === "light"
                  ? "border-primary-600 bg-primary-50 dark:border-primary-500 dark:bg-primary-900/20"
                  : "border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600"
              }`}
            >
              <Sun className="h-6 w-6 text-yellow-500" />
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {tr('Light')}
              </span>
            </button>
            <button
              onClick={() => setTheme("dark")}
              className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 p-4 transition-all ${
                theme === "dark"
                  ? "border-primary-600 bg-primary-50 dark:border-primary-500 dark:bg-primary-900/20"
                  : "border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600"
              }`}
            >
              <Moon className="h-6 w-6 text-primary-500" />
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {tr('Dark')}
              </span>
            </button>
            <button
              onClick={() => setTheme("system")}
              className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 p-4 transition-all ${
                theme === "system"
                  ? "border-primary-600 bg-primary-50 dark:border-primary-500 dark:bg-primary-900/20"
                  : "border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600"
              }`}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-6 w-6 text-gray-500"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 00-1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-2.572 1.065 1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572-1.065 1.724 1.724 0 00-1.066-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.065-2.572c-1.543-.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {tr('System')}
              </span>
            </button>
          </div>
          <div className="mt-6 border-t border-gray-200 dark:border-gray-700 pt-5">
            <div className="mb-4 flex items-center gap-2">
              <Palette className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {tr('Secondary Color')}
              </p>
            </div>
            <div className="flex flex-wrap gap-4">
              {accentOptions.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setAccent(opt.value)}
                  className="flex flex-col items-center gap-1.5"
                >
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-full ${opt.color} ${
                      accent === opt.value
                        ? `ring-2 ring-offset-2 ${opt.ring} dark:ring-offset-gray-800`
                        : ""
                    } transition-all`}
                  >
                    {accent === opt.value && (
                      <Check className="h-4 w-4 text-white" />
                    )}
                  </div>
                  <span className="text-xs text-gray-600 dark:text-gray-400">
                    {opt.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="mt-6 border-t border-gray-200 dark:border-gray-700 pt-5">
            <div className="mb-4 flex items-center gap-2">
              <Monitor className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {tr('Dark Theme Background')}
              </p>
            </div>
            <div className="flex flex-wrap gap-4">
              {surfaceOptions.dark.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setSurfaceDark(opt.value as any)}
                  className="flex flex-col items-center gap-1.5"
                >
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-full ${opt.swatch} ${
                      surfaceDark === opt.value
                        ? `ring-2 ring-offset-2 ${opt.ring} dark:ring-offset-gray-800`
                        : ""
                    } transition-all`}
                  >
                    {surfaceDark === opt.value && (
                      <Check className="h-4 w-4 text-white" />
                    )}
                  </div>
                  <span className="text-xs text-gray-600 dark:text-gray-400">
                    {opt.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="mt-6 border-t border-gray-200 dark:border-gray-700 pt-5">
            <div className="mb-4 flex items-center gap-2">
              <Monitor className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {tr('Light Theme Background')}
              </p>
            </div>
            <div className="flex flex-wrap gap-4">
              {surfaceOptions.light.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setSurfaceLight(opt.value as any)}
                  className="flex flex-col items-center gap-1.5"
                >
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-full ${opt.swatch} ${
                      surfaceLight === opt.value
                        ? `ring-2 ring-offset-2 ${opt.ring} dark:ring-offset-gray-800`
                        : ""
                    } transition-all`}
                  >
                    {surfaceLight === opt.value && (
                      <Check className="h-4 w-4 text-white" />
                    )}
                  </div>
                  <span className="text-xs text-gray-600 dark:text-gray-400">
                    {opt.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="mt-6 border-t border-gray-200 dark:border-gray-700 pt-5">
            <div className="flex items-center gap-3">
              <Menu className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSidebar}
                  onChange={(e) => setSidebarVisibility(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                />
                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  {tr('Show sidebar by default')}
                </span>
              </label>
            </div>
          </div>
          <div className="mt-6 border-t border-gray-200 dark:border-gray-700 pt-5">
            <div className="mb-4 flex items-center gap-2">
              <Type className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {tr('Typography')}
              </p>
            </div>
            <div className="space-y-3">
              <div>
                <p className="mb-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{tr('System Fonts')}</p>
                <div className="flex flex-wrap gap-3">
                  {fontOptions.filter(f => f.category === 'system').map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setFontFamily(opt.value)}
                      className="flex flex-col items-center gap-1.5"
                    >
                      <div
                        className={`flex h-10 w-20 items-center justify-center rounded-lg border-2 text-sm font-medium transition-all ${
                          fontFamily === opt.value
                            ? "border-primary-600 bg-primary-50 dark:border-primary-500 dark:bg-primary-900/20"
                            : "border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600"
                        }`}
                        style={{ fontFamily: opt.value === 'sans' ? 'system-ui' : opt.value === 'serif' ? 'Georgia' : "'Courier New'" }}
                      >
                        Aa
                      </div>
                      {fontFamily === opt.value && (
                        <Check className="h-3 w-3 text-primary-600 dark:text-primary-400" />
                      )}
                      <span className="text-xs text-gray-600 dark:text-gray-400">
                        {opt.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{tr('Web Fonts')}</p>
                <div className="flex flex-wrap gap-3">
                  {fontOptions.filter(f => f.category === 'web').map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setFontFamily(opt.value)}
                      className="flex flex-col items-center gap-1.5"
                    >
                      <div
                        className={`flex h-10 w-20 items-center justify-center rounded-lg border-2 text-sm font-medium transition-all ${
                          fontFamily === opt.value
                            ? "border-primary-600 bg-primary-50 dark:border-primary-500 dark:bg-primary-900/20"
                            : "border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600"
                        }`}
                        style={{ fontFamily: `"${opt.label}"` }}
                      >
                        Aa
                      </div>
                      {fontFamily === opt.value && (
                        <Check className="h-3 w-3 text-primary-600 dark:text-primary-400" />
                      )}
                      <span className="text-xs text-gray-600 dark:text-gray-400">
                        {opt.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-6 border-t border-gray-200 dark:border-gray-700 pt-5">
            <div className="mb-4 flex items-center gap-2">
              <ZoomIn className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {tr('Font Size')}
              </p>
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-gray-600 dark:text-gray-400">75%</span>
                <span className="text-sm font-semibold text-primary-600 dark:text-primary-400">{fontSizeScale}%</span>
                <span className="text-sm text-gray-600 dark:text-gray-400">150%</span>
              </div>
              <input
                type="range"
                min="75"
                max="150"
                step="1"
                value={fontSizeScale}
                onChange={(e) => setFontSizeScale(Number(e.target.value))}
                className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-lg appearance-none cursor-pointer accent-primary-600"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                {tr('Adjust the base font size for better readability')}
              </p>
            </div>
          </div>
          <p className="mt-4 text-xs text-gray-400 dark:text-gray-500">
            {tr('Theme saved automatically')}
          </p>
        </CardContent>
      </Card>

      {/* Reset to Defaults */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                {tr('Reset to Defaults')}
              </h3>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {tr('Restore all theme settings to their original defaults')}
              </p>
            </div>
            <button
              onClick={handleResetToDefaults}
              className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-100 dark:border-red-900 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/30 transition-colors"
            >
              <RotateCcw className="h-4 w-4" />
              {tr('Reset All')}
            </button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
